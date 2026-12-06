// 예산과 차량 개발: 스폰서 수입, 레이스 상금, 드라이버 연봉, 개발 투자, AI 팀 개발.
// 화면(DOM)을 건드리지 않는다. 난수는 시드 기반(random.js)만 쓴다.
// 돈 단위는 M(백만). 세이브 코드가 길어지지 않게 돈과 차량 수치는 소수 첫째 자리까지만 저장한다.
//
// 세이브에 쓰는 것 (세이브 버전 2)
//   save.teams[팀].budget     지금 가진 돈
//   save.teams[팀].dev        이번 시즌 부문별 투자 횟수 [파워유닛, 공력, 섀시, 신뢰성] (같은 부문일수록 효과가 줄어든다)
//   save.teams[팀].projects   진행 중인 개발 [{ a: 부문, p: 패키지, g: 예상 상승, c: 비용, s: 시작 라운드, d: 완료 라운드 }]
//   save.finance              내 팀 이번 시즌 돈 흐름 { sponsor, prize, salary, development, lastPrize, lastSalary }
//   save.devLog               내 팀 끝난 개발 [{ r: 완료 라운드, a: 부문, g: 실제 상승 }]
//   save.teams[팀].staff      (세이브 버전 4) [기술감독 레벨, 레이스 엔지니어 레벨, 시설 레벨]. 0이 기본 (AI 팀은 늘 0)
//   save.finance.staff        (세이브 버전 4) 내 팀 이번 시즌 스태프·시설에 쓴 돈
//   save.finance.mission      (세이브 버전 5) 내 팀 이번 시즌 스폰서 미션 보상, missionWins 성공 횟수
//   save.finance.bonus        (세이브 버전 5) 내 팀 이번 시즌 특별 보너스 (lastMission, lastBonus: 지난 레이스)

import { createRng } from './random.js';
import { seasonSeed } from './season.js';
import { raceBonuses, bonusByTeam, missionDone } from './sponsor.js';

export const DEV_AREAS = ['powerUnit', 'aero', 'chassis', 'reliability'];
export const DEV_PACKAGES = ['small', 'medium', 'large'];
/** 스태프·시설 종류 (save.teams[팀].staff 배열 순서) */
export const STAFF_KINDS = ['technicalDirector', 'raceEngineer', 'facility'];

export function round1(x) {
  return Math.round(x * 10) / 10;
}

function worldTeam(world, teamId) {
  return world.teams.find((t) => t.id === teamId);
}

/** 시즌 시작 스폰서 수입 */
export function sponsorIncome(world, teamId) {
  return worldTeam(world, teamId).sponsor || 0;
}

/** 순위별 상금 (실격은 0, 리타이어는 분류된 순위만큼) */
export function prizeFor(world, position, status) {
  if (status === 'dsq') return 0;
  return world.economy.prizeByPosition[position - 1] || 0;
}

/** 이 팀 드라이버 연봉 합 (한 시즌) */
export function seasonSalary(world, driverIds) {
  return driverIds.reduce((sum, id) => {
    const d = world.drivers.find((x) => x.id === id);
    return sum + (d ? d.salary : 0);
  }, 0);
}

/** 레이스 한 번마다 나가는 연봉 */
export function salaryPerRace(world, save, teamId) {
  return seasonSalary(world, save.teams[teamId].driverIds) / world.circuits.length;
}

/** 남은 레이스 동안 나갈 연봉 */
export function remainingSalary(world, save, teamId) {
  return salaryPerRace(world, save, teamId) * (world.circuits.length - save.round);
}

/** 개발에 쓸 수 있는 돈 = 예산 - 남은 연봉 (연봉을 못 줄 만큼 쓰지 않게) */
export function spendable(world, save, teamId) {
  return Math.max(0, round1(save.teams[teamId].budget - remainingSalary(world, save, teamId)));
}

/** 새 게임용 팀 상태 (세이브 버전 2) */
export function initialTeamState(world, team) {
  return {
    budget: round1(team.budget + sponsorIncome(world, team.id)),
    driverIds: [...team.driverIds],
    carId: team.carId,
    dev: [0, 0, 0, 0],
    projects: [],
    staff: [0, 0, 0],
  };
}

/** 새 게임용 내 팀 돈 기록 */
export function initialFinance(world, teamId) {
  return { sponsor: sponsorIncome(world, teamId), prize: 0, salary: 0, development: 0, staff: 0, lastPrize: 0, lastSalary: 0, ...emptySponsorFinance() };
}

// ---------- 스태프와 시설 ----------

/** 이 팀의 스태프·시설 레벨 [기술감독, 레이스 엔지니어, 시설] */
export function staffOf(save, teamId) {
  const s = save.teams[teamId].staff;
  return Array.isArray(s) ? s : [0, 0, 0];
}

/** 이 팀의 스태프·시설 효과 { delayFactor, pitSave, gainBonus } */
export function staffEffects(world, save, teamId) {
  const [td, re, fac] = staffOf(save, teamId);
  const s = world.staff;
  return {
    delayFactor: s.technicalDirector.levels[td].delayFactor,
    pitSave: s.raceEngineer.levels[re].pitSave,
    gainBonus: s.facility.levels[fac].gainBonus,
  };
}

/** 레이스에 넘길 피트 정비 시간 단축 { 팀 id: 초 } */
export function pitCrewOf(world, save) {
  const out = {};
  for (const t of world.teams) {
    const save1 = staffEffects(world, save, t.id).pitSave;
    if (save1 > 0) out[t.id] = save1;
  }
  return out;
}

/** 한 시즌 스태프 연봉 합 (기술감독 + 레이스 엔지니어) */
export function staffSeasonSalary(world, save, teamId) {
  const [td, re] = staffOf(save, teamId);
  return world.staff.technicalDirector.levels[td].salary + world.staff.raceEngineer.levels[re].salary;
}

/**
 * 스태프를 이 레벨로 바꾸면 얼마인지. 연봉은 남은 레이스만큼 미리 낸다 (올릴 때는 차액만, 내릴 때는 돌려받지 않음).
 * 시설은 다음 단계 건설비. 돌려주는 값: { kind, level, cost, ok, reason('same'|'max'|'money'|'order') }
 */
export function staffEstimate(world, save, teamId, kind, level) {
  const idx = STAFF_KINDS.indexOf(kind);
  const now = staffOf(save, teamId)[idx];
  const levels = world.staff[kind].levels;
  let cost = 0;
  let reason = null;
  if (level === now) reason = 'same';
  else if (level < 0 || level >= levels.length) reason = 'max';
  else if (kind === 'facility') {
    if (level !== now + 1) reason = 'order';
    else cost = levels[level].cost;
  } else if (level > now) {
    const left = Math.max(0, world.circuits.length - save.round) / world.circuits.length;
    cost = round1((levels[level].salary - levels[now].salary) * left);
  }
  if (!reason && cost > spendable(world, save, teamId)) reason = 'money';
  return { kind, level, now, cost, ok: !reason, reason };
}

/** 스태프 고용·교체 또는 시설 건설. 성공하면 estimate, 못 하면 null */
export function changeStaff(world, save, teamId, kind, level) {
  const est = staffEstimate(world, save, teamId, kind, level);
  if (!est.ok) return null;
  const team = save.teams[teamId];
  if (!Array.isArray(team.staff)) team.staff = [0, 0, 0];
  team.staff[STAFF_KINDS.indexOf(kind)] = level;
  team.budget = round1(team.budget - est.cost);
  if (teamId === save.playerTeamId && save.finance) save.finance.staff = round1((save.finance.staff || 0) + est.cost);
  return est;
}

// ---------- 개발 ----------

/**
 * 이 부문에 이 패키지로 투자하면 어떻게 되는지 (투자하기 전에 보여주는 예상).
 * 돌려주는 값: { area, pkg, cost, gain, delay, doneRound, remaining, repeat, ok, reason }
 *   gain: 예상 상승(완료될 때 ±resultSpread만큼 달라질 수 있다), remaining: 완료까지 남은 레이스
 *   ok가 false면 reason에 이유 ('busy' 이미 개발 중 / 'money' 돈 부족 / 'season' 시즌 안에 못 끝남 / 'max' 이미 최고)
 */
export function devEstimate(world, save, teamId, area, pkg) {
  const dv = world.economy.development;
  const team = save.teams[teamId];
  const car = save.cars[team.carId];
  const p = dv.packages[pkg];
  const idx = DEV_AREAS.indexOf(area);
  const count = team.dev ? team.dev[idx] || 0 : 0;
  const repeat = Math.pow(dv.repeatFactor, count);
  const headroom = Math.min(dv.headroomMax, Math.max(dv.headroomMin, (dv.maxStat - car[area]) / dv.headroomBase));
  const tier = worldTeam(world, teamId).tier;
  const late = save.round >= dv.lateSeasonRound && tier === 'backmarker' ? 1 + dv.backmarkerLateBonus : 1;
  const fx = staffEffects(world, save, teamId); // 시설은 효과, 기술감독은 걸리는 레이스 수
  const gain = Math.min(round1(p.gain * headroom * repeat * late * (1 + fx.gainBonus)), round1(dv.maxStat - car[area]));
  const delay = Math.max(1, Math.round(dv.areas[area].delay * fx.delayFactor));
  const doneRound = save.round + delay;
  let reason = null;
  if ((team.projects || []).some((x) => x.a === area)) reason = 'busy';
  else if (doneRound > world.circuits.length) reason = 'season';
  else if (gain <= 0) reason = 'max';
  else if (spendable(world, save, teamId) < p.cost) reason = 'money';
  return { area, pkg, cost: p.cost, gain, delay, doneRound, remaining: delay, repeat, count, ok: !reason, reason };
}

/** 개발 시작: 돈을 내고 진행 중 목록에 넣는다. 성공하면 estimate, 못 하면 null */
export function startDevelopment(world, save, teamId, area, pkg) {
  const est = devEstimate(world, save, teamId, area, pkg);
  if (!est.ok) return null;
  const team = save.teams[teamId];
  team.budget = round1(team.budget - est.cost);
  team.dev[DEV_AREAS.indexOf(area)] += 1;
  team.projects.push({ a: area, p: pkg, g: est.gain, c: est.cost, s: save.round, d: est.doneRound });
  if (teamId === save.playerTeamId && save.finance) save.finance.development = round1(save.finance.development + est.cost);
  return est;
}

/** 진행 중 개발 목록 (화면용): [{ area, pkg, gain, cost, remaining, doneRound }] */
export function activeProjects(save, teamId) {
  return (save.teams[teamId].projects || []).map((x) => ({
    area: x.a, pkg: x.p, gain: x.g, cost: x.c, doneRound: x.d, remaining: Math.max(0, x.d - save.round),
  }));
}

/**
 * 부문별 리그 순위: { [부문]: [{ teamId, value, rank }] } (값이 높은 순, 같으면 같은 순위)
 */
export function areaRankings(world, save) {
  const out = {};
  for (const area of DEV_AREAS) {
    const list = world.teams.map((t) => ({ teamId: t.id, value: save.cars[save.teams[t.id].carId][area] }));
    list.sort((a, b) => b.value - a.value);
    list.forEach((row, i) => {
      row.rank = i > 0 && list[i - 1].value === row.value ? list[i - 1].rank : i + 1;
    });
    out[area] = list;
  }
  return out;
}

/** 끝난 개발을 차에 반영한다. 돌려주는 값: 이 팀의 완료 목록 [{ area, gain }] */
function completeProjects(world, save, teamId) {
  const dv = world.economy.development;
  const team = save.teams[teamId];
  const car = save.cars[team.carId];
  const done = [];
  team.projects = team.projects.filter((x) => {
    if (x.d > save.round) return true;
    // 실제 상승은 예상에서 조금 흔들린다 (같은 세이브면 같은 값)
    const rng = createRng(`devdone:${seasonSeed(save)}:${teamId}:${x.a}:${x.s}`);
    const actual = Math.max(0.1, round1(x.g * (1 + rng.range(-dv.resultSpread, dv.resultSpread))));
    car[x.a] = Math.min(dv.maxStat, round1(car[x.a] + actual));
    done.push({ area: x.a, gain: actual });
    return false;
  });
  return done;
}

/** AI 팀의 개발 결정 (레이스가 끝날 때마다). 돌려주는 값: 시작한 개발 목록 */
export function aiDevelop(world, save, teamId) {
  const ai = world.economy.ai;
  const dv = world.economy.development;
  const team = save.teams[teamId];
  const tier = worldTeam(world, teamId).tier;
  const rng = createRng(`dev:${seasonSeed(save)}:${save.round}:${teamId}`);
  const skipRoll = rng.next();
  if (tier === 'strong' && save.round >= dv.lateSeasonRound && skipRoll < ai.strongLateSkip) return [];
  const started = [];
  // 시즌 내내 고르게: 이번에 쓸 돈 = (쓸 수 있는 돈 - 여유분) ÷ 남은 레이스 × paceRounds
  const remaining = Math.max(1, world.circuits.length - save.round);
  let allowance = ((spendable(world, save, teamId) - ai.reserve) / remaining) * ai.paceRounds;
  // 한 번에 하나씩, 돈이 남는 동안 가장 효과가 큰 부문부터
  for (let guard = 0; guard < DEV_AREAS.length; guard++) {
    const money = Math.min(allowance, spendable(world, save, teamId) - ai.reserve);
    let best = null;
    for (const area of DEV_AREAS) {
      for (const pkg of DEV_PACKAGES) {
        const est = devEstimate(world, save, teamId, area, pkg);
        if (!est.ok || est.cost > money) continue;
        const weight = area === 'reliability' ? ai.reliabilityWeight : 1;
        // 돈 대비 효과 + 큰 패키지를 조금 선호 + 약간의 무작위 (팀마다 다르게)
        const score = (est.gain * weight) / Math.sqrt(est.cost) * (0.9 + 0.2 * rng.next());
        if (!best || score > best.score) best = { area, pkg, score };
      }
    }
    if (!best) break;
    const est = startDevelopment(world, save, teamId, best.area, best.pkg);
    allowance -= est.cost;
    started.push(est);
  }
  return started;
}

/** 세이브 버전 5에서 더한 돈 기록 (스폰서 미션·특별 보너스) */
export function emptySponsorFinance() {
  return { mission: 0, missionWins: 0, bonus: 0, lastMission: 0, lastBonus: 0 };
}

/**
 * 레이스 하나가 끝났을 때 내 팀이 받을 미션 보상과 특별 보너스 (상태를 바꾸지 않는다. 결과 화면 미리보기용)
 * 돌려주는 값: { mission: { ...미션, done, reward(받은 돈) } 또는 null, bonuses: [모든 특별 보너스], myBonus: 내 팀 합 }
 */
export function sponsorPayout(world, save, result, mission) {
  const ids = save.teams[save.playerTeamId].driverIds;
  const bonuses = raceBonuses(world, result);
  const myBonus = round1(bonusByTeam(bonuses)[save.playerTeamId] || 0);
  let m = null;
  if (mission) {
    const done = missionDone(mission, result, ids);
    m = { ...mission, done, paid: done ? mission.reward : 0 };
  }
  return { mission: m, bonuses, myBonus };
}

/**
 * 레이스 하나가 끝나 save.round가 오른 뒤 부른다: 상금, 특별 보너스(모든 팀), 스폰서 미션(내 팀), 연봉, 끝난 개발 반영, AI 개발.
 * result: getRaceResult 결과, mission: 고른 스폰서 미션(없으면 null).
 * 돌려주는 값: { prize, salary, bonus, mission(sponsorPayout의 mission), completed: [{ area, gain }] } (내 팀 기준)
 */
export function settleRace(world, save, result, mission = null) {
  const prizes = {};
  for (const row of result.rows) prizes[row.teamId] = (prizes[row.teamId] || 0) + prizeFor(world, row.position, row.status);
  const pay = sponsorPayout(world, save, result, mission);
  const bonusOf = bonusByTeam(pay.bonuses);
  let mine = { prize: 0, salary: 0, bonus: 0, mission: null, completed: [] };
  for (const t of world.teams) {
    const team = save.teams[t.id];
    const prize = round1(prizes[t.id] || 0);
    const bonus = round1(bonusOf[t.id] || 0);
    const paid = t.id === save.playerTeamId && pay.mission ? pay.mission.paid : 0;
    const salary = round1(salaryPerRace(world, save, t.id));
    team.budget = round1(team.budget + prize + bonus + paid - salary);
    const completed = completeProjects(world, save, t.id);
    if (t.id === save.playerTeamId) mine = { prize, salary, bonus, mission: pay.mission, completed };
  }
  for (const t of world.teams) {
    if (t.id !== save.playerTeamId) aiDevelop(world, save, t.id);
  }
  if (save.finance) {
    const f = save.finance;
    f.prize = round1(f.prize + mine.prize);
    f.salary = round1(f.salary + mine.salary);
    f.lastPrize = mine.prize;
    f.lastSalary = mine.salary;
    const paid = mine.mission ? mine.mission.paid : 0;
    f.mission = round1((f.mission || 0) + paid);
    f.missionWins = (f.missionWins || 0) + (paid > 0 ? 1 : 0);
    f.bonus = round1((f.bonus || 0) + mine.bonus);
    f.lastMission = paid;
    f.lastBonus = mine.bonus;
  }
  if (save.devLog) for (const c of mine.completed) save.devLog.push({ r: save.round, a: c.area, g: c.gain });
  return mine;
}
