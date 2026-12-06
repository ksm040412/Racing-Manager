// 차량 세팅 맞추기 미니게임 (레이스 주말 예선 전).
// 다운포스와 기어비를 1~9로 정하고 연습 주행을 하면, 드라이버가 어느 쪽이 안 맞는지 말해 준다 (몇 번만).
// 이번 주말의 정답 세팅은 서킷 성격(엔진 비중)과 주말 시드로 정한다. 정답에 가까울수록 이번 주말 내 차 랩타임이 조금 빨라진다.
// 화면(DOM)을 건드리지 않는다. 난수는 시드 기반만 쓴다. 수치는 world.json balance.setup.

import { createRng } from './random.js';
import { findCircuit } from './pace.js';

export const SETUP_KEYS = ['downforce', 'gear'];

function clamp(x, min, max) {
  return Math.max(min, Math.min(max, x));
}

/**
 * 이번 주말 정답 세팅 { downforce, gear }.
 * 다운포스: 엔진 비중이 클수록(긴 직선) 낮게, 작을수록(꼬불꼬불) 높게 ± 조금. 기어비: 주말마다 다름
 */
export function setupTarget(world, circuitId, seed) {
  const s = world.balance.setup;
  const circuit = findCircuit(world, circuitId);
  const rng = createRng(`setup:${seed}:${circuitId}`);
  const pw = circuit.powerWeight;
  const base = s.max - ((pw - 0.15) / (0.7 - 0.15)) * (s.max - s.min);
  const downforce = clamp(Math.round(base + rng.int(-1, 1)), s.min, s.max);
  const gear = rng.int(s.min + 1, s.max - 1);
  return { downforce, gear };
}

/** 처음 세팅 (가운데) */
export function defaultSetup(world) {
  const s = world.balance.setup;
  const mid = Math.round((s.min + s.max) / 2);
  return { downforce: mid, gear: mid };
}

/**
 * 연습 주행 뒤 드라이버 피드백: [{ key, off }] off = 세팅 − 정답 (화면에서는 방향과 크기만 말로 보여준다)
 * 크기: 0 딱 맞음 / 1~2 조금 / 3 이상 많이
 */
export function setupFeedback(world, target, setting) {
  return SETUP_KEYS.map((key) => ({ key, off: setting[key] - target[key] }));
}

/** 피드백 크기 등급: 'ok' | 'small' | 'big' (방향은 off의 부호) */
export function feedbackSize(world, off) {
  const a = Math.abs(off);
  if (a === 0) return 'ok';
  return a <= world.balance.setup.smallUpTo ? 'small' : 'big';
}

/** 세팅이 정답에서 떨어진 정도(두 값 차이의 합) → 랩마다 더하는 초 (음수면 빨라짐) */
export function setupDelta(world, target, setting) {
  const s = world.balance.setup;
  const off = SETUP_KEYS.reduce((sum, k) => sum + Math.abs(setting[k] - target[k]), 0);
  return s.lapDelta[Math.min(off, s.lapDelta.length - 1)];
}

/** 연습 주행 한 번. 상태를 바꾸지 않고 새 기록을 돌려준다: { setting, feedback } (남은 횟수가 없으면 null) */
export function practiceRun(world, target, setting, runsDone) {
  if (runsDone >= world.balance.setup.practiceRuns) return null;
  const s = world.balance.setup;
  const fixed = {};
  for (const k of SETUP_KEYS) fixed[k] = clamp(Math.round(setting[k]), s.min, s.max);
  return { setting: fixed, feedback: setupFeedback(world, target, fixed) };
}
