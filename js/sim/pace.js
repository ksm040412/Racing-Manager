// 기본 속도 계산: 예선과 결승이 같이 쓴다. 차·드라이버 실력, 주말 컨디션.
// 화면(DOM)을 건드리지 않는다. 난수는 시드 기반(random.js)만 쓴다.

import { createRng } from './random.js';

/** 차량 종합 점수: 서킷의 파워/공력 가중치를 반영한다. 나머지 비중은 섀시. */
export function carScore(car, circuit) {
  const chassisWeight = 1 - circuit.powerWeight - circuit.aeroWeight;
  return car.powerUnit * circuit.powerWeight + car.aero * circuit.aeroWeight + car.chassis * chassisWeight;
}

export function lookup(world) {
  return {
    drivers: new Map(world.drivers.map((d) => [d.id, d])),
    cars: new Map(world.cars.map((c) => [c.id, c])),
  };
}

export function findCircuit(world, circuitId) {
  const circuit = world.circuits.find((c) => c.id === circuitId);
  if (!circuit) throw new Error(`없는 서킷: ${circuitId}`);
  return circuit;
}

/**
 * 세이브의 차량 수치(개발로 바뀐 값)를 레이스·예선 상태에 넣을 모양으로 복사한다. 없으면 null (데이터 기본값을 쓴다)
 * cars: save.cars ({ [carId]: { powerUnit, aero, chassis, reliability } })
 */
export function copyCarStats(cars) {
  if (!cars) return null;
  const out = {};
  for (const id of Object.keys(cars)) {
    const c = cars[id];
    out[id] = { id, powerUnit: c.powerUnit, aero: c.aero, chassis: c.chassis, reliability: c.reliability };
  }
  return out;
}

/** 이 차의 수치: 상태에 넣어 둔 세이브 수치가 있으면 그것, 없으면 데이터 기본값 */
export function carStatsOf(world, stored, carId) {
  if (stored && stored[carId]) return stored[carId];
  return world.cars.find((c) => c.id === carId);
}

/** 차와 드라이버 실력에 따른 기본 속도 손해(초). 낮을수록 빠르다. */
export function basePenalty(world, circuit, car, driver) {
  const b = world.balance;
  return (100 - carScore(car, circuit)) * b.carSecondsPerPoint + (100 - driver.speed) * b.driverSecondsPerPoint;
}

export function lapNoiseSd(world, driver) {
  return world.balance.lapNoiseBase + (100 - driver.consistency) * world.balance.lapNoisePerPoint;
}

/**
 * 주말 컨디션(초): 팀 세팅이 이 서킷에 잘 맞았는지 + 드라이버 그날 컨디션.
 * 같은 시드·서킷이면 예선과 결승에서 같은 값이다. 음수일수록 빠르다.
 */
export function weekendForm(world, circuitId, seed) {
  const rng = createRng(`form:${seed}:${circuitId}`);
  const b = world.balance;
  const form = {};
  for (const team of world.teams) {
    const setup = rng.normal(b.setupSd);
    for (const driverId of team.driverIds) form[driverId] = setup + rng.normal(b.formSd);
  }
  return form;
}

/** 출전 드라이버 목록: 팀마다 드라이버 2명 */
export function entries(world) {
  return world.teams.flatMap((team) => team.driverIds.map((driverId) => ({ driverId, teamId: team.id, carId: team.carId })));
}
