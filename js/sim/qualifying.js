// 탈락식 예선 (Q1 → Q2 → Q3). 화면(DOM)을 건드리지 않는다. 난수는 시드 기반만 쓴다.
//
// 사용 순서
//   const q = createQualifying(world, { circuitId, seed, playerDriverIds });
//   runQualifyingSession(world, q, { [내 드라이버 id]: { runs: 2, push: 'normal' } });  // Q1
//   ... Q2, Q3도 같은 방법 (q.finished가 true가 될 때까지)
//   const grid = qualifyingGrid(q);
//
// 지시: runs = 달리는 횟수(1~maxRuns, 많을수록 좋은 기록 기회가 늘지만 새 타이어를 쓴다)
//       push = safe(안전하게) / normal(보통) / attack(한계까지, 빠르지만 실수가 잦다)
// 실수하면 기록이 지워지거나(트랙 이탈) 그 랩이 느려진다.
// 예선 상태(q)는 평범한 데이터라서 그대로 저장할 수 있다.

import { createRng } from './random.js';
import { lookup, findCircuit, basePenalty, lapNoiseSd, weekendForm, entries, copyCarStats, carStatsOf } from './pace.js';

export const PUSH_MODES = ['safe', 'normal', 'attack'];

/** 예선 상태를 만든다 */
export function createQualifying(world, { circuitId, seed, playerDriverIds = [], cars = null }) {
  findCircuit(world, circuitId);
  const all = entries(world);
  const cfg = world.balance.qualifying;
  return {
    circuitId,
    seed,
    playerDriverIds: [...playerDriverIds],
    cars: copyCarStats(cars), // 세이브의 차량 수치 (개발 반영). 없으면 데이터 기본값
    sessionIndex: 0, // 다음에 달릴 단계 (0 = Q1)
    finished: false,
    entrants: all.map((e) => e.driverId), // 지금 단계에 나가는 드라이버
    newSets: Object.fromEntries(all.map((e) => [e.driverId, cfg.newSoftSets])), // 남은 새 소프트 세트
    sessions: [], // 끝난 단계 결과
  };
}

/** 지금 단계 정보: { index, name, advance, entrants } (예선이 끝났으면 null) */
export function currentSession(world, q) {
  if (q.finished) return null;
  const s = world.balance.qualifying.sessions[q.sessionIndex];
  return { index: q.sessionIndex, name: s.name, advance: s.advance, entrants: [...q.entrants] };
}

/**
 * AI(그리고 플레이어 추천) 지시: Q1·Q2는 보통으로 2번(새 타이어가 모자라면 1번), 마지막 단계는 한계까지 2번.
 */
export function suggestQualiOrder(world, q, driverId) {
  const cfg = world.balance.qualifying;
  if (q.sessionIndex === cfg.sessions.length - 1) return { runs: 2, push: 'attack' };
  return { runs: q.newSets[driverId] >= 3 ? 2 : 1, push: 'normal' };
}

/** 실수로 기록이 지워질 확률 (일관성이 낮을수록 커진다) */
export function mistakeChance(world, push, driver) {
  const mode = world.balance.qualifying.pushModes[push];
  return mode.mistake * (0.5 + (100 - driver.consistency) / 30);
}

/**
 * 지금 단계를 계산한다. orders: { [driverId]: { runs, push } } (없으면 추천 지시)
 * 결과는 q.sessions에 쌓이고, 다음 단계로 넘어가거나 예선이 끝난다.
 */
export function runQualifyingSession(world, q, orders = {}) {
  if (q.finished) return q;
  const cfg = world.balance.qualifying;
  const session = cfg.sessions[q.sessionIndex];
  const circuit = findCircuit(world, q.circuitId);
  const { drivers } = lookup(world);
  const form = weekendForm(world, q.circuitId, q.seed);
  const soft = world.tyres.compounds.soft;
  const rng = createRng(`quali:${q.seed}:${q.circuitId}:${q.sessionIndex}`);
  const teamOf = new Map(entries(world).map((e) => [e.driverId, e]));

  const rows = q.entrants.map((driverId) => {
    const entry = teamOf.get(driverId);
    const driver = drivers.get(driverId);
    const order = normalizeOrder(world, orders[driverId] || suggestQualiOrder(world, q, driverId));
    const push = cfg.pushModes[order.push];
    const base =
      circuit.baseLapTime + basePenalty(world, circuit, carStatsOf(world, q.cars, entry.carId), driver) + (form[driverId] ?? 0) + soft.pace + push.pace;
    const sd = lapNoiseSd(world, driver) * 1.2;
    const chance = mistakeChance(world, order.push, driver);
    const runs = [];
    // 지시와 상관없이 늘 같은 개수의 난수를 뽑는다 (내 지시가 다른 차 결과를 바꾸지 않게)
    for (let k = 0; k < cfg.maxRuns; k++) {
      const noise = rng.normal(sd);
      const mistake = rng.next() < chance;
      const deleted = mistake && rng.next() < cfg.mistakeDeleteShare;
      const loss = mistake && !deleted ? rng.range(cfg.mistakeLossMin, cfg.mistakeLossMax) : 0;
      if (k >= order.runs) continue;
      const newTyre = q.newSets[driverId] > 0;
      if (newTyre) q.newSets[driverId] -= 1;
      // 적게 달리면 노면이 가장 좋은 끝 무렵에 달린다
      const evolution = cfg.trackEvolutionPerRun * (cfg.maxRuns - order.runs + k);
      const time = base + noise - evolution + loss + (newTyre ? 0 : cfg.usedTyrePenalty);
      runs.push({ time: deleted ? null : round3(time), deleted, mistake, newTyre });
    }
    const times = runs.filter((r) => r.time !== null).map((r) => r.time);
    return {
      driverId,
      teamId: entry.teamId,
      push: order.push,
      runs,
      best: times.length ? Math.min(...times) : null,
    };
  });

  // 기록 순 (기록이 없으면 맨 뒤)
  rows.sort((a, b) => {
    if (a.best === null && b.best === null) return 0;
    if (a.best === null) return 1;
    if (b.best === null) return -1;
    return a.best - b.best;
  });
  rows.forEach((row, i) => {
    row.position = i + 1;
    row.out = session.advance > 0 && i >= session.advance;
  });

  q.sessions.push({ name: session.name, advance: session.advance, rows });
  q.entrants = rows.filter((r) => !r.out).map((r) => r.driverId);
  q.sessionIndex += 1;
  if (q.sessionIndex >= cfg.sessions.length) q.finished = true;
  return q;
}

/** 남은 단계를 모두 계산한다 (지시는 단계마다 같은 orders, 없으면 추천) */
export function runQualifyingToEnd(world, q, orders = {}) {
  while (!q.finished) runQualifyingSession(world, q, orders);
  return q;
}

/**
 * 출발 순서: 마지막 단계 순위 → 그 앞 단계에서 떨어진 차 → … → Q1에서 떨어진 차.
 * 돌려주는 값: [{ driverId, teamId, time, session }] (time은 떨어진 단계의 최고 기록, 없으면 null)
 */
export function qualifyingGrid(q) {
  const grid = [];
  for (let i = q.sessions.length - 1; i >= 0; i--) {
    const s = q.sessions[i];
    const rows = i === q.sessions.length - 1 && q.finished ? s.rows : s.rows.filter((r) => r.out);
    for (const r of rows) grid.push({ driverId: r.driverId, teamId: r.teamId, time: r.best, session: s.name });
  }
  return grid;
}

/** 예선을 처음부터 끝까지 AI 지시로 (테스트, AI 전용) */
export function runQualifying(world, circuitId, seed) {
  const q = createQualifying(world, { circuitId, seed });
  runQualifyingToEnd(world, q);
  return qualifyingGrid(q);
}

function normalizeOrder(world, order) {
  const max = world.balance.qualifying.maxRuns;
  const runs = Math.max(1, Math.min(max, Math.round(Number(order.runs) || 1)));
  const push = PUSH_MODES.includes(order.push) ? order.push : 'normal';
  return { runs, push };
}

function round3(x) {
  return Math.round(x * 1000) / 1000;
}
