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
  const lapGame = q.lapGames ? q.lapGames[q.sessionIndex] : null;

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
      // 예선 마지막 랩 미니게임 결과(내 드라이버만, 있으면)
      const game = lapGame && q.playerDriverIds.includes(driverId) ? lapGame.delta : 0;
      const time = base + noise - evolution + loss + (newTyre ? 0 : cfg.usedTyrePenalty) + game;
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

  q.sessions.push({ name: session.name, advance: session.advance, rows, ...(lapGame ? { lapGame: lapGame.delta } : {}) });
  q.entrants = rows.filter((r) => !r.out).map((r) => r.driverId);
  q.sessionIndex += 1;
  if (q.sessionIndex >= cfg.sessions.length) q.finished = true;
  return q;
}

/**
 * 예선 마지막 랩 미니게임: 이 서킷 맵에서 가장 크게 꺾이는 코너(맵 점 번호) corners개, 달리는 순서대로.
 * 출발선 바로 뒤 점은 빼고, 서로 붙은 점은 하나만 고른다. 난수를 쓰지 않는다 (서킷마다 늘 같다)
 */
export function lapGameCorners(world, circuitId) {
  const g = world.balance.qualifying.lapGame;
  const pts = findCircuit(world, circuitId).map || [];
  const n = pts.length;
  if (n < 6) return [];
  const turn = (i) => {
    const a = pts[(i - 1 + n) % n];
    const b = pts[i];
    const c = pts[(i + 1) % n];
    const a1 = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const a2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
    let d = Math.abs(a2 - a1);
    if (d > Math.PI) d = 2 * Math.PI - d;
    return d;
  };
  const ranked = [];
  for (let i = 2; i < n; i++) ranked.push({ i, t: turn(i) });
  ranked.sort((x, y) => y.t - x.t || x.i - y.i);
  const gap = Math.max(2, Math.floor(n / (g.corners * 2)));
  const picked = [];
  for (const r of ranked) {
    if (picked.length >= g.corners) break;
    if (picked.every((p) => Math.min(Math.abs(p - r.i), n - Math.abs(p - r.i)) >= gap)) picked.push(r.i);
  }
  return picked.sort((x, y) => x - y);
}

/** 예선 마지막 랩 미니게임: 누른 때 − 브레이킹 때(초, 안 눌렀으면 null) → 등급 */
export function lapGameGrade(world, err) {
  const g = world.balance.qualifying.lapGame;
  if (err === null || err === undefined) return 'miss';
  if (Math.abs(err) <= g.perfect) return 'perfect';
  if (Math.abs(err) <= g.good) return 'good';
  return err < 0 ? 'early' : 'late';
}

/** 예선 마지막 랩 미니게임 결과를 지금 단계에 넣는다 (내 드라이버 기록에 더함). 돌려주는 값: 더하는 초 */
export function setLapGame(world, q, grades) {
  const g = world.balance.qualifying.lapGame;
  const delta = round3(grades.reduce((sum, x) => sum + (g.grades[x] ?? g.grades.miss), 0));
  if (!q.lapGames) q.lapGames = {};
  q.lapGames[q.sessionIndex] = { delta, grades: grades.map((x) => x[0]).join('') };
  return delta;
}

// ---- 드라이버 모드 Q3 직접 달리기 (5단계-31). 규칙 숫자는 world.json balance.qualifying.drive ----

/**
 * 직접 달리기 등급: kind 'brake'(브레이크 표시 지점) | 'throttle'(코너 가운데), err = 누른 때 − 맞는 때(초, 안 눌렀으면 null).
 * 돌려주는 값: 'perfect' | 'good' | 'early' | 'late' | 'miss'
 */
export function driveGrade(world, kind, err) {
  const g = world.balance.qualifying.drive[kind];
  if (err === null || err === undefined) return 'miss';
  if (Math.abs(err) <= g.perfect) return 'perfect';
  if (Math.abs(err) <= g.good) return 'good';
  return err < 0 ? 'early' : 'late';
}

/**
 * 라인 등급 (5단계-32, 방향 조작): 코너(브레이크 표시 ~ 가운데 지나서)에서 레이싱 라인과 떨어진 평균 거리(도로 반폭 = 1),
 * wentOff = 그 코너에서 코스를 벗어났는지. 돌려주는 값: 'perfect' | 'good' | 'poor' | 'miss'
 */
export function lineGrade(world, meanErr, wentOff) {
  const g = world.balance.qualifying.drive.line;
  if (wentOff || meanErr === null || meanErr === undefined) return 'miss';
  if (meanErr <= g.perfect) return 'perfect';
  if (meanErr <= g.good) return 'good';
  return 'poor';
}

/**
 * 코너 등급들 [{ brake, throttle, line }]과 코너 밖 코스 이탈 횟수(offs)를 기록에 더할 초로 (corners곳 기준으로 맞춘 합, −maxGain ~ +maxLoss). 음수면 빨라진다.
 * line이 없는 코너(예전 결과)는 라인 점수를 더하지 않는다
 */
export function driveDelta(world, corners, offs = 0) {
  const d = world.balance.qualifying.drive;
  // 서킷마다 조작하는 코너 수가 달라도 효과 크기가 비슷하게 (corners곳 기준으로 맞춘다)
  const scale = corners.length ? d.corners / corners.length : 0;
  const sum = scale * corners.reduce((acc, c) => acc + (d.grades.brake[c.brake] ?? d.grades.brake.miss) + (d.grades.throttle[c.throttle] ?? d.grades.throttle.miss) +
    (c.line ? d.grades.line[c.line] ?? d.grades.line.miss : 0), 0) + Math.max(0, offs) * d.offPenalty;
  return round3(Math.max(-d.maxGain, Math.min(d.maxLoss, sum)));
}

/** 직접 달린 결과를 지금 단계에 넣는다 (내 드라이버 기록에 더함, playerDriverIds에 내 드라이버가 있어야 한다). 돌려주는 값: 더하는 초 */
export function setDriveLap(world, q, corners, offs = 0) {
  const delta = driveDelta(world, corners, offs);
  if (!q.lapGames) q.lapGames = {};
  q.lapGames[q.sessionIndex] = { delta, grades: corners.map((c) => c.brake[0] + c.throttle[0] + (c.line ? c.line[0] : '')).join(' '), offs, drive: true };
  return delta;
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
