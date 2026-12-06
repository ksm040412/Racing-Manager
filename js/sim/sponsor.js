// 스폰서 미션과 특별 보너스 (상금 말고도 돈을 벌 수 있게).
// - 스폰서 미션: 레이스 주말마다 쉬움·보통·어려움 미션 3개 중 하나를 예선 전에 고른다. 성공하면 내 팀에 보상.
//   목표 순위는 팀 수준(예상 순위)에 맞춘다. 내 팀만 (AI 팀은 미션이 없다).
// - 특별 보너스: 폴포지션, 최고 랩, 가장 많이 올라온 드라이버, 팬 투표 "오늘의 드라이버". 모든 팀이 받는다.
// 화면(DOM)을 건드리지 않는다. 난수는 시드 기반(random.js)만 쓴다. 수치는 world.json economy.missions / economy.bonuses.

import { createRng } from './random.js';
import { expectedRanks } from './board.js';

export const MISSION_TIERS = ['easy', 'medium', 'hard'];
export const BONUS_KINDS = ['pole', 'fastestLap', 'mover', 'driverOfDay'];

function clampN(n, min, max) {
  return Math.max(min, Math.min(max, Math.round(n)));
}

/**
 * 이번 레이스 주말 스폰서 미션 3개 (쉬움·보통·어려움 순서). 같은 세이브·라운드면 늘 같다.
 * world: 세이브에 맞춘 세계(worldForSave), cars: save.cars, seed: 주말 시드
 * 미션: { kind, tier, n?(목표 순위·계단), rival?(라이벌 팀 id), reward }
 */
export function weekendMissions(world, cars, teamId, seed) {
  const cfg = world.economy.missions;
  const ranks = expectedRanks(world, cars);
  const rank = ranks.get(teamId) || 6;
  const byRank = new Map([...ranks].map(([id, r]) => [r, id]));
  const rival = byRank.get(rank === 1 ? 2 : rank - 1);
  const rng = createRng(`missions:${seed}:${teamId}`);
  const used = new Set();
  const n = world.teams.length * 2;
  return MISSION_TIERS.map((tier) => {
    const options = Object.keys(cfg.kinds).filter((k) => cfg.kinds[k][tier] !== undefined && !used.has(k));
    const kind = rng.pick(options);
    used.add(kind);
    const v = cfg.kinds[kind][tier];
    const m = { kind, tier, reward: cfg.tiers[tier].reward };
    if (kind === 'oneTop' || kind === 'qualiTop') m.n = clampN(rank * 2 + v, 1, n - 2);
    else if (kind === 'bothTop') m.n = clampN(rank * 2 + v, 2, n - 2);
    else if (kind === 'gain') m.n = v;
    else if (kind === 'beatRival') m.rival = rival;
    return m;
  });
}

/** 미션 성공 여부. result: getRaceResult 결과, playerIds: 내 드라이버 id */
export function missionDone(mission, result, playerIds) {
  if (!mission) return false;
  const mine = result.rows.filter((r) => playerIds.includes(r.driverId));
  const fin = mine.filter((r) => r.status === 'finished');
  switch (mission.kind) {
    case 'oneTop': return fin.some((r) => r.position <= mission.n);
    case 'bothTop': return mine.length > 0 && fin.length === mine.length && fin.every((r) => r.position <= mission.n);
    case 'qualiTop': return mine.some((r) => r.gridPosition <= mission.n);
    case 'gain': return fin.some((r) => r.gridPosition - r.position >= mission.n);
    case 'bothFinish': return mine.length > 0 && fin.length === mine.length;
    case 'beatRival': {
      // 라이벌 팀 두 차보다 앞에서 완주 (보통: 한 명 이상 / 어려움: 두 명 모두). 라이벌이 리타이어하면 그 차는 뒤로 친다
      const rivals = result.rows.filter((r) => r.teamId === mission.rival && r.status === 'finished');
      const ahead = fin.filter((r) => rivals.every((x) => r.position < x.position));
      return mission.tier === 'hard' ? mine.length > 0 && ahead.length === mine.length : ahead.length > 0;
    }
    default: return false;
  }
}

/**
 * 특별 보너스: [{ kind, driverId, teamId, amount }] (받을 사람이 없는 항목은 빠진다)
 * pole 폴포지션 / fastestLap 최고 랩 / mover 출발보다 가장 많이 올라온 완주 드라이버 / driverOfDay 팬 투표 (시드로 정함)
 */
export function raceBonuses(world, result) {
  const amounts = world.economy.bonuses;
  const out = [];
  const add = (kind, row) => { if (row) out.push({ kind, driverId: row.driverId, teamId: row.teamId, amount: amounts[kind] }); };
  const rowOf = (id) => result.rows.find((r) => r.driverId === id);
  add('pole', result.rows.find((r) => r.gridPosition === 1));
  if (result.fastestLap) add('fastestLap', rowOf(result.fastestLap.driverId));
  const fin = result.rows.filter((r) => r.status === 'finished');
  const gained = fin.filter((r) => r.gridPosition - r.position > 0)
    .sort((a, b) => (b.gridPosition - b.position) - (a.gridPosition - a.position) || a.position - b.position);
  add('mover', gained[0]);
  // 팬 투표: 올라온 계단과 결과가 좋을수록 표가 많고, 조금은 운
  const rng = createRng(`dotd:${result.seed}:${result.circuitId}`);
  const n = result.rows.length;
  let best = null;
  let bestScore = -Infinity;
  for (const r of fin) {
    const score = (r.gridPosition - r.position) * 1.2 + (n - r.position) * 0.35 + (r.position === 1 ? 2 : 0) + rng.range(0, 4);
    if (score > bestScore) { bestScore = score; best = r; }
  }
  add('driverOfDay', best);
  return out;
}

/** 팀별 특별 보너스 합 { 팀 id: 금액 } */
export function bonusByTeam(bonuses) {
  const out = {};
  for (const b of bonuses) out[b.teamId] = (out[b.teamId] || 0) + b.amount;
  return out;
}
