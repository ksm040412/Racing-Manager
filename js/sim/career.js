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

import { createRng } from './random.js';
import { seasonStandings, seasonSeed, expandResult, pointsFor } from './season.js';
import { DEV_AREAS, round1, staffSeasonSalary, emptySponsorFinance } from './economy.js';
import { boardVerdict, seasonGoal, expectedRanks } from './board.js';
import { carScore } from './pace.js';

export const DRIVER_FIELDS = ['id', 'name', 'nationality', 'age', 'speed', 'consistency', 'overtaking', 'defending', 'tyreManagement', 'salary', 'contractEnd', 'trait'];
export const DRIVER_STATS = ['speed', 'consistency', 'overtaking', 'defending', 'tyreManagement'];
export const TRAITS = ['money', 'winner', 'loyal', 'balanced'];
/** 결과 저장 방식(번호 한 글자) 때문에 드라이버는 36명까지 */
export const MAX_DRIVERS = 36;
const SEATS = 2;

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
  return world.drivers.map((d) => packDriver({ ...d, trait: TRAITS.includes(d.trait) ? d.trait : 'balanced' }));
}

/**
 * 세이브에 맞춘 세계: 드라이버 목록과 팀 드라이버 구성을 세이브 것으로 바꾼다.
 * 레이스·순위·예산 계산은 모두 이 세계로 한다. (팀, 차량, 서킷 같은 나머지는 기본 데이터 그대로)
 */
export function worldForSave(world, save) {
  if (!save || !Array.isArray(save.drivers)) return world;
  const names = save.teamNames || {};
  return {
    ...world,
    drivers: save.drivers.map(unpackDriver),
    teams: world.teams.map((t) => {
      const nm = names[t.id];
      return { ...t, ...(nm ? { name: nm[0], color: nm[1] } : {}), driverIds: [...save.teams[t.id].driverIds] };
    }),
  };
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
  if (verdict.fired && (!options.newTeamId || options.newTeamId === oldTeam || !world.teams.some((t) => t.id === options.newTeamId))) {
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
  let warnings = verdict.warnings;
  if (verdict.fired) {
    myId = options.newTeamId;
    save.playerTeamId = myId;
    save.signings = []; // 예전 팀에서 맺은 계약은 없어진다
    warnings = 0;
    news.push(`경질: ${teamName(oldTeam)} 단장에서 물러나고 ${teamName(myId)} 단장이 됐어요`);
  } else if (verdict.status === 'bad') {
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
  for (const d of pool.values()) growDriver(world, d, seed, place.get(d.id));

  // 3. 은퇴
  for (const d of [...pool.values()]) {
    if (signed.has(d.id)) continue;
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
  for (const id of verdict.fired ? [] : [...seats[myId]]) {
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
    if (t.id === myId && !verdict.fired) continue;
    for (const id of [...seats[t.id]]) {
      const d = pool.get(id);
      if (d.contractEnd > year) continue;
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
  const aiOrder = world.teams.filter((t) => t.id !== myId).map((t) => t.id).sort((a, b) => ranks.get(a) - ranks.get(b));
  for (let pass = 0; pass < SEATS; pass++) {
    for (const id of aiOrder) if (seats[id].length < SEATS) signFor(id, false);
  }
  while (seats[myId].length < SEATS) signFor(myId, true);

  // 계약이 끝났던 드라이버가 어디로 갔는지
  for (const [id, from] of released) {
    const d = pool.get(id);
    const to = teamOf(id);
    if (autoSigned.has(id)) continue;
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
  save.round = 0;
  save.results = [];
  save.devLog = [];
  save.signings = [];
  save.offers = {};
  // 새 시즌 이사회 목표: 팀 수준(예상 순위)에 맞게
  const goal = seasonGoal(worldForSave(world, save), save.cars, myId);
  save.board = { goal, warnings };
  news.unshift(`${next} 시즌 이사회 목표: ${goal.text}`);
  save.news = news;
  return { news, year: next, fired: verdict.fired, teamId: myId };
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

/** 내 드라이버를 save.drivers 목록 모양으로 */
function playerTuple(pd) {
  return packDriver({
    id: pd.id,
    name: pd.name,
    nationality: pd.nationality,
    age: pd.age,
    ...pd.stats,
    salary: pd.contract ? pd.contract.salary : 0,
    contractEnd: pd.contract ? pd.contract.untilYear : 0,
    trait: 'balanced',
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
  save.mode = 'driver';
  save.playerDriver = pd;
  save.playerTeamId = offer.teamId;
  syncPlayerDriver(save);
  team.driverIds[seat] = pd.id;
  return save;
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
  if (save.playerTeamId !== c.teamId || !save.teams[c.teamId].driverIds.includes(pd.id)) throw new Error('세이브의 내 드라이버 팀 정보가 맞지 않아요');
  const g = pd.seasonGoal;
  if (!g || !GOAL_TYPES.includes(g.type) || !Number.isInteger(g.target) || typeof g.text !== 'string' || !Number.isInteger(g.year) || typeof g.done !== 'boolean') {
    throw new Error('세이브의 내 드라이버 시즌 목표가 망가졌어요');
  }
  const tuple = save.drivers.find((d) => d[0] === pd.id);
  if (!tuple || JSON.stringify(tuple) !== JSON.stringify(playerTuple(pd))) throw new Error(BAD);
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
 * 돌려주는 값: { xp, xpBase, xpBonus, expected, trainingPoints, trust, trustParts: [{ why, value }], goalDone, reputation }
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

  // 팀 신뢰도
  const parts = [];
  const add = (why, value) => { if (value) parts.push({ why, value }); };
  if (me && me.status === 'dnf') add(me.retireReason === 'crash' ? 'crash' : 'mechanical', me.retireReason === 'crash' ? tr.crash : tr.mechanical);
  else if (me && me.status === 'dsq') add('dsq', tr.dsq);
  else if (finished) {
    if (mate && mate.status === 'finished') add(me.position < mate.position ? 'beatMate' : 'loseMate', me.position < mate.position ? tr.beatMate : tr.loseMate);
    else if (mate) add('mateOut', tr.mateOut);
    if (expected - me.position >= 3) add('aboveExpected', tr.aboveExpected);
  }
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

  pd.records.push({ y: save.seasonYear, r: save.round, p: me && me.status === 'finished' ? me.position : null, s: me ? me.status : 'dnf', xp, t: trust });
  return { xp, xpBase: gr.xpBase, xpBonus, expected, trainingPoints, trust, trustParts: parts, goalDone, reputation: 0 };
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

/** 시즌 끝 평가 (시즌 목표, 나이 변화, 계약 만료 시 제안). 아직 틀 */
export function endSeasonReview(world, save) {
  return { goalMet: null, offers: [] };
}

/** 은퇴할 때인지 (38세부터). 다음 단계에서 성적·평판도 함께 본다 */
export function shouldRetire(driver) {
  return !!driver && driver.age >= RETIRE_AGE;
}
