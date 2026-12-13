// 커리어: 시즌 넘기기(지난 시즌 기록, 드라이버 성장·은퇴·신인, 계약·이적)와 드라이버 시장.
// 화면(DOM)을 건드리지 않는다. 난수는 시드 기반(random.js)만 쓴다. 규칙 숫자는 world.json의 career에 있다.
//
// 세이브에 쓰는 것 (세이브 버전 3)
//   save.drivers    지금 세계의 드라이버 [DRIVER_FIELDS 순서의 배열] (은퇴하면 빠지고, 신인이 생기면 뒤에 붙는다)
//                   레이스 결과는 이 목록의 순서 번호로 저장한다. 시즌이 바뀔 때만 목록이 바뀌고 그때 결과도 비운다.
//   save.seasonNo   몇 번째 시즌인지 (1부터)
//   save.history    지난 시즌 기록 [{ y: 연도, d: 드라이버 상위 5 [[이름, 팀, 점수, 우승]], c: 컨스트럭터 [[팀, 점수, 우승]],
//                   m: 내 팀 { p: 순위, pts: 점수, g: 목표 달성 1/0, t: 목표 글, dr: [[이름, 순위, 점수]] } }]
//   save.signings   다음 시즌 계약 (드라이버 시장에서 수락됨) [{ d: 드라이버 id, s: 연봉, y: 계약 해 수 }]
//   save.offers     거절당한 제안 { 드라이버 id: 라운드 } (같은 라운드에는 다시 제안할 수 없다)
//   save.news       시즌이 바뀔 때 생긴 소식 (글 목록)

import { validItems } from './collect.js';
import { createRng } from './random.js';
import { PERK_IDS, validPerks, perkDefs } from './perks.js';
import { seasonStandings, seasonSeed, expandResult, pointsFor } from './season.js';
import { DEV_AREAS, round1, staffSeasonSalary, emptySponsorFinance } from './economy.js';
import { boardVerdict, seasonGoal, expectedRanks } from './board.js';
import { carScore } from './pace.js';

export const DRIVER_FIELDS = ['id', 'name', 'nationality', 'age', 'speed', 'consistency', 'overtaking', 'defending', 'tyreManagement', 'salary', 'contractEnd', 'trait', 'perks']; // perks: 특기 (세이브 버전 15)
export const DRIVER_STATS = ['speed', 'consistency', 'overtaking', 'defending', 'tyreManagement'];
export const TRAITS = ['money', 'winner', 'loyal', 'balanced'];
/** 결과 저장 방식(번호 한 글자) 때문에 드라이버는 36명까지 */
export const MAX_DRIVERS = 36;
const SEATS = 2;

/**
 * 드라이버 커리어 평가 점수 기준 (5단계-6, evaluateCareer). 숫자만 바꿔서 조절한다.
 * 항목 배점: 성취 40, 성장 25, 꾸준함 15, 도전 10, 평판 10 (합 100). 항목은 배점을 넘지 못하고,
 * 항목 안의 작은 점수(예: 우승)도 각자 상한(cap)이 있어서 한 가지만 잘해서는 그 항목도 다 못 채운다.
 */
export const CAREER_SCORE = {
  // 등급: 이 점수 이상 (위에서부터)
  grades: [['S', 90], ['A', 75], ['B', 60], ['C', 40], ['D', 0]],
  achievement: {
    max: 40,
    champion: 6, championCap: 18, // 드라이버 챔피언 한 번에 6점, 18점까지 (세 번)
    win: 0.6, winCap: 10, // 우승 한 번에 0.6점, 10점까지 (17번)
    podium: 0.3, podiumCap: 6, // 포디움 한 번에 0.3점, 6점까지 (20번)
    bestPlace: [[1, 6], [2, 5.5], [3, 5], [5, 4.5], [10, 2.5], [15, 1]], // 최고 시즌 드라이버 순위 [이 순위 안, 점수]
  },
  growth: {
    max: 25,
    gainPerPoint: 0.1, gainCap: 10, // 처음 능력치 합계보다 최고 때 오른 1점마다 (합계 +100이면 10점)
    potentialFrom: 0.85, potentialTo: 1.0, potentialPoints: 15, // 잠재력 달성률(최고 합계 / 처음 잠재력 합계) 85% → 0점, 100% → 15점
  },
  consistency: {
    max: 15,
    seasonsFull: 12, seasonsPoints: 6, // 시즌 수 (12시즌이면 6점)
    pointsRateFull: 0.8, pointsRatePoints: 5, // 포인트를 딴 레이스 비율 (80%면 5점. 처음 조금이 더 크게 오르도록 제곱근으로)
    dnfRateZero: 0.3, dnfPoints: 4, // 리타이어·실격 비율 0%면 4점, 30% 이상이면 0점
  },
  challenge: {
    max: 10,
    perStep: 1.5, stepCap: 6, // 첫 팀 예상 순위보다 가장 좋았던 팀 예상 순위가 한 계단 오를 때마다
    topTeam: [[1, 4], [3, 3], [6, 2], [8, 1]], // 가장 좋았던 팀 예상 순위 [이 순위 안, 점수]
  },
  reputation: {
    max: 10,
    finalPoints: 5, // 최종 평판 100이면 5점
    trustFrom: 20, trustTo: 70, trustPoints: 5, // 평균 팀 신뢰도 20 → 0점, 70 → 5점
  },
  // 칭호 조건에 쓰는 기준
  // climbFrom/climbTo: 첫 팀 예상 순위가 climbFrom위 이하였는데 climbTo위 안 팀까지. talentStars·talentWins: 잠재력 별이 많은데 우승이 이보다 적으면 "피지 못한 재능"
  titles: { climbFrom: 8, climbTo: 2, longSeasons: 18, shortSeasons: 5, talentStars: 4, talentWins: 3, manyWins: 8, steadyRate: 0.5 },
};

// ---------- 드라이버 목록 ----------

export function packDriver(d) {
  return DRIVER_FIELDS.map((k) => d[k]);
}

export function unpackDriver(tuple) {
  const d = {};
  DRIVER_FIELDS.forEach((k, i) => {
    d[k] = tuple[i];
  });
  return d;
}

/** 기본 데이터(world.json) 드라이버로 세이브용 목록을 만든다 (새 게임, 예전 세이브 변환) */
export function initialDrivers(world) {
  return world.drivers.map((d) => packDriver({ ...d, trait: TRAITS.includes(d.trait) ? d.trait : 'balanced', perks: validPerks(d.perks) ? [...d.perks] : [] }));
}

/**
 * 세이브에 맞춘 세계: 드라이버 목록과 팀 드라이버 구성을 세이브 것으로 바꾼다.
 * 레이스·순위·예산 계산은 모두 이 세계로 한다. (팀, 차량, 서킷 같은 나머지는 기본 데이터 그대로)
 */
export function worldForSave(world, save) {
  if (!save || !Array.isArray(save.drivers)) return world;
  const names = save.teamNames || {};
  // 시즌 일정 (세이브 버전 14): save.calendar(서킷 id 순서)가 있으면 그 순서로. 없으면 world.json 순서(실제 2026 일정)
  const cal = calendarCircuits(world, save.calendar);
  return {
    ...world,
    ...(cal ? { circuits: cal } : {}),
    drivers: save.drivers.map(unpackDriver),
    teams: world.teams.map((t) => {
      const nm = names[t.id];
      return { ...t, ...(nm ? { name: nm[0], color: nm[1] } : {}), driverIds: [...save.teams[t.id].driverIds] };
    }),
  };
}

/** save.calendar가 world.json 서킷을 한 번씩 다 담은 순서면 그 순서의 서킷 목록, 아니면 null */
export function calendarCircuits(world, calendar) {
  if (!Array.isArray(calendar) || calendar.length !== world.circuits.length) return null;
  const byId = new Map(world.circuits.map((c) => [c.id, c]));
  const list = calendar.map((id) => byId.get(id));
  if (list.some((c) => !c) || new Set(calendar).size !== calendar.length) return null;
  return list;
}

/**
 * 새 시즌 일정 (개발자 요청 2026-12): 실제 레이스처럼 시즌마다 그랑프리 순서가 바뀐다. 시즌 시드로 섞어서 같은 세이브면 늘 같다.
 * 첫 시즌은 실제 2026 일정 그대로라 여기서 만들지 않는다. 돌려주는 값: 서킷 id 순서
 */
export function seasonCalendar(world, save) {
  const rng = createRng(`${seasonSeed(save)}:calendar`);
  const ids = world.circuits.map((c) => c.id);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids;
}

// ---------- 이름 편집기 (4단계-2) ----------
// 팀 이름·색상은 save.teamNames { 팀 id: [이름, 색상] }, 드라이버 이름은 save.drivers 안의 이름을 바로 바꾼다.

export const NAME_MAX = 20;

/** 이름 정리: 앞뒤 공백 제거, 1~20글자. 잘못되면 null */
export function cleanName(text) {
  const name = String(text || '').replace(/\s+/g, ' ').trim();
  if (!name || name.length > NAME_MAX) return null;
  return name;
}

export function isColor(text) {
  return /^#[0-9a-fA-F]{6}$/.test(String(text || ''));
}

/** 팀 이름·색상 바꾸기. 성공하면 true */
export function renameTeam(world, save, teamId, name, color) {
  const clean = cleanName(name);
  if (!clean || !isColor(color) || !world.teams.some((t) => t.id === teamId)) return false;
  const base = world.teams.find((t) => t.id === teamId);
  if (!save.teamNames) save.teamNames = {};
  if (clean === base.name && color.toLowerCase() === base.color.toLowerCase()) delete save.teamNames[teamId];
  else save.teamNames[teamId] = [clean, color.toLowerCase()];
  return true;
}

/** 팀 이름·색상을 원래대로 */
export function resetTeamName(save, teamId) {
  if (save.teamNames) delete save.teamNames[teamId];
}

/** 드라이버 이름 바꾸기. 성공하면 true */
export function renameDriver(save, driverId, name) {
  const clean = cleanName(name);
  const tuple = (save.drivers || []).find((d) => d[0] === driverId);
  if (!clean || !tuple) return false;
  tuple[1] = clean;
  return true;
}

/** 드라이버 이름을 원래대로 (world.json에 있는 드라이버만. 신인은 처음 이름을 모르므로 그대로) */
export function originalDriverName(world, driverId) {
  const d = world.drivers.find((x) => x.id === driverId);
  return d ? d.name : null;
}

/** 종합 능력치 (속도 40%, 꾸준함 20%, 추월 15%, 방어 15%, 타이어 관리 10%) */
export function driverRating(d) {
  return round1(d.speed * 0.4 + d.consistency * 0.2 + d.overtaking * 0.15 + d.defending * 0.15 + d.tyreManagement * 0.1);
}

/** 시장 가치(한 시즌 연봉, M): 능력이 높을수록 빠르게 오른다 */
export function marketValue(world, d) {
  const c = world.career;
  const over = Math.max(0, driverRating(d) - c.valueBase);
  return round1(c.rookies.salary + over * over * c.valueFactor);
}

/** 이 드라이버가 있는 팀 id (없으면 null = 무소속) */
export function teamOfDriver(world, driverId) {
  const t = world.teams.find((x) => x.driverIds.includes(driverId));
  return t ? t.id : null;
}

/** 다음 시즌 연봉 합 한도 (기본 자금 + 스폰서의 일정 비율) */
export function salaryCap(world, teamId) {
  const t = world.teams.find((x) => x.id === teamId);
  return round1((t.budget + t.sponsor) * world.career.salaryCapShare);
}

/**
 * 팀 순위 (드라이버가 팀을 고를 때 본다): Map(팀 id → 순위).
 * 이번 시즌 레이스가 있으면 지금 순위, 없으면 지난 시즌 순위, 그것도 없으면 차량 수치 순.
 */
export function teamRanks(world, save) {
  let order;
  if (save.results.length) {
    order = seasonStandings(world, save).constructors.map((c) => c.teamId);
  } else if (save.history && save.history.length) {
    order = save.history[save.history.length - 1].c.map((c) => c[0]);
  } else {
    const total = (t) => {
      const car = save.cars[save.teams[t.id].carId];
      return car.powerUnit + car.aero + car.chassis;
    };
    order = [...world.teams].sort((a, b) => total(b) - total(a)).map((t) => t.id);
  }
  const ranks = new Map(order.map((id, i) => [id, i + 1]));
  for (const t of world.teams) if (!ranks.has(t.id)) ranks.set(t.id, ranks.size + 1);
  return ranks;
}

/**
 * 이 드라이버가 이 팀에 가려고 원하는 연봉(M). 성향, 팀 순위, 시장 가치로 정하고 조금 흔들린다.
 * attract: 팀 매력(1위 팀 1 ~ 꼴찌 팀 0)
 */
function askingSalary(world, d, attract, stays, noise) {
  const c = world.career;
  const tr = c.traits[d.trait] || c.traits.balanced;
  const ambition = tr.ambition * (driverRating(d) >= c.eliteRating ? c.eliteAmbition : 1);
  let ask = marketValue(world, d) * tr.greed * Math.max(0.8, 1 + ambition * (0.6 - attract));
  if (stays && tr.stayDiscount) ask *= tr.stayDiscount;
  return round1(Math.max(c.rookies.salary, ask * noise));
}

function attractOf(world, ranks, teamId) {
  const n = world.teams.length;
  return 1 - (ranks.get(teamId) - 1) / (n - 1);
}

// ---------- 드라이버 시장 (내 팀) ----------

/**
 * 드라이버 시장 화면에 보여줄 내용.
 * 돌려주는 값: { year, seatsFree, cap, committed, mine: [...], candidates: [...], signings: [...] }
 *   mine: 내 드라이버 { driver, rating, expiring, signing }
 *   candidates: 계약할 수 있는 드라이버 (이번 시즌으로 계약이 끝나는 다른 팀 드라이버 + 무소속)
 *               { driver, teamId, rating, value, signing, locked }
 */
export function marketView(world, save) {
  const year = save.seasonYear;
  const myId = save.playerTeamId;
  const myIds = save.teams[myId].driverIds;
  const byId = new Map(world.drivers.map((d) => [d.id, d]));
  const signingOf = new Map((save.signings || []).map((s) => [s.d, s]));
  const staying = myIds.filter((id) => byId.get(id).contractEnd > year);
  const committed = round1(
    staying.reduce((sum, id) => sum + byId.get(id).salary, 0) +
    (save.signings || []).reduce((sum, s) => sum + s.s, 0),
  );
  const mine = myIds.map((id) => {
    const d = byId.get(id);
    return { driver: d, rating: driverRating(d), value: marketValue(world, d), expiring: d.contractEnd <= year, signing: signingOf.get(id) || null, locked: isLocked(save, id) };
  });
  const candidates = [];
  for (const d of world.drivers) {
    if (myIds.includes(d.id)) continue;
    const teamId = teamOfDriver(world, d.id);
    if (teamId && d.contractEnd > year) continue;
    candidates.push({ driver: d, teamId, rating: driverRating(d), value: marketValue(world, d), signing: signingOf.get(d.id) || null, locked: isLocked(save, d.id) });
  }
  candidates.sort((a, b) => b.rating - a.rating);
  return {
    year,
    seatsFree: SEATS - staying.length - (save.signings || []).length,
    cap: salaryCap(world, myId),
    committed,
    mine,
    candidates,
    signings: (save.signings || []).map((s) => ({ ...s, driver: byId.get(s.d) })),
  };
}

function isLocked(save, driverId) {
  return !!save.offers && save.offers[driverId] === save.round;
}

/**
 * 연봉 제안. 드라이버가 받아들이면 다음 시즌 계약(save.signings)에 넣는다.
 * 돌려주는 값: { ok: true } / { ok: false, reason }
 *   reason: 'seat' 자리 없음 / 'cap' 연봉 한도 넘음 / 'range' 금액·기간이 잘못됨 / 'locked' 이번 라운드에 이미 거절
 *           / 'notAvailable' 계약할 수 없는 드라이버 / 'money' 연봉이 너무 적음 / 'team' 팀 순위가 낮아서 / 'close' 조금 모자람
 */
export function makeOffer(world, save, driverId, salary, years) {
  const c = world.career;
  const view = marketView(world, save);
  const mine = view.mine.find((x) => x.driver.id === driverId);
  const cand = mine || view.candidates.find((x) => x.driver.id === driverId);
  if (!cand || (mine && !mine.expiring)) return { ok: false, reason: 'notAvailable' };
  if (cand.signing) return { ok: false, reason: 'notAvailable' };
  if (cand.locked) return { ok: false, reason: 'locked' };
  if (!(salary >= c.rookies.salary && salary <= c.maxOfferSalary) || !Number.isInteger(years) || years < 1 || years > c.maxContractYears) {
    return { ok: false, reason: 'range' };
  }
  if (view.seatsFree <= 0) return { ok: false, reason: 'seat' };
  if (view.committed + salary > view.cap + 1e-9) return { ok: false, reason: 'cap' };

  const d = cand.driver;
  const ranks = teamRanks(world, save);
  const noise = createRng(`offer:${seasonSeed(save)}:${save.round}:${d.id}`).range(0.92, 1.08);
  const stays = !!mine;
  const ask = askingSalary(world, d, attractOf(world, ranks, save.playerTeamId), stays, noise);
  if (salary >= ask) {
    save.signings.push({ d: d.id, s: round1(salary), y: years });
    if (save.offers) delete save.offers[d.id];
    return { ok: true };
  }
  save.offers[d.id] = save.round;
  const askTop = askingSalary(world, d, 1, stays, noise);
  let reason = 'money';
  if (salary >= askTop) reason = 'team';
  else if (salary >= ask * 0.9) reason = 'close';
  return { ok: false, reason };
}

/** 아직 시즌이 안 바뀐 계약을 취소한다 */
export function cancelSigning(save, driverId) {
  const before = save.signings.length;
  save.signings = save.signings.filter((s) => s.d !== driverId);
  return save.signings.length < before;
}

/** 다음 시즌 드라이버가 모자라면 몇 명 모자란지 (시즌 종료 화면 경고용) */
export function missingSeats(world, save) {
  return Math.max(0, marketView(world, save).seatsFree);
}

// ---------- 시즌 넘기기 ----------

function ageTrend(age) {
  if (age <= 21) return [1, 3];
  if (age <= 23) return [0.5, 2.5];
  if (age <= 27) return [0, 1.5];
  if (age <= 31) return [-1, 1];
  if (age <= 34) return [-2, 0.3];
  return [-3, -0.7];
}

function clampStat(world, v) {
  return Math.max(world.career.statMin, Math.min(world.career.statMax, v));
}

/** 나이 +1, 능력치 변화. 20대 초반은 오르고 30대 중반부터 내려간다. 순위가 좋으면 조금 더 오른다. */
function growDriver(world, d, seed, place) {
  const rng = createRng(`grow:${seed}:${d.id}`);
  d.age += 1;
  for (const stat of DRIVER_STATS) {
    // 꾸준함과 타이어 관리(경험)는 3년쯤 늦게 떨어진다
    const age = (stat === 'consistency' || stat === 'tyreManagement') && d.age >= 28 ? d.age - 3 : d.age;
    const [lo, hi] = ageTrend(age);
    d[stat] = clampStat(world, d[stat] + Math.round(rng.range(lo, hi)));
  }
  if (place && place <= 10) {
    const extra = place <= 5 ? ['speed', rng.pick(DRIVER_STATS.slice(1))] : [rng.pick(DRIVER_STATS)];
    for (const stat of extra) d[stat] = clampStat(world, d[stat] + 1);
  }
}

/** 은퇴 확률: 계약이 끝났거나 무소속인 드라이버만 (계약 중이면 43세부터) */
function retireChance(d, free, expiring) {
  if (!free && !expiring) return d.age >= 43 ? 1 : 0;
  const rating = driverRating(d);
  let p = 0;
  if (d.age >= 35) p = 0.15 + (d.age - 35) * 0.15 + (rating < 82 ? 0.3 : 0);
  if (free && d.age >= 30 && rating < 77) p = Math.max(p, 0.6);
  return p;
}

/**
 * 드라이버 가능성 (명단이 넘칠 때 낮은 쪽부터 빼고, AI 팀이 영입할 때 본다): 젊으면 가산, 나이가 많으면 감점.
 * youth: 젊음 가산 비율 (상위 팀은 지금 실력을 더 본다)
 */
function prospect(d, youth = 1) {
  return driverRating(d) + (d.age <= 23 ? (24 - d.age) * 1.5 * youth : 0) - (d.age >= 30 ? d.age - 30 : 0);
}

function contractYears(rng, age) {
  if (age <= 26) return rng.int(1, 3);
  if (age <= 32) return rng.int(1, 2);
  return 1;
}

/**
 * 시즌을 넘긴다. 세이브를 바로 바꾼다. world는 기본 데이터(world.json).
 * 순서: 기록 → 성장 → 은퇴 → 내 계약 반영 → AI 재계약 → 신인 → AI 영입 → 빈자리 채우기 → 초기화
 * 돌려주는 값: { news: [글], year: 새 시즌 연도 }
 * 드라이버 모드(save.mode 'driver'): 이사회 평가·경질이 없고 모든 팀을 AI 규칙으로 정리한다. 내 드라이버는 성장·은퇴·재계약 규칙에서 빠지고
 *   options.playerTeamId 팀(없으면 지금 팀)에 들어간다 (자리가 차 있으면 약한 쪽 드라이버가 나간다). 내 드라이버의 나이·능력치·계약은 startDriverSeason이 바꾼다.
 */
export function startNextSeason(world, save, options = {}) {
  const c = world.career;
  const cur = worldForSave(world, save);
  const year = save.seasonYear;
  const next = year + 1;
  const seed = seasonSeed(save);
  const standings = seasonStandings(cur, save);
  const verdict = boardVerdict(cur, save, standings);
  const oldTeam = save.playerTeamId;
  const pid = save.mode === 'driver' && save.playerDriver ? save.playerDriver.id : null;
  const fired = verdict.fired && !pid;
  if (fired && (!options.newTeamId || options.newTeamId === oldTeam || !world.teams.some((t) => t.id === options.newTeamId))) {
    throw new Error('경질된 뒤에는 새 팀을 골라야 해요');
  }
  let myId = oldTeam;
  const teamName = (id) => cur.teams.find((t) => t.id === id).name;
  const news = [];

  // 1. 지난 시즌 기록
  const nameAt = new Map(cur.drivers.map((d) => [d.id, d.name]));
  const myCons = standings.constructors.find((x) => x.teamId === myId);
  save.history.push({
    y: year,
    d: standings.drivers.slice(0, 5).map((x) => [nameAt.get(x.driverId), x.teamId, x.points, x.wins]),
    c: standings.constructors.map((x) => [x.teamId, x.points, x.wins]),
    m: {
      p: myCons.position,
      pts: myCons.points,
      g: verdict.status === 'ok' ? 1 : 0,
      t: verdict.goal.text,
      r: verdict.status, // 'ok' | 'miss' | 'bad'
      tm: oldTeam, // 이 시즌에 맡았던 팀
      dr: save.teams[myId].driverIds.map((id) => {
        const s = standings.drivers.find((x) => x.driverId === id);
        return [nameAt.get(id), s ? s.position : 0, s ? s.points : 0];
      }),
    },
  });
  const ranks = new Map(standings.constructors.map((x) => [x.teamId, x.position]));

  // 이사회 평가: 크게 못 채우면 경고, 연속이면 경질 → 새 팀으로
  let warnings = pid ? 0 : verdict.warnings;
  if (fired) {
    myId = options.newTeamId;
    save.playerTeamId = myId;
    save.signings = []; // 예전 팀에서 맺은 계약은 없어진다
    warnings = 0;
    news.push(`경질: ${teamName(oldTeam)} 단장에서 물러나고 ${teamName(myId)} 단장이 됐어요`);
  } else if (verdict.status === 'bad' && !pid) {
    news.push(`이사회 경고 (${warnings}/${world.board.fireAfter}): 목표(${verdict.goal.text})를 크게 못 채웠어요`);
  }

  // 드라이버 작업 목록 (객체) 과 팀 자리
  const pool = new Map(cur.drivers.map((d) => [d.id, { ...d }]));
  const order = cur.drivers.map((d) => d.id);
  const seats = Object.fromEntries(world.teams.map((t) => [t.id, [...save.teams[t.id].driverIds]]));
  const teamOf = (id) => {
    for (const t of world.teams) if (seats[t.id].includes(id)) return t.id;
    return null;
  };
  const leave = (id) => {
    const t = teamOf(id);
    if (t) seats[t] = seats[t].filter((x) => x !== id);
  };
  const signed = new Map(save.signings.map((s) => [s.d, s]));
  const released = new Map(); // 계약이 끝나 팀을 나온 드라이버 → 원래 팀 (소식은 마지막에 어디로 갔는지 보고 쓴다)
  const autoSigned = new Set();

  // 2. 성장 (나이 +1)
  const place = new Map(standings.drivers.map((x) => [x.driverId, x.position]));
  for (const d of pool.values()) if (d.id !== pid) growDriver(world, d, seed, place.get(d.id));

  // 3. 은퇴
  for (const d of [...pool.values()]) {
    if (signed.has(d.id) || d.id === pid) continue;
    const team = teamOf(d.id);
    const p = retireChance(d, !team, d.contractEnd <= year);
    if (p > 0 && createRng(`retire:${seed}:${d.id}`).next() < p) {
      leave(d.id);
      pool.delete(d.id);
      news.push(`은퇴: ${d.name} (${d.age}세${team ? `, ${teamName(team)}` : ''})`);
    }
  }

  // 4. 내 팀: 계약이 끝났고 재계약하지 않은 드라이버는 떠난다. 시장에서 맺은 계약을 반영한다.
  // (경질돼 새 팀으로 가면 그 팀 드라이버는 아래 AI 재계약 규칙을 따른다)
  for (const id of fired || pid ? [] : [...seats[myId]]) {
    const d = pool.get(id);
    if (d.contractEnd <= year && !signed.has(id)) {
      leave(id);
      released.set(id, myId);
    }
  }
  for (const s of save.signings) {
    const d = pool.get(s.d);
    if (!d) continue;
    const from = teamOf(s.d);
    leave(s.d);
    seats[myId].push(s.d);
    d.salary = s.s;
    d.contractEnd = year + s.y;
    news.push(from === myId
      ? `재계약: ${d.name} · 연 ${s.s}M · ${d.contractEnd}년까지`
      : `영입: ${d.name}${from ? ` (${teamName(from)}에서)` : ''} → ${teamName(myId)} · 연 ${s.s}M · ${d.contractEnd}년까지`);
  }

  // 5. AI 팀 재계약: 능력이 좋을수록 남기고, 나이가 많으면 덜 남긴다
  for (const t of world.teams) {
    if (t.id === myId && !fired && !pid) continue;
    for (const id of [...seats[t.id]]) {
      const d = pool.get(id);
      if (d.contractEnd > year || id === pid) continue;
      const rng = createRng(`resign:${seed}:${id}`);
      const rating = driverRating(d);
      const keep = Math.max(0.1, Math.min(0.9, 0.25 + (rating - 80) * 0.06)) - (d.age >= 34 ? 0.2 : 0);
      const ask = askingSalary(world, d, attractOf(world, ranks, t.id), true, rng.range(0.92, 1.08));
      const room = salaryCap(world, t.id) - seats[t.id].filter((x) => x !== id).reduce((sum, x) => sum + pool.get(x).salary, 0);
      if (rng.next() < keep && ask <= marketValue(world, d) * 1.3 && ask <= room) {
        d.salary = ask;
        d.contractEnd = year + contractYears(rng, d.age);
      } else {
        leave(id);
        released.set(id, t.id);
      }
    }
  }

  // 드라이버 모드: 내 드라이버를 새 팀(또는 지금 팀)에 앉힌다. 자리가 차 있으면 종합 능력치가 낮은 쪽이 나간다
  if (pid) {
    const to = options.playerTeamId && world.teams.some((t) => t.id === options.playerTeamId) ? options.playerTeamId : oldTeam;
    leave(pid);
    if (seats[to].length >= SEATS) {
      const out = [...seats[to]].sort((a, b) => driverRating(pool.get(a)) - driverRating(pool.get(b)) || a.localeCompare(b))[0];
      leave(out);
      released.set(out, to);
    }
    seats[to].push(pid);
    myId = to;
    save.playerTeamId = to;
  }

  // 6. 신인: 2~4명 (빈자리보다 무소속이 4명 이상 많게)
  const rookieRng = createRng(`rookies:${seed}`);
  const names = new Set([...pool.values()].map((d) => d.name));
  let made = 0;
  const makeRookie = () => {
    const r = c.rookies;
    let name = '';
    for (let i = 0; i < 60 && (!name || names.has(name)); i++) name = `${rookieRng.pick(c.names.first)} ${rookieRng.pick(c.names.last)}`;
    names.add(name);
    made += 1;
    const base = rookieRng.int(r.statMin, r.statMax);
    const d = {
      id: `r${next}${made.toString(36)}`,
      name,
      nationality: rookieRng.pick(c.names.nationalities),
      age: rookieRng.int(r.ageMin, r.ageMax),
      salary: r.salary,
      contractEnd: next,
      trait: rookieRng.pick(TRAITS),
    };
    for (const stat of DRIVER_STATS) d[stat] = clampStat(world, base + rookieRng.int(-3, 3));
    // 특기 (5단계-40): 가끔 하나. 따로 뽑아서 다른 신인 난수 순서에 영향을 주지 않게
    const pr = createRng(`rookieperk:${seed}:${d.id}`);
    d.perks = world.perks && pr.chance(world.perks.rookieChance) ? [pr.pick(PERK_IDS)] : [];
    pool.set(d.id, d);
    order.push(d.id);
    return d;
  };
  const openSeats = () => world.teams.reduce((sum, t) => sum + (SEATS - seats[t.id].length), 0);
  const freeAgents = () => [...pool.values()].filter((d) => !teamOf(d.id));
  let rookieCount = rookieRng.int(c.rookies.min, c.rookies.max);
  rookieCount = Math.max(rookieCount, openSeats() + 4 - freeAgents().length);
  rookieCount = Math.min(rookieCount, Math.max(0, MAX_DRIVERS + 4 - pool.size));
  const rookies = [];
  for (let i = 0; i < rookieCount; i++) rookies.push(makeRookie());
  if (rookies.length) news.push(`신인 등장: ${rookies.map((d) => `${d.name}(${d.age}세)`).join(', ')}`);

  // 7. 빈자리 채우기: 지난 시즌 순위가 높은 팀부터 한 자리씩 돌아가며
  const signFor = (teamId, isPlayer) => {
    const rng = createRng(`sign:${seed}:${teamId}:${seats[teamId].length}`);
    const room = salaryCap(world, teamId) - seats[teamId].reduce((sum, x) => sum + pool.get(x).salary, 0);
    const attract = attractOf(world, ranks, teamId);
    const list = freeAgents()
      .map((d) => ({ d, score: prospect(d, 1 - attract * 0.7) + rng.range(0, 3) }))
      .sort((a, b) => b.score - a.score);
    let pick = null;
    for (const { d } of list) {
      const ask = askingSalary(world, d, attract, false, rng.range(0.92, 1.08));
      if (ask <= marketValue(world, d) * 1.3 && ask <= room) {
        pick = { d, salary: ask };
        break;
      }
    }
    if (!pick) {
      // 아무도 안 오면 가장 싼 드라이버, 그래도 없으면 새 신인
      const cheap = list.map(({ d }) => ({ d, salary: askingSalary(world, d, attract, false, 1) }))
        .filter((x) => x.salary <= room)
        .sort((a, b) => a.salary - b.salary)[0];
      pick = cheap || { d: makeRookie(), salary: c.rookies.salary };
    }
    const d = pick.d;
    d.salary = pick.salary;
    d.contractEnd = year + contractYears(rng, d.age);
    seats[teamId].push(d.id);
    if (isPlayer) {
      autoSigned.add(d.id);
      news.push(`자동 계약(빈자리): ${d.name} → ${teamName(teamId)} · 연 ${d.salary}M · ${d.contractEnd}년까지`);
    } else if (!released.has(d.id)) {
      news.push(`영입: ${d.name} → ${teamName(teamId)} · ${d.contractEnd}년까지`);
    }
  };
  const aiOrder = world.teams.filter((t) => pid || t.id !== myId).map((t) => t.id).sort((a, b) => ranks.get(a) - ranks.get(b));
  for (let pass = 0; pass < SEATS; pass++) {
    for (const id of aiOrder) if (seats[id].length < SEATS) signFor(id, false);
  }
  while (seats[myId].length < SEATS) signFor(myId, true);

  // 계약이 끝났던 드라이버가 어디로 갔는지
  for (const [id, from] of released) {
    const d = pool.get(id);
    const to = teamOf(id);
    if (autoSigned.has(id) || id === pid) continue;
    if (to === from) news.push(`재계약: ${d.name} · ${teamName(to)} · ${d.contractEnd}년까지`);
    else if (to) news.push(`이적: ${d.name} · ${teamName(from)} → ${teamName(to)} · ${d.contractEnd}년까지`);
    else news.push(`계약 종료: ${d.name} (${teamName(from)}) · 무소속`);
  }

  // 8. 명단 정리: 36명이 넘으면 가능성이 낮은 무소속부터 뺀다
  if (pool.size > MAX_DRIVERS) {
    const cut = freeAgents().sort((a, b) => prospect(a) - prospect(b)).slice(0, pool.size - MAX_DRIVERS);
    for (const d of cut) pool.delete(d.id);
  }

  save.drivers = order.filter((id) => pool.has(id)).map((id) => packDriver(pool.get(id)));
  for (const t of world.teams) save.teams[t.id].driverIds = seats[t.id];

  // 9. 새 시즌 초기화: 포인트·결과는 0, 차량 개발은 절반만 남기고, 예산은 기본 자금 + 스폰서(순위 보너스) + 남은 돈의 절반
  const n = world.teams.length;
  for (const t of world.teams) {
    const team = save.teams[t.id];
    const pos = ranks.get(t.id);
    const factor = c.sponsorBest + (c.sponsorWorst - c.sponsorBest) * ((pos - 1) / (n - 1));
    const sponsor = round1(t.sponsor * factor);
    const carry = round1(team.budget < 0 ? team.budget : team.budget * c.budgetCarry);
    const staffCost = round1(staffSeasonSalary(world, save, t.id)); // 스태프 한 시즌 연봉은 시즌 시작 때 미리
    team.budget = round1(t.budget + sponsor + carry - staffCost);
    team.dev = [0, 0, 0, 0];
    team.projects = [];
    const car = save.cars[team.carId];
    const base = world.cars.find((x) => x.id === team.carId);
    for (const area of DEV_AREAS) car[area] = round1(base[area] + (car[area] - base[area]) * c.carCarry);
    if (t.id === myId) {
      save.finance = { sponsor, prize: 0, salary: 0, development: 0, staff: staffCost, lastPrize: 0, lastSalary: 0, carry, base: t.budget, ...emptySponsorFinance() };
    }
  }
  save.seasonYear = next;
  save.seasonNo = (save.seasonNo || 1) + 1;
  save.calendar = seasonCalendar(world, save); // 새 시즌 그랑프리 순서
  save.round = 0;
  save.results = [];
  save.devLog = [];
  save.signings = [];
  save.offers = {};
  // 새 시즌 이사회 목표: 팀 수준(예상 순위)에 맞게
  const goal = seasonGoal(worldForSave(world, save), save.cars, myId);
  save.board = { goal, warnings };
  if (!pid) news.unshift(`${next} 시즌 이사회 목표: ${goal.text}`);
  save.news = news;
  return { news, year: next, fired, teamId: myId };
}

// ---------- 드라이버 모드 (선수 키우기, 5단계) ----------
// 규칙 숫자는 world.json의 driverMode에 있다.
// 세이브 (버전 7, mode가 'driver'일 때만)
//   save.playerDriver = { id, name, nationality, age, stats: { 능력치 5개 }, potential: { 같은 5개, 숨김 },
//     xp, trainingPoints, trust, reputation, contract: { teamId, salary, years, startYear, untilYear, goal: { type, target, text } }, records: [] }
//   내 드라이버는 save.drivers에도 다른 드라이버와 같은 모양으로 들어가서 레이스·순위 계산을 그대로 쓴다 (id는 PLAYER_DRIVER_ID).
//   이름·국적·나이·능력치는 두 곳이 늘 같아야 한다 (바꿀 때는 syncPlayerDriver).

export const PLAYER_DRIVER_ID = 'player';
/** 이 나이부터 은퇴한다 (PRD: 38세 이후 은퇴) */
export const RETIRE_AGE = 38;
export const GOAL_TYPES = ['podiums', 'pointsFinishes', 'beatTeammate'];

/** 드라이버 만들기 규칙 { age, total, min, max } */
export function creationRules(world) {
  return world.driverMode.create;
}

/** 처음 능력치 (모두 최솟값) */
export function startingStats(world) {
  const r = creationRules(world);
  return Object.fromEntries(DRIVER_STATS.map((k) => [k, r.min]));
}

/** 능력치 합계와 남은 포인트 */
export function statPoints(world, stats) {
  const r = creationRules(world);
  const sum = DRIVER_STATS.reduce((s, k) => s + (stats[k] || 0), 0);
  return { sum, left: r.total - sum };
}

/**
 * 능력치 하나를 바꾼다 (최소·최대와 남은 포인트 안에서). 새 능력치 객체를 돌려준다
 */
export function setCreationStat(world, stats, stat, value) {
  const r = creationRules(world);
  if (!DRIVER_STATS.includes(stat)) return stats;
  const others = statPoints(world, stats).sum - stats[stat];
  const v = Math.max(r.min, Math.min(r.max, Math.round(Number(value) || 0), r.total - others));
  return { ...stats, [stat]: v };
}

/** 남은 포인트를 고르게 나눈다 (최대를 넘지 않게) */
export function spreadCreationStats(world, stats) {
  const r = creationRules(world);
  const out = { ...stats };
  let left = statPoints(world, out).left;
  while (left > 0) {
    const open = DRIVER_STATS.filter((k) => out[k] < r.max).sort((a, b) => out[a] - out[b]);
    if (!open.length) break;
    out[open[0]] += 1;
    left -= 1;
  }
  return out;
}

/** 만들 수 있는지: 이름, 국적, 포인트를 모두 나눴는지. 문제 글 목록(쉬운 말)을 돌려준다 (없으면 빈 목록) */
export function creationProblems(world, input) {
  const r = creationRules(world);
  const out = [];
  if (!cleanName(input.name)) out.push(`이름을 1~${NAME_MAX}글자로 적어 주세요`);
  if (!world.driverMode.nationalities.includes(input.nationality)) out.push('국적을 골라 주세요');
  const { left } = statPoints(world, input.stats);
  if (!DRIVER_STATS.every((k) => Number.isInteger(input.stats[k]) && input.stats[k] >= r.min && input.stats[k] <= r.max)) out.push('능력치가 범위를 벗어났어요');
  else if (left > 0) out.push(`포인트가 ${left}점 남았어요. 모두 나눠 주세요`);
  else if (left < 0) out.push('포인트를 너무 많이 썼어요');
  if (!validPerks(input.perks) || input.perks.length !== 1) out.push('특기를 하나 골라 주세요');
  return out;
}

/** 숨은 재능 (시드로 정함): 능력치마다 더 오를 수 있는 여유 */
export function rollTalent(world, seed) {
  const p = world.driverMode.potential;
  const rng = createRng(`talent:${seed}`);
  const base = rng.range(p.headroomMin, p.headroomMax);
  return Object.fromEntries(DRIVER_STATS.map((k) => [k, Math.max(1, Math.round(base + rng.range(-p.statSpread, p.statSpread)))]));
}

/** 잠재력(능력치마다 한도) = 지금 능력치 + 재능 여유 (100까지) */
export function potentialOf(stats, talent) {
  return Object.fromEntries(DRIVER_STATS.map((k) => [k, Math.min(100, stats[k] + talent[k])]));
}

/** 잠재력 별 1~5개 (평균 잠재력으로 대략) */
export function potentialStars(world, potential) {
  const avg = DRIVER_STATS.reduce((s, k) => s + potential[k], 0) / DRIVER_STATS.length;
  return 1 + world.driverMode.potential.stars.filter((x) => avg >= x).length;
}

/** 만들기 화면 미리보기 별: 포인트를 모두 나눴을 때 기준 (나누는 중에 별이 바뀌지 않게) */
export function previewStars(world, talent) {
  const r = creationRules(world);
  const avg = r.total / DRIVER_STATS.length;
  return potentialStars(world, potentialOf(Object.fromEntries(DRIVER_STATS.map((k) => [k, avg])), talent));
}

/**
 * 새 드라이버 (18세). input: { name, nationality, stats }, seed: 숨은 잠재력용 시드.
 * 돌려주는 값: playerDriver (계약 전이라 contract는 null). 입력이 잘못되면 오류
 */
export function createDriver(world, input, seed) {
  const problems = creationProblems(world, input);
  if (problems.length) throw new Error(problems[0]);
  const stats = Object.fromEntries(DRIVER_STATS.map((k) => [k, input.stats[k]]));
  const start = world.driverMode.start;
  return {
    id: PLAYER_DRIVER_ID,
    name: cleanName(input.name),
    nationality: input.nationality,
    age: creationRules(world).age,
    stats,
    potential: potentialOf(stats, rollTalent(world, seed)),
    xp: 0,
    trainingPoints: 0,
    trust: start.trust,
    reputation: start.reputation,
    contract: null,
    records: [],
    // 코인 강화 (세이브 버전 11): 만들 때 넣은 영구 강화 단계(p)·이번만 강화 단계(b). 없으면 null
    bonus: input.bonus ? { p: { ...input.bonus.p }, b: { ...input.bonus.b } } : null,
    // 세이브 버전 12 (5단계-10): 지갑(M), 산 수집품, 컨디션(노화 막기), 한계 돌파 횟수 { 능력치: 횟수 }
    money: 0,
    items: [],
    care: 0,
    breaks: {},
    // 특기 (세이브 버전 15, 5단계-40): 만들 때 하나 고른다
    perks: validPerks(input.perks) ? [...input.perks] : [],
  };
}

/** 팀에서 나갈 자리: 두 드라이버 중 종합 능력치가 낮은 쪽. 남는 쪽이 팀메이트 */
function seatOf(world, team, drivers) {
  const ds = team.driverIds.map((id) => drivers.find((d) => d.id === id)).filter(Boolean);
  const sorted = [...ds].sort((a, b) => driverRating(a) - driverRating(b) || a.id.localeCompare(b.id));
  return { out: sorted[0], mate: sorted[sorted.length - 1] };
}

/** 팀 예상 순위에 맞는 드라이버 시즌 목표 */
function goalFor(world, rank) {
  const g = world.driverMode.offers.goals.find((x) => rank <= x.maxRank);
  return { type: g.type, target: g.target, text: g.text };
}

/**
 * 팀 제안 3곳. 평판이 낮으면 예상 순위가 낮은 팀(minRank 아래)일수록 잘 온다.
 * world: 세이브에 맞춘 세계(새 게임이면 world.json 그대로), driver: playerDriver, seed: 시드, cars: 차량 수치(없으면 기본)
 * 돌려주는 값: [{ teamId, rank, salary, years, goal, replaces, teammate: { id, name, rating, stats } }] (예상 순위 좋은 순)
 */
export function generateOffers(world, driver, seed, cars = null) {
  const cfg = world.driverMode.offers;
  const carMap = cars || Object.fromEntries(world.cars.map((c) => [c.id, c]));
  const ranks = expectedRanks(world, carMap);
  const rng = createRng(`offers:${seed}`);
  // 평판 25점마다 한 계단 위 팀까지 제안이 온다
  const minRank = Math.max(1, cfg.minRank - Math.floor((driver.reputation || 0) / 25));
  let pool = world.teams.filter((t) => ranks.get(t.id) >= minRank);
  const picked = [];
  while (picked.length < cfg.count && pool.length) {
    // 순위가 낮은 팀일수록 무게가 크다 (신인을 잘 뽑는다)
    const weights = pool.map((t) => ranks.get(t.id) - minRank + 1);
    let x = rng.range(0, weights.reduce((s, v) => s + v, 0));
    let i = 0;
    while (i < pool.length - 1 && x >= weights[i]) { x -= weights[i]; i += 1; }
    picked.push(pool[i]);
    pool = pool.filter((t) => t !== pool[i]);
  }
  const value = marketValue(world, driver.stats);
  return picked
    .map((t) => {
      const rank = ranks.get(t.id);
      const { out, mate } = seatOf(world, t, world.drivers);
      return {
        teamId: t.id,
        rank,
        salary: round1(Math.max(world.career.rookies.salary, value * rng.range(cfg.salaryNoiseMin, cfg.salaryNoiseMax))),
        years: rng.int(1, world.career.maxContractYears),
        goal: goalFor(world, rank),
        replaces: out.id,
        teammate: { id: mate.id, name: mate.name, rating: driverRating(mate), stats: Object.fromEntries(DRIVER_STATS.map((k) => [k, mate[k]])) },
      };
    })
    .sort((a, b) => a.rank - b.rank);
}

/** 특기가 없는 내 드라이버(특기가 생기기 전에 만든 드라이버)가 하나 고른다 (5단계-40). 잘못되면 오류 */
export function choosePerk(world, save, id) {
  const pd = save.playerDriver;
  if (!pd || pd.retired) throw new Error('지금은 특기를 고를 수 없어요');
  if ((pd.perks || []).length) throw new Error('이미 특기가 있어요');
  if (!validPerks([id]) || !perkDefs(world)[id]) throw new Error('없는 특기예요');
  pd.perks = [id];
  syncPlayerDriver(save);
  return pd.perks;
}

/** 내 드라이버를 save.drivers 목록 모양으로 */
function playerTuple(pd) {
  // 부상 중이면 (5단계-30) 레이스에 쓰는 속도·일관성이 pen만큼 낮다 (능력치 자체는 그대로)
  const pen = pd.injury ? pd.injury.pen : 0;
  const stats = pen ? { ...pd.stats, speed: Math.max(0, pd.stats.speed - pen), consistency: Math.max(0, pd.stats.consistency - pen) } : pd.stats;
  return packDriver({
    id: pd.id,
    name: pd.name,
    nationality: pd.nationality,
    age: pd.age,
    ...stats,
    salary: pd.contract ? pd.contract.salary : 0,
    contractEnd: pd.contract ? pd.contract.untilYear : 0,
    trait: 'balanced',
    perks: Array.isArray(pd.perks) ? [...pd.perks] : [],
  });
}

/** playerDriver의 이름·국적·나이·능력치·계약을 save.drivers에 옮긴다 */
export function syncPlayerDriver(save) {
  const pd = save.playerDriver;
  const i = save.drivers.findIndex((d) => d[0] === pd.id);
  const tuple = playerTuple(pd);
  if (i >= 0) save.drivers[i] = tuple;
  else save.drivers.push(tuple);
}

/**
 * 첫 계약: 감독 모드와 같은 모양의 새 세이브(save)에 내 드라이버를 넣는다.
 * 내 드라이버가 제안한 팀의 한 자리(offer.replaces)를 차지하고, 원래 그 드라이버는 예비(무소속)가 된다.
 * save.mode를 'driver'로, save.playerTeamId를 그 팀으로 바꾼다. 돌려주는 값: save
 */
export function signFirstContract(world, save, driver, offer) {
  const team = save.teams[offer.teamId];
  if (!team) throw new Error('없는 팀이에요');
  const seat = team.driverIds.indexOf(offer.replaces);
  if (seat < 0) throw new Error('제안한 팀의 자리가 바뀌었어요');
  if (save.drivers.length >= MAX_DRIVERS) throw new Error('드라이버가 너무 많아요');
  const pd = JSON.parse(JSON.stringify(driver));
  pd.contract = {
    teamId: offer.teamId,
    salary: offer.salary,
    years: offer.years,
    startYear: save.seasonYear,
    untilYear: save.seasonYear + offer.years - 1,
    goal: { ...offer.goal },
  };
  // 이번 시즌 목표 (세이브 버전 8): 첫 시즌은 계약할 때 들은 팀 목표. done: 이미 달성해서 신뢰도를 받았는지
  pd.seasonGoal = { ...offer.goal, year: save.seasonYear, done: false };
  // 커리어 기록·시즌 시작 값·은퇴 (세이브 버전 9)
  pd.history = [];
  pd.seasonStart = { stats: { ...pd.stats }, reputation: pd.reputation, trust: pd.trust, rk: offer.rank };
  // 커리어 평가용 출발점 (세이브 버전 10): 처음 잠재력 합계, 첫 팀 예상 순위
  pd.origin = { ps: statSum(pd.potential), rk: offer.rank, ss: statSum(pd.stats) };
  pd.retired = null;
  save.mode = 'driver';
  save.playerDriver = pd;
  save.playerTeamId = offer.teamId;
  // 라이벌·이벤트·부상·연봉 협상 (세이브 버전 13, 5단계-30)
  pd.event = null;
  pd.injury = null;
  pd.nego = null;
  syncPlayerDriver(save);
  team.driverIds[seat] = pd.id;
  pd.rival = pickRival(worldForSave(world, save), save);
  return save;
}

// ---- 라이벌 (5단계-30). 규칙 숫자는 world.json driverMode.rival ----

/**
 * 이번 시즌 라이벌을 고른다: 팀메이트가 아닌 드라이버 중 팀 예상 순위와 종합 능력치가 나와 가장 비슷한 한 명.
 * 난수를 쓰지 않는다 (같은 세이브면 같은 라이벌). world: 세이브에 맞춘 세계. 돌려주는 값: 드라이버 id | null
 */
export function pickRival(world, save) {
  const pd = save.playerDriver;
  const cfg = world.driverMode.rival;
  const ranks = expectedRanks(world, save.cars);
  const myRank = ranks.get(pd.contract.teamId);
  const myRating = driverRating(pd.stats);
  const mate = teammateId(world, save);
  let best = null;
  for (const t of world.teams) {
    for (const id of t.driverIds) {
      if (id === pd.id || id === mate) continue;
      const d = world.drivers.find((x) => x.id === id);
      if (!d) continue;
      const score = Math.abs(ranks.get(t.id) - myRank) * cfg.rankWeight + Math.abs(driverRating(d) - myRating);
      if (!best || score < best.score || (score === best.score && id < best.id)) best = { id, score };
    }
  }
  return best ? best.id : null;
}

/**
 * 라이벌과의 이번 시즌 대결. world: 세이브에 맞춘 세계
 * 돌려주는 값: { id, name, teamId, rating, races(둘 다 달린 레이스), ahead(내가 앞선 레이스), behind, points: { me, rival }, leading(포인트가 앞서면 true) } | null
 */
export function rivalView(world, save) {
  const pd = save.playerDriver;
  const id = pd.rival;
  const d = id ? world.drivers.find((x) => x.id === id) : null;
  if (!d) return null;
  const team = world.teams.find((t) => t.driverIds.includes(id));
  let ahead = 0;
  let behind = 0;
  let races = 0;
  const points = { me: 0, rival: 0 };
  const rank = (r) => (r.status === 'finished' ? r.position : 1000 + r.position);
  for (const compact of save.results) {
    const res = expandResult(world, compact);
    const a = res.rows.find((r) => r.driverId === pd.id);
    const b = res.rows.find((r) => r.driverId === id);
    if (a) points.me += pointsFor(world, a.position, a.status);
    if (b) points.rival += pointsFor(world, b.position, b.status);
    if (a && b) {
      races += 1;
      if (rank(a) < rank(b)) ahead += 1;
      else behind += 1;
    }
  }
  return { id, name: d.name, teamId: team ? team.id : null, rating: driverRating(d), races, ahead, behind, points, leading: points.me > points.rival || (points.me === points.rival && ahead > behind) };
}

/** 세이브의 내 드라이버가 올바른지 (드라이버 모드). 문제가 있으면 쉬운 말 오류 */
export function checkPlayerDriver(world, save) {
  const BAD = '세이브의 내 드라이버 정보가 망가졌어요';
  const pd = save.playerDriver;
  const num = (v, lo, hi) => typeof v === 'number' && isFinite(v) && v >= lo && v <= hi;
  if (!pd || typeof pd !== 'object' || pd.id !== PLAYER_DRIVER_ID || cleanName(pd.name) !== pd.name || typeof pd.nationality !== 'string' || !pd.nationality) throw new Error(BAD);
  if (!Number.isInteger(pd.age) || pd.age < 15 || pd.age > 60) throw new Error(BAD);
  if (!pd.stats || !pd.potential || !DRIVER_STATS.every((k) => num(pd.stats[k], 0, 100) && num(pd.potential[k], 0, 100))) throw new Error(BAD);
  if (!num(pd.xp, 0, Infinity) || !Number.isInteger(pd.trainingPoints) || pd.trainingPoints < 0 || !num(pd.trust, 0, 100) || !num(pd.reputation, 0, 100) || !Array.isArray(pd.records)) throw new Error(BAD);
  const c = pd.contract;
  if (!c || !world.teams.some((t) => t.id === c.teamId) || !num(c.salary, 0, 1000) || !Number.isInteger(c.years) || c.years < 1 ||
    !Number.isInteger(c.startYear) || !Number.isInteger(c.untilYear) || !c.goal || !GOAL_TYPES.includes(c.goal.type) || typeof c.goal.text !== 'string') {
    throw new Error('세이브의 내 드라이버 계약 정보가 망가졌어요');
  }
  if (c.lead !== undefined && c.lead !== true) throw new Error('세이브의 내 드라이버 계약 정보가 망가졌어요');
  if (save.playerTeamId !== c.teamId || !save.teams[c.teamId].driverIds.includes(pd.id)) throw new Error('세이브의 내 드라이버 팀 정보가 맞지 않아요');
  const g = pd.seasonGoal;
  if (!g || !GOAL_TYPES.includes(g.type) || !Number.isInteger(g.target) || typeof g.text !== 'string' || !Number.isInteger(g.year) || typeof g.done !== 'boolean') {
    throw new Error('세이브의 내 드라이버 시즌 목표가 망가졌어요');
  }
  const tuple = save.drivers.find((d) => d[0] === pd.id);
  if (!tuple || JSON.stringify(tuple) !== JSON.stringify(playerTuple(pd))) throw new Error(BAD);
  const CAREER = '세이브의 내 드라이버 커리어 기록이 망가졌어요';
  const ss = pd.seasonStart;
  if (!ss || !ss.stats || !DRIVER_STATS.every((k) => num(ss.stats[k], 0, 100)) || !num(ss.reputation, 0, 100)) throw new Error(CAREER);
  const HKEYS = ['y', 'a', 'p', 'pts', 'w', 'pd', 'c', 'ch', 'g', 'ss', 'rep'];
  // 버전 10에서 더한 칸(n, pf, dnf, tr, fw, fpd, rk, bg)은 예전 시즌 기록에는 없을 수 있다
  const OPT = ['n', 'pf', 'dnf', 'tr', 'fw', 'fpd', 'rk', 'part']; // part: 시즌 중 은퇴한 마지막 시즌 (5단계-17)
  const okEntry = (h) => h && world.teams.some((t) => t.id === h.t) && HKEYS.every((k) => num(h[k], 0, 100000)) &&
    OPT.every((k) => h[k] === undefined || num(h[k], 0, 100000)) &&
    (h.bg === undefined || (Array.isArray(h.bg) && h.bg.length === 3 && h.bg.every((v) => num(v, 0, 100)))) &&
    (h.cal === undefined || calendarCircuits(world, h.cal) !== null);
  if (!Array.isArray(pd.history) || !pd.history.every(okEntry)) throw new Error(CAREER);
  const o = pd.origin;
  if (!o || !num(o.ps, 0, 1000) || !(o.rk === null || num(o.rk, 1, 100)) || !num(o.ss, 0, 1000)) throw new Error(CAREER);
  const okLevels = (x) => x && typeof x === 'object' && Object.values(x).every((v) => Number.isInteger(v) && v >= 0 && v <= 100);
  if (pd.bonus !== null && !(pd.bonus && okLevels(pd.bonus.p) && okLevels(pd.bonus.b))) throw new Error(BAD);
  // 버전 12: 지갑·수집품·컨디션·한계 돌파
  if (!num(pd.money, 0, 1e6) || !validItems(world, pd.items) || !Number.isInteger(pd.care) || pd.care < 0 || pd.care > 1000 ||
    !validPerks(pd.perks) ||
    !pd.breaks || typeof pd.breaks !== 'object' || !Object.entries(pd.breaks).every(([k, v]) => DRIVER_STATS.includes(k) && Number.isInteger(v) && v >= 0 && v <= 100)) throw new Error(BAD);
  if (ss.rk !== undefined && !num(ss.rk, 1, 100)) throw new Error(CAREER);
  // 버전 13: 라이벌·이벤트·부상·연봉 협상
  if (!(pd.rival === null || (typeof pd.rival === 'string' && save.drivers.some((d) => d[0] === pd.rival)))) throw new Error(BAD);
  if (!(pd.event === null || (pd.event && typeof pd.event.id === 'string' && Number.isInteger(pd.event.r)))) throw new Error(BAD);
  if (!(pd.injury === null || (pd.injury && Number.isInteger(pd.injury.left) && pd.injury.left > 0 && num(pd.injury.pen, 0, 50)))) throw new Error(BAD);
  if (!(pd.nego === null || (pd.nego && Number.isInteger(pd.nego.y) && Array.isArray(pd.nego.list) &&
    pd.nego.list.every((x) => x && world.teams.some((t) => t.id === x.t) && NEGO_KINDS.includes(x.k) && [0, 1].includes(x.ok) && [0, 1].includes(x.gone))))) throw new Error(BAD);
  const r = pd.retired;
  if (r !== null && (!r || !Number.isInteger(r.y) || !Number.isInteger(r.age) || !['age', 'decline', 'noOffers', 'choice'].includes(r.why) || (r.mid !== undefined && r.mid !== true))) throw new Error(CAREER);
}

/** 내 드라이버 화면용: { driver, team 정보는 화면에서, teammate, stars } */
export function playerDriverView(world, save) {
  const pd = save.playerDriver;
  const live = worldForSave(world, save);
  const team = live.teams.find((t) => t.id === pd.contract.teamId);
  const mateId = team.driverIds.find((id) => id !== pd.id);
  const mate = live.drivers.find((d) => d.id === mateId) || null;
  return { driver: pd, team, teammate: mate, stars: potentialStars(world, pd.potential), rating: driverRating(pd.stats) };
}

// ---- 드라이버 모드 레이스 주말 화면용 요약 (5단계-3) ----

/**
 * 팀이 내 요청(피트 요청·출발 타이어 희망)을 받아줄 확률(%): 팀 신뢰도에 비례.
 * world.json driverMode.trust.accept의 두 점(예: 신뢰도 20 → 30%, 80 → 85%)을 이은 직선, acceptMin~acceptMax로 자른다
 */
export function acceptChance(world, trust) {
  const t = world.driverMode.trust;
  const [[x1, y1], [x2, y2]] = t.accept;
  const p = y1 + ((trust - x1) * (y2 - y1)) / (x2 - x1);
  return Math.round(Math.max(t.acceptMin, Math.min(t.acceptMax, p)));
}

/** 이번 레이스 주말 수락 확률(%) (race.js createRace의 teamTrust로 넘긴다) */
export function weekendTeamTrust(world, save) {
  return acceptChance(world, save.playerDriver.trust);
}

/** 내 드라이버의 팀메이트 id (없으면 null). world: 세이브에 맞춘 세계 */
export function teammateId(world, save) {
  const team = world.teams.find((t) => t.id === save.playerDriver.contract.teamId);
  return team ? team.driverIds.find((id) => id !== save.playerDriver.id) || null : null;
}

/**
 * 드라이버 모드 홈: 다음 레이스, 드라이버 순위, 컨스트럭터 순위, 최근 결과(최신 먼저 3개).
 * world: 세이브에 맞춘 세계. 돌려주는 값: { next: circuit | null, round, totalRounds, driver: { position, points }, constructor: { position, points }, recent: [...] }
 */
export function driverSeasonView(world, save) {
  const pd = save.playerDriver;
  const st = seasonStandings(world, save);
  const di = st.drivers.findIndex((d) => d.driverId === pd.id);
  const ci = st.constructors.findIndex((c) => c.teamId === pd.contract.teamId);
  const mate = teammateId(world, save);
  const recent = save.results.slice(-3).reverse().map((compact, k) => {
    const res = expandResult(world, compact);
    const row = (id) => {
      const r = res.rows.find((x) => x.driverId === id);
      return r ? { position: r.position, status: r.status, grid: r.gridPosition, points: pointsFor(world, r.position, r.status) } : null;
    };
    const round = save.results.length - k;
    return { round, circuitId: world.circuits[round - 1].id, me: row(pd.id), mate: row(mate) };
  });
  return {
    next: world.circuits[save.round] || null,
    round: save.round + 1,
    totalRounds: world.circuits.length,
    driver: { position: di >= 0 ? di + 1 : st.drivers.length + 1, points: di >= 0 ? st.drivers[di].points : 0, of: Math.max(st.drivers.length, world.teams.length * 2) },
    constructor: { position: ci >= 0 ? ci + 1 : world.teams.length, points: ci >= 0 ? st.constructors[ci].points : 0, of: world.teams.length },
    mateId: mate,
    recent,
  };
}

/**
 * 예선 결과에서 내 드라이버와 팀메이트 비교. grid: qualifying.js qualifyingGrid 결과
 * 돌려주는 값: { me: { position, time, session }, mate: 같은 모양 | null, beat: 내가 앞이면 true }
 */
export function driverQualiView(grid, myId, mateId) {
  const row = (id) => {
    const i = grid.findIndex((g) => g.driverId === id);
    return i < 0 ? null : { driverId: id, position: i + 1, time: grid[i].time, session: grid[i].session };
  };
  const me = row(myId);
  const mate = mateId ? row(mateId) : null;
  return { me, mate, beat: !!me && (!mate || me.position < mate.position) };
}

/**
 * 레이스 결과에서 내 드라이버 요약과 팀메이트 비교. result: race.js getRaceResult 결과
 * 돌려주는 값: { me, mate, beat, fastestLap(내가 최고 랩이면 true) }. me/mate: { position, status, grid, points, bestLap, pitStops, retireReason }
 */
export function driverRaceView(world, result, myId, mateId) {
  const row = (id) => {
    const r = result.rows.find((x) => x.driverId === id);
    if (!r) return null;
    return { driverId: id, position: r.position, status: r.status, grid: r.gridPosition, points: pointsFor(world, r.position, r.status), bestLap: r.bestLap, pitStops: r.pitStops.length, retireReason: r.retireReason };
  };
  const me = row(myId);
  const mate = mateId ? row(mateId) : null;
  const rank = (r) => (r.status === 'finished' ? r.position : 1000 + r.position);
  return {
    me,
    mate,
    beat: !!me && (!mate || rank(me) < rank(mate)),
    fastestLap: !!(result.fastestLap && result.fastestLap.driverId === myId),
  };
}

// ---- 아직 틀 (다음 단계에서 채운다) ----

// ---- 성장과 신뢰도 (5단계-4). 규칙 숫자는 world.json driverMode.growth / driverMode.trust ----

/**
 * 차량 성능으로 기대되는 순위: 이 서킷에서 팀 차량 점수 순위(1~팀 수) × 2 − 0.5 (드라이버 두 명의 가운데).
 * cars: save.cars (개발 반영)
 */
export function carExpectedPosition(world, cars, teamId, circuitId) {
  const circuit = world.circuits.find((c) => c.id === circuitId);
  const score = (t) => carScore(cars[t.carId] || world.cars.find((c) => c.id === t.carId), circuit);
  const order = [...world.teams].sort((a, b) => score(b) - score(a) || a.id.localeCompare(b.id));
  const rank = order.findIndex((t) => t.id === teamId) + 1;
  return rank * 2 - 0.5;
}

/** 시즌 목표 진행: { text, type, target, value, ratio(0~1), achieved, mine?, mate? }. world: 세이브에 맞춘 세계 */
export function goalProgress(world, save) {
  const pd = save.playerDriver;
  const g = pd.seasonGoal;
  const mate = teammateId(world, save);
  let podiums = 0;
  let pointsFinishes = 0;
  let mine = 0;
  let mates = 0;
  for (const compact of save.results) {
    const res = expandResult(world, compact);
    for (const r of res.rows) {
      const pts = pointsFor(world, r.position, r.status);
      if (r.driverId === pd.id) {
        mine += pts;
        if (pts > 0) pointsFinishes += 1;
        if (r.status === 'finished' && r.position <= 3) podiums += 1;
      } else if (r.driverId === mate) mates += pts;
    }
  }
  const over = save.round >= world.circuits.length;
  if (g.type === 'beatTeammate') {
    const total = mine + mates;
    return { text: g.text, type: g.type, target: g.target, value: mine, mine, mate: mates, ratio: total ? mine / total : 0.5, achieved: g.done || (over && mine > mates), ahead: mine > mates };
  }
  const value = g.type === 'podiums' ? podiums : pointsFinishes;
  return { text: g.text, type: g.type, target: g.target, value, ratio: Math.min(1, value / g.target), achieved: g.done || value >= g.target };
}

/** 경험치 몇이면 훈련 포인트 1점인지, 다음 1점까지 남은 경험치 */
export function xpStatus(world, driver) {
  const per = world.driverMode.growth.xpPerTrainingPoint;
  const into = driver.xp % per;
  return { per, into, left: per - into };
}

/**
 * 레이스 결과를 내 드라이버에 반영한다 (finishRound로 결과를 시즌에 넣은 뒤에 부른다).
 * - 경험치: 기본 + (차량으로 기대되는 순위 − 실제 순위) × 계단당 보너스 (완주했을 때만, 잘 달렸을 때만). 리타이어·실격은 기본만
 * - 훈련 포인트: 주말마다 trainingPerWeekend점 + 경험치 xpPerTrainingPoint마다 1점
 * - 팀 신뢰도: 팀메이트보다 앞(+)/뒤(−), 기대보다 3계단 이상 잘 달림(+), 사고 리타이어·실격·고장(−), 큰 실수(−), 시즌 목표 달성(+).
 *   100·0 가까이(softZone 안)에서는 그쪽으로 가는 양이 줄고, 50 쪽으로 조금씩(drift). 합쳐서 ±maxChange까지, 0~100
 * world: 세이브에 맞춘 세계, result: race.js getRaceResult 결과, events: race.events (실수 찾기용, 없으면 실수는 안 센다)
 * 돌려주는 값: { xp, xpBase, xpBonus, expected, trainingPoints, trust, trustParts: [{ why, value }], goalDone, reputation(평판 변화), repParts: [{ why, value }] }
 */
export function applyRaceResult(world, save, result, events = []) {
  const pd = save.playerDriver;
  const gr = world.driverMode.growth;
  const tr = world.driverMode.trust;
  const me = result.rows.find((r) => r.driverId === pd.id);
  const mateId = teammateId(world, save);
  const mate = result.rows.find((r) => r.driverId === mateId) || null;
  const expected = carExpectedPosition(world, save.cars, pd.contract.teamId, result.circuitId);
  const finished = !!me && me.status === 'finished';

  // 경험치와 훈련 포인트
  const xpBonus = finished ? Math.max(0, Math.round((expected - me.position) * gr.xpPerPlace)) : 0;
  const xp = gr.xpBase + xpBonus;
  const before = Math.floor(pd.xp / gr.xpPerTrainingPoint);
  pd.xp += xp;
  const fromXp = Math.floor(pd.xp / gr.xpPerTrainingPoint) - before;
  const trainingPoints = gr.trainingPerWeekend + fromXp;
  pd.trainingPoints += trainingPoints;

  // 연봉: 레이스마다 시즌 연봉 ÷ 레이스 수만큼 지갑에 (5단계-10)
  const pay = Math.round((pd.contract.salary / world.circuits.length) * 1000) / 1000;
  pd.money = Math.round(((pd.money || 0) + pay) * 1000) / 1000;

  // 팀 신뢰도
  const parts = [];
  const add = (why, value) => { if (value) parts.push({ why, value }); };
  // 차끼리 충돌 (5단계-24): 내가 들이받아 잘못이면 −, 맞아서 리타이어한 건 내 탓이 아니라 변화 없음
  const myFault = events.some((e) => e.type === 'collision' && e.driverId === pd.id && e.fault);
  if (myFault) add('collisionFault', tr.collisionFault || 0);
  if (me && me.status === 'dnf') {
    if (me.retireReason !== 'collision') add(me.retireReason === 'crash' ? 'crash' : 'mechanical', me.retireReason === 'crash' ? tr.crash : tr.mechanical);
  } else if (me && me.status === 'dsq') add('dsq', tr.dsq);
  else if (finished) {
    if (mate && mate.status === 'finished') add(me.position < mate.position ? 'beatMate' : 'loseMate', me.position < mate.position ? tr.beatMate : tr.loseMate);
    else if (mate) add('mateOut', tr.mateOut);
    if (expected - me.position >= 3) add('aboveExpected', tr.aboveExpected);
  }
  // 팀 오더 (5단계-22): 따르면 +, 무시하면 −
  for (const e of events) if (e.type === 'teamOrder' && e.driverId === pd.id) add(e.obeyed ? 'obeyOrder' : 'ignoreOrder', e.obeyed ? (tr.obeyOrder || 0) : (tr.ignoreOrder || 0));
  const mistakes = events.filter((e) => e.type === 'mistake' && e.driverId === pd.id).length;
  if (mistakes) add('mistake', Math.max(tr.mistakeMax, mistakes * tr.mistake));
  const goal = goalProgress(world, save);
  let goalDone = false;
  if (!pd.seasonGoal.done && goal.achieved) {
    pd.seasonGoal.done = true;
    goalDone = true;
    add('goalDone', tr.goalDone);
  }
  // 끝에 붙지 않게: 100에 가까울수록 오르는 양이, 0에 가까울수록 내리는 양이 줄어든다 (softZone 안에서)
  const up = parts.filter((x) => x.value > 0).reduce((sum, x) => sum + x.value, 0) * Math.min(1, (100 - pd.trust) / tr.softZone);
  const down = parts.filter((x) => x.value < 0).reduce((sum, x) => sum + x.value, 0) * Math.min(1, pd.trust / tr.softZone);
  const drift = Math.round((50 - pd.trust) * tr.drift);
  add('drift', drift);
  const raw = Math.round(up + down) + drift;
  const capped = Math.max(-tr.maxChange, Math.min(tr.maxChange, raw));
  const next = Math.max(0, Math.min(100, pd.trust + capped));
  const trust = next - pd.trust;
  pd.trust = next;

  // 평판: 우승·포디움·기대보다 잘 달림(+), 포인트 없는 레이스가 이어지면(−), 조금씩 잊힌다(fade)
  const rp = world.driverMode.reputation;
  const repParts = [];
  const addRep = (why, value) => { if (value) repParts.push({ why, value }); };
  if (finished && me.position === 1) addRep('win', rp.win);
  else if (finished && me.position <= 3) addRep('podium', rp.podium);
  if (finished && expected - me.position >= 3) addRep('aboveExpected', rp.aboveExpected);
  // 라이벌보다 앞에서 끝나면 (5단계-30)
  const rv = pd.rival ? result.rows.find((r) => r.driverId === pd.rival) : null;
  const beatRival = !!(rv && finished && (rv.status !== 'finished' || me.position < rv.position));
  if (beatRival) addRep('beatRival', world.driverMode.rival.beat);
  const scored = (r) => r.p !== null && pointsFor(world, r.p, r.s) > 0;
  const now = { y: save.seasonYear, r: save.round, p: finished ? me.position : null, s: me ? me.status : 'dnf', xp, t: trust, g: me ? me.gridPosition : null };
  let streak = 0;
  for (const r of [...pd.records, now].reverse()) {
    if (scored(r)) break;
    streak += 1;
  }
  if (streak >= rp.poorFrom) addRep('poor', rp.poor);
  const repBefore = pd.reputation;
  pd.reputation = changeReputation(world, pd.reputation, repParts.reduce((sum, x) => sum + x.value, 0) - pd.reputation * rp.fade);
  const reputation = round1(pd.reputation - repBefore);

  pd.records.push(now);
  return { xp, xpBase: gr.xpBase, xpBonus, expected, trainingPoints, trust, trustParts: parts, goalDone, reputation, repParts, pay, rival: rv ? { id: pd.rival, beat: beatRival } : null };
}

/** 능력치 한 칸 올리는 비용 (지금 값이 높을수록 비싸다) */
export function trainingCost(world, driver, stat) {
  const gr = world.driverMode.growth;
  return Math.max(1, Math.round(gr.costBase + (driver.stats[stat] - gr.costFrom) * gr.costPerPoint));
}

/** 훈련 화면용: 능력치마다 { stat, value, cost, atLimit(잠재력 한도), canAfford } */
export function trainingView(world, driver) {
  return DRIVER_STATS.map((stat) => {
    const cost = trainingCost(world, driver, stat);
    const atLimit = driver.stats[stat] >= driver.potential[stat];
    return { stat, value: driver.stats[stat], cost, atLimit, canAfford: !atLimit && driver.trainingPoints >= cost };
  });
}

/**
 * 훈련 포인트로 능력치 하나를 1 올린다 (비용은 trainingCost, 잠재력 한도까지). 남은 포인트는 그대로 다음 주말로.
 * driver: save.playerDriver (바꾼다. 세이브의 drivers 목록은 부른 쪽에서 syncPlayerDriver). 돌려주는 값: 올렸으면 true
 */
export function spendTrainingPoint(world, driver, stat) {
  if (!DRIVER_STATS.includes(stat)) return false;
  if (driver.stats[stat] >= driver.potential[stat] || driver.stats[stat] >= 100) return false;
  const cost = trainingCost(world, driver, stat);
  if (driver.trainingPoints < cost) return false;
  driver.trainingPoints -= cost;
  driver.stats[stat] += 1;
  return true;
}

// ---- 남는 훈련 포인트 쓰기 (5단계-10). 규칙 숫자는 world.json driverMode.care / breakthrough ----

/** 컨디션 관리 화면용: { care 지금 컨디션, max, cost, canBuy } */
export function careView(world, driver) {
  const c = world.driverMode.care;
  const care = driver.care || 0;
  return { care, max: c.max, cost: c.cost, share: c.share, canBuy: care < c.max && driver.trainingPoints >= c.cost };
}

/** 훈련 포인트로 컨디션 +1. 했으면 true */
export function buyCare(world, driver) {
  const v = careView(world, driver);
  if (!v.canBuy) return false;
  driver.trainingPoints -= v.cost;
  driver.care = v.care + 1;
  return true;
}

/**
 * 한계 돌파 화면용: { used 커리어에서 한 횟수, max, cost 다음 값, stats: [{ stat, used, can, why }] }
 * why: 'notAtLimit' 아직 한도 아래 / 'stat' 이 능력치는 다 함 / 'max' 커리어 횟수 다 씀 / 'points' 포인트 모자람 / 'top' 이미 100 / null
 */
export function breakView(world, driver) {
  const b = world.driverMode.breakthrough;
  const breaks = driver.breaks || {};
  const used = Object.values(breaks).reduce((s, v) => s + v, 0);
  const cost = b.cost + b.costStep * used;
  const stats = DRIVER_STATS.map((stat) => {
    const n = breaks[stat] || 0;
    let why = null;
    if (driver.potential[stat] >= 100) why = 'top';
    else if (driver.stats[stat] < driver.potential[stat]) why = 'notAtLimit';
    else if (used >= b.max) why = 'max';
    else if (n >= b.perStat) why = 'stat';
    else if (driver.trainingPoints < cost) why = 'points';
    return { stat, used: n, can: !why, why };
  });
  return { used, max: b.max, perStat: b.perStat, cost, stats };
}

/** 한계 돌파: 한도에 닿은 능력치의 잠재력 한도 +1 (그다음 훈련으로 올린다). 했으면 true */
export function breakLimit(world, driver, stat) {
  const v = breakView(world, driver);
  const s = v.stats.find((x) => x.stat === stat);
  if (!s || !s.can) return false;
  driver.trainingPoints -= v.cost;
  driver.potential[stat] += 1;
  driver.breaks = { ...(driver.breaks || {}), [stat]: s.used + 1 };
  return true;
}

// ---- 시즌 끝, 계약, 은퇴, 커리어 (5단계-5). 규칙 숫자는 world.json driverMode.reputation / contracts / retire ----
// 세이브 버전 9에서 playerDriver에 더한 것:
//   history: [{ y 연도, t 팀, a 나이, p 드라이버 순위, pts 포인트, w 우승, pd 포디움, c 팀 순위, ch 챔피언(1/0), g 시즌 목표 달성(1/0), ss 시즌 끝 능력치 합계, rep 평판 }]
//   seasonStart: { stats, reputation, rk(버전 10: 이번 시즌 팀 예상 순위), trust(5단계-25, 없을 수 있음) } (이번 시즌을 시작할 때 값. 시즌 끝 화면의 변화 요약용)
// 세이브 버전 10에서 더한 것 (커리어 평가 점수용):
//   origin: { ps 처음 잠재력 합계, rk 첫 팀 예상 순위(모르면 null) }
//   (버전 12) money 지갑(M), items 수집품 id 목록 (js/sim/collect.js), care 컨디션, breaks { 능력치: 한계 돌파 횟수 }
//   (버전 11) origin.ss 처음 능력치 합계, bonus { p 영구 강화 단계, b 이번만 강화 단계 } 또는 null (코인 강화, js/sim/legacy.js)
//   history 칸 더하기: n 레이스 수, pf 포인트 레이스, dnf 리타이어·실격, tr 평균 신뢰도, rk 팀 예상 순위, fw 첫 우승 라운드, fpd 첫 포디움 라운드, bg [라운드, 출발, 도착]
//   records 칸 더하기: g 출발 순위
//   retired: null | { y 은퇴한 시즌, age, why: 'age' | 'decline' | 'noOffers' | 'choice' }

/** 평판을 바꾼다 (0·100 가까이에서는 그쪽으로 가는 양이 줄어든다). 새 평판 (소수 첫째 자리) */
export function changeReputation(world, value, delta) {
  const z = world.driverMode.reputation.softZone;
  const scaled = delta > 0 ? delta * Math.min(1, (100 - value) / z) : delta * Math.min(1, value / z);
  return Math.max(0, Math.min(100, round1(value + scaled)));
}

/** 시즌 드라이버 순위에 따른 평판 변화 (순위가 좋으면 +, 아주 나쁘면 −) */
function seasonReputation(world, position) {
  const rp = world.driverMode.reputation;
  const hit = rp.season.find(([rank]) => position <= rank);
  if (hit) return hit[1];
  return position >= rp.seasonPoorFrom ? rp.seasonPoor : 0;
}

const statSum = (stats) => DRIVER_STATS.reduce((sum, k) => sum + stats[k], 0);

/** 내 드라이버의 이번 시즌 성적 { position, points, wins, podiums, of, champion, team: { position, points, of } }. world: 세이브에 맞춘 세계 */
function seasonSummary(world, save) {
  const pd = save.playerDriver;
  const st = seasonStandings(world, save);
  const me = st.drivers.find((d) => d.driverId === pd.id);
  const team = st.constructors.find((c) => c.teamId === pd.contract.teamId);
  return {
    position: me ? me.position : st.drivers.length,
    points: me ? me.points : 0,
    wins: me ? me.wins : 0,
    podiums: me ? me.podiums : 0,
    of: st.drivers.length,
    champion: !!me && me.position === 1,
    team: { position: team.position, points: team.points, of: world.teams.length },
  };
}

/**
 * 계약이 끝났을 때 받는 제안. 내 점수(종합 능력치 + 젊음 + 평판 + 시즌 순위)가 팀 기준(약한 쪽 드라이버, 강팀은 조금 더 높게)에
 * 가까우면 그 팀이 제안한다 (다른 팀은 최대 offers.count곳, 좋은 팀부터). 지금 팀의 재계약은 더 너그럽다 (신뢰도가 높을수록).
 * 강팀(예상 topRank위 안)은 시즌 순위가 topPlace위 안이거나 평판이 topReputation 이상이어야 제안한다.
 * world: 세이브에 맞춘 세계. 돌려주는 값: generateOffers와 같은 모양 + renew(재계약이면 true), 예상 순위 좋은 순
 */
function contractOffers(world, save, seed, reputation, place) {
  const pd = save.playerDriver;
  const cfg = world.driverMode.contracts;
  const ranks = expectedRanks(world, save.cars);
  const rng = createRng(`contract:${seed}`);
  const age = pd.age + 1;
  const formHit = cfg.form.find(([rank]) => place <= rank);
  const myScore = prospect({ ...pd.stats, age }) + reputation * cfg.repWeight + (formHit ? formHit[1] : 0);
  const others = (t) => t.driverIds.filter((id) => id !== pd.id).map((id) => world.drivers.find((d) => d.id === id)).filter(Boolean);
  const barOf = (t) => {
    const ds = others(t);
    const weakest = ds.length ? Math.min(...ds.map((d) => prospect({ ...d, age: d.age + 1 }))) : 0;
    return weakest + (ranks.get(t.id) <= cfg.topRank ? cfg.topBar : 0);
  };
  const value = marketValue(world, pd.stats);
  const make = (t, renew) => {
    const rank = ranks.get(t.id);
    const ds = others(t);
    const sorted = [...ds].sort((a, b) => driverRating(a) - driverRating(b) || a.id.localeCompare(b.id));
    const out = renew || ds.length < SEATS ? null : sorted[0];
    const mate = sorted[sorted.length - 1];
    return {
      teamId: t.id,
      rank,
      salary: round1(Math.max(world.career.rookies.salary, value * rng.range(world.driverMode.offers.salaryNoiseMin, world.driverMode.offers.salaryNoiseMax))),
      years: Math.min(world.career.maxContractYears, contractYears(rng, age)),
      goal: goalFor(world, rank),
      replaces: out ? out.id : null,
      teammate: mate ? { id: mate.id, name: mate.name, rating: driverRating(mate), stats: Object.fromEntries(DRIVER_STATS.map((k) => [k, mate[k]])) } : null,
      renew,
    };
  };
  const list = [];
  const picks = [];
  for (const t of world.teams) {
    if (t.id === pd.contract.teamId) continue;
    // 강팀은 좋은 성적(시즌 순위)이나 높은 평판이 있어야 본다
    if (ranks.get(t.id) <= cfg.topRank && place > cfg.topPlace && reputation < cfg.topReputation) continue;
    const interest = myScore - barOf(t) + rng.range(-cfg.noise, cfg.noise);
    if (interest >= -cfg.margin) picks.push({ t, order: ranks.get(t.id) + rng.range(0, 2) });
  }
  picks.sort((a, b) => a.order - b.order);
  for (const { t } of picks.slice(0, world.driverMode.offers.count)) list.push(make(t, false));
  const home = world.teams.find((t) => t.id === pd.contract.teamId);
  if (myScore - barOf(home) + cfg.renewMargin + pd.trust * cfg.trustWeight >= -cfg.margin) list.push(make(home, true));
  return list.sort((a, b) => a.rank - b.rank || (b.renew ? 1 : 0) - (a.renew ? 1 : 0));
}

/**
 * 은퇴할 때인지. driver: playerDriver, offerCount: 받은 제안 수 (계약이 남아 있으면 null)
 * - forceAge살이 될 차례면 자동 은퇴 (forced)
 * - retire.age살부터 능력치 합계가 최고 때보다 statDrop 넘게 떨어졌거나, 제안이 하나도 없으면 은퇴 권유 (advise)
 * 돌려주는 값: { forced, advise, reason: 'age' | 'decline' | 'noOffers' | null, drop(최고 때보다 떨어진 합계) }
 */
export function shouldRetire(world, driver, offerCount = null) {
  const r = world.driverMode.retire;
  const now = statSum(driver.stats);
  const peak = Math.max(now, ...(driver.history || []).map((h) => h.ss), driver.seasonStart ? statSum(driver.seasonStart.stats) : 0);
  const drop = peak - now;
  if (driver.age + 1 >= r.forceAge) return { forced: true, advise: true, reason: 'age', drop };
  if (offerCount === 0) return { forced: false, advise: true, reason: 'noOffers', drop };
  if (driver.age >= r.age && drop > r.statDrop) return { forced: false, advise: true, reason: 'decline', drop };
  return { forced: false, advise: false, reason: null, drop };
}

/**
 * 시즌 끝 평가 (시즌이 끝났을 때만, 세이브는 바꾸지 않는다). world: 기본 데이터(world.json)
 * 돌려주는 값: { year, age, summary(seasonSummary), goal(goalProgress), goalMet, stats: [{ stat, from, to }], statSum: { from, to },
 *   reputation: { from(시즌 시작), now, season(시즌 순위 몫), to(다음 시즌 시작) }, trust, contract, contractLeft(계약이 남았으면 true),
 *   offers: [제안] (계약이 끝났을 때만), lastChance: 제안이 없을 때 "한 시즌 더"를 고르면 받는 1년 계약 | null, retire: shouldRetire 결과 }
 */
export function endSeasonReview(world, save) {
  const live = worldForSave(world, save);
  const pd = save.playerDriver;
  const year = save.seasonYear;
  const summary = seasonSummary(live, save);
  const goal = goalProgress(live, save);
  const start = pd.seasonStart || { stats: pd.stats, reputation: pd.reputation };
  const rival = rivalView(live, save);
  const rivalWon = !!(rival && rival.races && rival.leading);
  const season = seasonReputation(world, summary.position) + (rivalWon ? world.driverMode.rival.season : 0);
  const repTo = changeReputation(world, pd.reputation, season);
  const contractLeft = pd.contract.untilYear > year;
  const offers = contractLeft ? [] : withNegotiation(world, pd, year, contractOffers(live, save, seasonSeed(save), repTo, summary.position));
  const retire = shouldRetire(world, pd, contractLeft ? null : offers.length);
  let lastChance = null;
  if (!contractLeft && !offers.length && !retire.forced) {
    // 마지막 기회: 예상 순위가 가장 낮은 팀이 1년, 최저 연봉으로
    const ranks = expectedRanks(live, save.cars);
    const t = [...live.teams].sort((a, b) => ranks.get(b.id) - ranks.get(a.id))[0];
    const ds = t.driverIds.filter((id) => id !== pd.id).map((id) => live.drivers.find((d) => d.id === id));
    const sorted = ds.sort((a, b) => driverRating(a) - driverRating(b) || a.id.localeCompare(b.id));
    const mate = sorted[sorted.length - 1];
    lastChance = {
      teamId: t.id,
      rank: ranks.get(t.id),
      salary: world.driverMode.contracts.lastChanceSalary,
      years: 1,
      goal: goalFor(world, ranks.get(t.id)),
      replaces: t.id === pd.contract.teamId || sorted.length < SEATS ? null : sorted[0].id,
      teammate: { id: mate.id, name: mate.name, rating: driverRating(mate), stats: Object.fromEntries(DRIVER_STATS.map((k) => [k, mate[k]])) },
      renew: t.id === pd.contract.teamId,
      lastChance: true,
    };
  }
  return {
    year,
    age: pd.age,
    summary,
    goal,
    goalMet: !!goal.achieved,
    stats: DRIVER_STATS.map((stat) => ({ stat, from: start.stats[stat], to: pd.stats[stat] })),
    statSum: { from: statSum(start.stats), to: statSum(pd.stats) },
    reputation: { from: start.reputation, now: pd.reputation, season, to: repTo, rival: rivalWon ? world.driverMode.rival.season : 0 },
    rival,
    rivalWon,
    trust: pd.trust,
    trustFrom: start && typeof start.trust === 'number' ? start.trust : null,
    contract: pd.contract,
    contractLeft,
    offers,
    lastChance,
    retire,
  };
}

/**
 * 이번 시즌 레이스 기록(records)에서 커리어 평가에 쓸 것을 뽑는다 (세이브 버전 10):
 * { n 레이스 수, pf 포인트 레이스, dnf 리타이어·실격, tr 평균 신뢰도, fw 첫 우승 라운드, fpd 첫 포디움 라운드, bg [라운드, 출발, 도착] 가장 많이 올라온 레이스 }
 * 없는 것은 넣지 않는다
 */
function seasonFacts(world, pd) {
  const recs = pd.records;
  const out = { n: recs.length, pf: 0, dnf: 0 };
  if (!recs.length) return out;
  // 신뢰도는 레이스마다 변화량(t)만 있으므로 시즌 끝 값에서 거꾸로 되짚는다
  let level = pd.trust;
  let sum = 0;
  for (let i = recs.length - 1; i >= 0; i--) {
    sum += level;
    level -= recs[i].t;
  }
  out.tr = Math.round(sum / recs.length);
  let best = null;
  for (const r of recs) {
    if (r.p !== null && pointsFor(world, r.p, r.s) > 0) out.pf += 1;
    if (r.s !== 'finished') out.dnf += 1;
    if (r.p === 1 && out.fw === undefined) out.fw = r.r;
    if (r.p !== null && r.p <= 3 && out.fpd === undefined) out.fpd = r.r;
    if (r.p !== null && Number.isInteger(r.g) && r.g - r.p > 0 && (!best || r.g - r.p > best[1] - best[2])) best = [r.r, r.g, r.p];
  }
  if (best) out.bg = best;
  return out;
}

/** 이번 시즌을 커리어 기록에 넣고 시즌 평판을 반영한다 (같은 시즌을 두 번 넣지 않는다) */
function closeSeason(world, save, review) {
  const pd = save.playerDriver;
  if (pd.history.some((h) => h.y === review.year)) return;
  const s = review.summary;
  pd.reputation = review.reputation.to;
  const entry = {
    y: review.year, t: pd.contract.teamId, a: pd.age, p: s.position, pts: s.points, w: s.wins, pd: s.podiums,
    c: s.team.position, ch: s.champion ? 1 : 0, g: review.goalMet ? 1 : 0, ss: review.statSum.to, rep: pd.reputation,
    ...seasonFacts(world, pd),
  };
  if (pd.seasonStart && Number.isInteger(pd.seasonStart.rk)) entry.rk = pd.seasonStart.rk;
  // 섞인 일정이면 그 순서를 같이 남긴다 (세이브 버전 14): fw·fpd·bg의 라운드 번호를 서킷으로 바꿀 때 쓴다
  if (calendarCircuits(world, save.calendar)) entry.cal = [...save.calendar];
  pd.history.push(entry);
}

// ---- 연봉 협상 (5단계-30). 규칙 숫자는 world.json driverMode.negotiation ----

export const NEGO_KINDS = ['salary', 'years', 'lead'];

/** 이번 시즌 협상 결과를 제안에 반영한다: 성공한 요구는 제안에 더하고, 협상이 틀어져 철회한 제안은 뺀다 */
function withNegotiation(world, pd, year, offers) {
  const n = pd.nego && pd.nego.y === year ? pd.nego.list : [];
  if (!n.length) return offers;
  const cfg = world.driverMode.negotiation;
  const out = [];
  for (const o of offers) {
    const e = n.find((x) => x.t === o.teamId);
    if (!e) { out.push(o); continue; }
    if (e.gone) continue;
    const m = { ...o, negotiated: e.k, negoOk: !!e.ok };
    if (e.ok && e.k === 'salary') m.salary = round1(o.salary * (1 + cfg.salaryUp));
    if (e.ok && e.k === 'years') m.years = Math.min(world.career.maxContractYears, o.years + 1);
    if (e.ok && e.k === 'lead') m.lead = true;
    out.push(m);
  }
  return out;
}

/**
 * 제안 하나에 할 수 있는 협상과 성공 확률 (시즌이 끝나고 계약이 끝났을 때, 팀마다 한 번).
 * 확률(%) = 요구별 기본 + (평판 − repFrom)×repWeight + 재계약이면 (신뢰도 − 50)×trustWeight + 다른 제안 수×otherOffers,
 *   1번 드라이버는 팀메이트가 나보다 종합이 높으면 그 차이×leadMatePenalty만큼 낮다. min~max로 자른다.
 * 실패하면 walkAway 확률로 팀이 제안을 거둬들인다 (다른 제안이 남아 있을 때만).
 * world: 기본 데이터. 돌려주는 값: { done: { kind, ok } | null, canWalk, options: [{ kind, chance, can, why }] } | null (협상할 수 없는 제안)
 */
export function negotiationView(world, save, offer, review = null) {
  if (!offer || offer.lastChance) return null;
  const pd = save.playerDriver;
  const cfg = world.driverMode.negotiation;
  const rv = review || endSeasonReview(world, save);
  if (rv.contractLeft) return null;
  const e = pd.nego && pd.nego.y === rv.year ? pd.nego.list.find((x) => x.t === offer.teamId) : null;
  const others = rv.offers.filter((o) => o.teamId !== offer.teamId).length;
  const base = (rv.reputation.to - cfg.repFrom) * cfg.repWeight + (offer.renew ? (pd.trust - 50) * cfg.trustWeight : 0) + others * cfg.otherOffers;
  const myRating = driverRating(pd.stats);
  const options = NEGO_KINDS.map((kind) => {
    let chance = cfg.base[kind] + base;
    let can = true;
    let why = null;
    if (kind === 'lead' && offer.teammate && offer.teammate.rating > myRating) chance -= (offer.teammate.rating - myRating) * cfg.leadMatePenalty;
    if (kind === 'years' && offer.years >= world.career.maxContractYears) { can = false; why = '이미 가장 긴 계약이에요'; }
    return { kind, chance: Math.round(Math.max(cfg.min, Math.min(cfg.max, chance))), can, why };
  });
  return { done: e ? { kind: e.k, ok: !!e.ok } : null, canWalk: others > 0, walkAway: Math.round(cfg.walkAway * 100), options };
}

/**
 * 협상한다 (세이브를 바꾼다). teamId: 제안한 팀, kind: 'salary' | 'years' | 'lead'. 시드 난수라 같은 세이브면 같은 결과.
 * 돌려주는 값: { ok, gone(제안 철회), kind, chance }
 */
export function negotiate(world, save, teamId, kind) {
  const pd = save.playerDriver;
  if (!NEGO_KINDS.includes(kind)) throw new Error('없는 요구예요');
  if (save.round < world.circuits.length) throw new Error('시즌이 끝난 뒤에 협상할 수 있어요');
  const rv = endSeasonReview(world, save);
  const offer = rv.offers.find((o) => o.teamId === teamId);
  if (!offer) throw new Error('이 팀의 제안이 없어요');
  const view = negotiationView(world, save, offer, rv);
  if (!view) throw new Error('이 제안은 협상할 수 없어요');
  if (view.done) throw new Error('이 팀과는 이미 협상했어요');
  const opt = view.options.find((o) => o.kind === kind);
  if (!opt.can) throw new Error(opt.why);
  const rng = createRng(`nego:${seasonSeed(save)}:${teamId}:${kind}`);
  const ok = rng.next() * 100 < opt.chance;
  const gone = !ok && view.canWalk && rng.chance(world.driverMode.negotiation.walkAway);
  if (!pd.nego || pd.nego.y !== rv.year) pd.nego = { y: rv.year, list: [] };
  pd.nego.list.push({ t: teamId, k: kind, ok: ok ? 1 : 0, gone: gone ? 1 : 0 });
  return { ok, gone, kind, chance: opt.chance };
}

/** 고른 제안이 시즌 끝 평가의 제안 중 하나인지 확인하고 평가 쪽 제안을 돌려준다 */
function pickedOffer(review, offer) {
  const list = review.lastChance ? [...review.offers, review.lastChance] : review.offers;
  return list.find((o) => o.teamId === offer.teamId) || null;
}

/**
 * 다음 시즌으로 (드라이버 모드). 세이브를 바로 바꾼다. world: 기본 데이터(world.json)
 * choice: { offer } (계약이 끝났을 때 고른 제안 — endSeasonReview의 offers나 lastChance) | {} (계약이 남아 같은 팀으로)
 * 순서: 시즌 기록·평판 → 세계 시즌 넘기기(startNextSeason) → 내 드라이버 나이 +1과 성장·하락 → 계약·시즌 목표
 * 성장·하락: AI 드라이버와 같은 규칙(나이, 순위 보너스)으로 생긴 변화를 지금 능력치(훈련한 값)에 더한다.
 *   오르는 건 잠재력까지, 내려갈 때는 잠재력 한도도 같이 내려간다 (나이가 들면 다시 훈련해도 예전만큼 못 올린다)
 * 돌려주는 값: { year, news, teamId, moved(팀을 옮겼으면 true), changes: [{ stat, delta }], saved(컨디션 관리로 막은 하락) }
 */
export function startDriverSeason(world, save, choice = {}) {
  const pd = save.playerDriver;
  if (pd.retired) throw new Error('은퇴한 드라이버예요');
  if (save.round < world.circuits.length) throw new Error('시즌이 아직 끝나지 않았어요');
  const review = endSeasonReview(world, save);
  if (review.retire.forced) throw new Error('은퇴할 나이예요');
  let offer = null;
  if (!review.contractLeft) {
    offer = choice.offer ? pickedOffer(review, choice.offer) : null;
    if (!offer) throw new Error('계약할 팀을 골라야 해요');
  }
  const oldTeam = pd.contract.teamId;
  const seed = seasonSeed(save);
  closeSeason(world, save, review);
  const out = startNextSeason(world, save, { playerTeamId: offer ? offer.teamId : oldTeam });

  // 나이 +1, 성장·하락 (AI와 같은 규칙의 변화량을 지금 능력치에 더한다)
  const d = { id: pd.id, age: pd.age, ...pd.stats };
  const before = { ...d };
  growDriver(world, d, seed, review.summary.position);
  pd.age = d.age;
  // 컨디션 관리 (5단계-10): 떨어지는 양의 share까지, 컨디션 1당 1씩 막는다 (많이 떨어지는 능력치부터)
  const drops = DRIVER_STATS.map((stat) => ({ stat, n: Math.max(0, before[stat] - d[stat]) })).filter((x) => x.n > 0);
  const dropTotal = drops.reduce((s, x) => s + x.n, 0);
  let saved = Math.min(pd.care || 0, Math.floor(dropTotal * world.driverMode.care.share));
  pd.care = (pd.care || 0) - saved;
  const savedNow = saved;
  while (saved > 0) {
    drops.sort((a, b) => b.n - a.n || DRIVER_STATS.indexOf(a.stat) - DRIVER_STATS.indexOf(b.stat));
    drops[0].n -= 1;
    d[drops[0].stat] += 1;
    saved -= 1;
  }
  const changes = [];
  for (const stat of DRIVER_STATS) {
    const delta = d[stat] - before[stat];
    const was = pd.stats[stat];
    if (delta > 0) pd.stats[stat] = Math.min(was + delta, Math.max(was, pd.potential[stat]));
    else if (delta < 0) {
      pd.stats[stat] = clampStat(world, was + delta);
      pd.potential[stat] = Math.max(pd.stats[stat], pd.potential[stat] + delta);
    }
    if (pd.stats[stat] !== was) changes.push({ stat, delta: pd.stats[stat] - was });
  }

  // 계약과 시즌 목표
  const next = save.seasonYear;
  const teamName = (id) => worldForSave(world, save).teams.find((t) => t.id === id).name;
  const moved = !!offer && offer.teamId !== oldTeam;
  if (offer) {
    pd.contract = { teamId: offer.teamId, salary: offer.salary, years: offer.years, startYear: next, untilYear: next + offer.years - 1, goal: { ...offer.goal } };
    if (offer.lead) pd.contract.lead = true; // 1번 드라이버 대우 (연봉 협상, 5단계-30)
    out.news.unshift(moved
      ? `이적: ${pd.name} · ${teamName(oldTeam)} → ${teamName(offer.teamId)} · 연 ${offer.salary}M · ${pd.contract.untilYear}년까지`
      : `재계약: ${pd.name} · ${teamName(offer.teamId)} · 연 ${offer.salary}M · ${pd.contract.untilYear}년까지`);
  }
  if (moved) pd.trust = world.driverMode.start.trust; // 새 팀은 신뢰도를 처음부터
  const live = worldForSave(world, save);
  const rank = expectedRanks(live, save.cars).get(pd.contract.teamId);
  pd.seasonGoal = { ...goalFor(world, rank), year: next, done: false };
  pd.seasonStart = { stats: { ...pd.stats }, reputation: pd.reputation, trust: pd.trust, rk: rank };
  pd.records = [];
  pd.nego = null;
  pd.injury = null; // 시즌 사이에 다 낫는다
  syncPlayerDriver(save);
  pd.rival = pickRival(worldForSave(world, save), save);
  save.news = out.news;
  return { year: next, news: out.news, teamId: pd.contract.teamId, moved, changes, saved: savedNow };
}

/**
 * 은퇴한다. 이번 시즌을 기록하고 playerDriver.retired를 남긴다. why: shouldRetire의 reason이나 'choice'
 * 시즌이 끝났을 때는 언제든 (권유가 없어도). opts.now: 시즌 중에도 바로 은퇴 (개발자 요청, 5단계-17):
 *   이번 시즌은 지금까지 달린 레이스만 기록한다 (part: 1). 시즌 중이라 챔피언·시즌 목표·시즌 평판 변화는 없다.
 *   이번 시즌 레이스를 하나도 안 달렸으면 이번 시즌은 기록하지 않는다. 커리어에서 레이스를 하나도 안 달렸으면 은퇴할 수 없다
 */
export function retireDriver(world, save, opts = {}) {
  const pd = save.playerDriver;
  if (pd.retired) return pd.retired;
  if (save.round >= world.circuits.length) {
    const review = endSeasonReview(world, save);
    closeSeason(world, save, review);
    pd.retired = { y: review.year, age: pd.age, why: review.retire.reason || 'choice' };
    return pd.retired;
  }
  if (!opts.now) throw new Error('시즌이 끝난 뒤에 은퇴할 수 있어요');
  if (!pd.history.length && !pd.records.length) throw new Error('첫 레이스를 달린 뒤에 은퇴할 수 있어요');
  if (pd.records.length) closeSeasonPart(world, save);
  pd.retired = { y: save.seasonYear, age: pd.age, why: 'choice', mid: true };
  return pd.retired;
}

/** 시즌 중 은퇴: 지금까지 달린 레이스로 이번 시즌 기록을 남긴다 (챔피언·목표 없음, 평판은 그대로) */
function closeSeasonPart(world, save) {
  const pd = save.playerDriver;
  const year = save.seasonYear;
  if (pd.history.some((h) => h.y === year)) return;
  const s = seasonSummary(worldForSave(world, save), save);
  const entry = {
    y: year, t: pd.contract.teamId, a: pd.age, p: s.position, pts: s.points, w: s.wins, pd: s.podiums,
    c: s.team.position, ch: 0, g: 0, ss: statSum(pd.stats), rep: pd.reputation, part: 1,
    ...seasonFacts(world, pd),
  };
  if (pd.seasonStart && Number.isInteger(pd.seasonStart.rk)) entry.rk = pd.seasonStart.rk;
  // 섞인 일정이면 그 순서를 같이 남긴다 (세이브 버전 14): fw·fpd·bg의 라운드 번호를 서킷으로 바꿀 때 쓴다
  if (calendarCircuits(world, save.calendar)) entry.cal = [...save.calendar];
  pd.history.push(entry);
}

/**
 * 커리어 요약 (은퇴 화면): { seasons, wins, podiums, championships, points, teams: [팀 id, 처음 간 순서], best(최고 드라이버 순위), bestYear,
 *   firstYear, lastYear, retired, rows: history 그대로 }
 */
export function careerSummary(save) {
  const pd = save.playerDriver;
  const h = pd.history;
  const teams = [];
  for (const x of h) if (!teams.includes(x.t)) teams.push(x.t);
  const bestRow = h.reduce((b, x) => (!b || x.p < b.p ? x : b), null);
  const sum = (k) => h.reduce((total, x) => total + x[k], 0);
  return {
    seasons: h.length,
    wins: sum('w'),
    podiums: sum('pd'),
    championships: sum('ch'),
    points: sum('pts'),
    teams,
    best: bestRow ? bestRow.p : null,
    bestYear: bestRow ? bestRow.y : null,
    firstYear: h.length ? h[0].y : save.seasonYear,
    lastYear: h.length ? h[h.length - 1].y : save.seasonYear,
    retired: pd.retired || null,
    rows: h,
  };
}

// ---- 커리어 평가 점수 (5단계-6). 기준 숫자는 이 파일 맨 위 CAREER_SCORE ----

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const lin = (x, from, to) => clamp01((x - from) / (to - from));
const one = (x) => Math.round(x * 10) / 10;

/** 등급 (S/A/B/C/D) */
export function careerGrade(total) {
  return CAREER_SCORE.grades.find(([, min]) => total >= min)[0];
}

const GRADE_LEAD = {
  S: '한 시대를 지배한 커리어.',
  A: '정상급에서 오래 경쟁한 훌륭한 커리어.',
  B: '실력으로 자리를 지킨 탄탄한 커리어.',
  C: '쉽지 않은 길에서 끝까지 버틴 커리어.',
  D: '끝내 꽃피우지 못한 아쉬운 커리어.',
};

/**
 * 드라이버 커리어를 채점한다 (화면을 건드리지 않는다). world: 기본 데이터(world.json), driver: playerDriver (history, origin, 평판 등)
 * 돌려주는 값: { total(0~100), grade, title, summary(한 줄 총평), highlights: [글 최대 3개],
 *   parts: [{ key, label, score, max }] (성취·성장·꾸준함·도전·평판), facts: { seasons, wins, podiums, championships, best, startRank, bestRank, potentialRate, pointsRate, dnfRate, avgTrust, stars } }
 */
export function evaluateCareer(world, driver) {
  const K = CAREER_SCORE;
  const h = driver.history || [];
  const sum = (k) => h.reduce((t, x) => t + (x[k] || 0), 0);
  const seasons = h.length;
  const championships = sum('ch');
  const wins = sum('w');
  const podiums = sum('pd');
  const best = seasons ? Math.min(...h.map((x) => x.p)) : null;

  // 성취: 챔피언·우승·포디움·최고 시즌 순위
  const a = K.achievement;
  const placeHit = best ? a.bestPlace.find(([rank]) => best <= rank) : null;
  const achievement = Math.min(a.max,
    Math.min(a.championCap, championships * a.champion) + Math.min(a.winCap, wins * a.win) + Math.min(a.podiumCap, podiums * a.podium) + (placeHit ? placeHit[1] : 0));

  // 성장: 처음 능력치 합계 → 최고 합계, 처음 잠재력 대비 달성률
  const g = K.growth;
  // 처음 능력치 합계 (코인 강화로 처음 포인트가 늘면 그만큼 높다. 세이브 버전 11 전에는 기본 합계)
  const startSum = driver.origin && driver.origin.ss ? driver.origin.ss : world.driverMode.create.total;
  const peak = Math.max(startSum, statSum(driver.stats), ...h.map((x) => x.ss));
  const potentialSum = driver.origin && driver.origin.ps ? driver.origin.ps : statSum(driver.potential);
  const potentialRate = peak / potentialSum;
  const growth = Math.min(g.max, Math.min(g.gainCap, (peak - startSum) * g.gainPerPoint) + lin(potentialRate, g.potentialFrom, g.potentialTo) * g.potentialPoints);

  // 꾸준함: 시즌 수, 포인트 레이스 비율, 리타이어 비율 (레이스 수가 기록된 시즌만)
  const c = K.consistency;
  const counted = h.filter((x) => x.n > 0);
  const races = counted.reduce((t, x) => t + x.n, 0);
  const pointsRate = races ? counted.reduce((t, x) => t + x.pf, 0) / races : null;
  const dnfRate = races ? counted.reduce((t, x) => t + x.dnf, 0) / races : null;
  const consistency = Math.min(c.max,
    lin(seasons, 0, c.seasonsFull) * c.seasonsPoints +
    (pointsRate === null ? 0 : Math.sqrt(lin(pointsRate, 0, c.pointsRateFull)) * c.pointsRatePoints) +
    (dnfRate === null ? 0 : (1 - lin(dnfRate, 0, c.dnfRateZero)) * c.dnfPoints));

  // 도전: 첫 팀 예상 순위 → 가장 좋았던 팀 예상 순위 (기록이 없는 시즌은 기본 데이터의 예상 순위로)
  const ch = K.challenge;
  let baseRanks = null;
  const rankOf = (x) => {
    if (Number.isInteger(x.rk)) return x.rk;
    if (!baseRanks) baseRanks = expectedRanks(world, Object.fromEntries(world.cars.map((car) => [car.id, car])));
    return baseRanks.get(x.t);
  };
  const ranks = h.map(rankOf);
  const startRank = driver.origin && Number.isInteger(driver.origin.rk) ? driver.origin.rk : ranks.length ? ranks[0] : null;
  const bestRank = ranks.length ? Math.min(...ranks) : startRank;
  const topHit = bestRank ? ch.topTeam.find(([rank]) => bestRank <= rank) : null;
  const challenge = startRank === null ? 0 : Math.min(ch.max, Math.min(ch.stepCap, Math.max(0, startRank - bestRank) * ch.perStep) + (topHit ? topHit[1] : 0));

  // 평판: 최종 평판, 평균 팀 신뢰도
  const r = K.reputation;
  const trusts = h.filter((x) => typeof x.tr === 'number').map((x) => x.tr);
  const avgTrust = trusts.length ? trusts.reduce((t, x) => t + x, 0) / trusts.length : driver.trust;
  const reputation = Math.min(r.max, (driver.reputation / 100) * r.finalPoints + lin(avgTrust, r.trustFrom, r.trustTo) * r.trustPoints);

  const parts = [
    { key: 'achievement', label: '성취', score: one(achievement), max: a.max },
    { key: 'growth', label: '성장', score: one(growth), max: g.max },
    { key: 'consistency', label: '꾸준함', score: one(consistency), max: c.max },
    { key: 'challenge', label: '도전', score: one(challenge), max: ch.max },
    { key: 'reputation', label: '평판', score: one(reputation), max: r.max },
  ];
  // 총점은 소수점 아래를 버린다 (89.5점이 반올림으로 S가 되지 않게). 1e-9는 계산 오차 보정
  const total = Math.max(0, Math.min(100, Math.floor(achievement + growth + consistency + challenge + reputation + 1e-9)));
  const grade = careerGrade(total);
  const avgPotential = potentialSum / DRIVER_STATS.length;
  const stars = 1 + world.driverMode.potential.stars.filter((x) => avgPotential >= x).length;
  const facts = { seasons, wins, podiums, championships, best, startRank, bestRank, potentialRate: one(potentialRate * 100) / 100, pointsRate, dnfRate, avgTrust: Math.round(avgTrust), stars };
  return { total, grade, title: careerTitle(grade, facts), summary: careerLine(grade, facts), highlights: careerHighlights(world, h, ranks), parts, facts };
}

/** 칭호: 특징이 뚜렷하면 그 칭호, 아니면 등급 칭호 (위에서부터 먼저 맞는 것) */
function careerTitle(grade, f) {
  const t = CAREER_SCORE.titles;
  if (f.championships >= 3) return '왕조의 지배자';
  if (f.championships >= 2) return '다회 챔피언';
  if (grade === 'S') return '살아 있는 전설';
  if (f.startRank >= t.climbFrom && f.bestRank <= t.climbTo) return '밑바닥에서 정상까지';
  if (f.championships === 1) return '월드 챔피언';
  if (f.wins >= t.manyWins) return '무관의 제왕';
  if (f.stars >= t.talentStars && f.wins < t.talentWins) return '피지 못한 재능';
  if (f.seasons >= t.longSeasons) return '철인 드라이버';
  if (f.seasons <= t.shortSeasons) return '스쳐 간 유망주';
  if (f.pointsRate !== null && f.pointsRate >= t.steadyRate && f.wins === 0) return '꾸준함의 대명사';
  return { A: '스타 드라이버', B: '실력파 드라이버', C: '성실한 드라이버', D: '도전자' }[grade];
}

/** 한 줄 총평 */
function careerLine(grade, f) {
  const bits = [`${f.seasons}시즌`];
  if (f.championships) bits.push(`챔피언 ${f.championships}번`);
  if (f.wins) bits.push(`우승 ${f.wins}번`);
  else if (f.podiums) bits.push(`포디움 ${f.podiums}번`);
  else if (f.best) bits.push(`최고 ${f.best}위`);
  return `${GRADE_LEAD[grade]} ${bits.join(', ')}.`;
}

/** 하이라이트 최대 3개: 첫 챔피언, 첫 우승, 최고의 시즌, 가장 큰 역전, 첫 포디움, 팀 올라가기. 기록에 있는 것만 */
function careerHighlights(world, h, ranks) {
  const out = [];
  const circuit = (round, x) => {
    const list = calendarCircuits(world, x.cal) || world.circuits; // 그 시즌의 일정 (cal 없으면 world.json 순서)
    return Number.isInteger(round) && list[round - 1] ? list[round - 1].name : null;
  };
  const title = h.find((x) => x.ch);
  if (title) out.push(`${title.y} 시즌 드라이버 챔피언 (${title.a}세, ${title.pts}점)`);
  const firstWin = h.find((x) => x.w > 0);
  if (firstWin) {
    const where = circuit(firstWin.fw, firstWin);
    out.push(where ? `${firstWin.y} ${where}에서 첫 우승 (${firstWin.a}세)` : `${firstWin.y} 시즌 첫 우승 (${firstWin.a}세)`);
  }
  const bestSeason = [...h].sort((x, y) => x.p - y.p || y.pts - x.pts)[0];
  if (bestSeason && bestSeason.pts > 0 && !(title && bestSeason === title)) {
    out.push(`최고의 시즌: ${bestSeason.y} 드라이버 순위 ${bestSeason.p}위 (${bestSeason.pts}점${bestSeason.w ? `, 우승 ${bestSeason.w}번` : ''})`);
  }
  let gain = null;
  for (const x of h) if (Array.isArray(x.bg) && (!gain || x.bg[1] - x.bg[2] > gain.bg[1] - gain.bg[2])) gain = x;
  if (gain && gain.bg[1] - gain.bg[2] >= 3 && circuit(gain.bg[0], gain)) {
    out.push(`가장 큰 역전: ${gain.y} ${circuit(gain.bg[0], gain)} ${gain.bg[1]}위 출발 → ${gain.bg[2]}위 (${gain.bg[1] - gain.bg[2]}계단)`);
  }
  const firstPodium = h.find((x) => x.pd > 0);
  if (firstPodium && !firstWin) {
    const where = circuit(firstPodium.fpd, firstPodium);
    out.push(where ? `${firstPodium.y} ${where}에서 첫 포디움 (${firstPodium.a}세)` : `${firstPodium.y} 시즌 첫 포디움 (${firstPodium.a}세)`);
  }
  if (ranks.length > 1) {
    const bestRank = Math.min(...ranks);
    const i = ranks.indexOf(bestRank);
    const team = world.teams.find((t) => t.id === h[i].t);
    if (bestRank < ranks[0] && i > 0 && team) out.push(`${h[i].y} 시즌 ${team.name} 합류: 예상 ${ranks[0]}위 팀에서 ${bestRank}위 팀까지`);
  }
  return out.slice(0, 3);
}
