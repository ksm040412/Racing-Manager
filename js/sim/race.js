// 레이스 시뮬레이션: 예선과 본선을 한 랩씩 계산한다.
// 화면(DOM)을 건드리지 않는다. 난수는 시드 기반(random.js)만 쓴다.
//
// 사용 순서
//   const grid = runQualifying(world, circuitId, seed);
//   const race = createRace(world, { circuitId, seed, grid, strategies });
//   while (!race.finished) stepLap(world, race);   // 중간에 callPit / setPaceMode 가능
//   const result = getRaceResult(race);
//
// 레이스 상태(race)는 평범한 데이터라서 그대로 저장했다가 이어서 계산할 수 있다.

import { createRng } from './random.js';
import {
  DRY_COMPOUNDS,
  wearPenalty,
  tyreManagementFactor,
  rankStrategies,
  pickAiStrategy,
  usesTwoDryCompounds,
} from './strategy.js';

/** 차량 종합 점수: 서킷의 파워/공력 가중치를 반영한다. 나머지 비중은 섀시. */
export function carScore(car, circuit) {
  const chassisWeight = 1 - circuit.powerWeight - circuit.aeroWeight;
  return car.powerUnit * circuit.powerWeight + car.aero * circuit.aeroWeight + car.chassis * chassisWeight;
}

function lookup(world) {
  return {
    drivers: new Map(world.drivers.map((d) => [d.id, d])),
    cars: new Map(world.cars.map((c) => [c.id, c])),
  };
}

function findCircuit(world, circuitId) {
  const circuit = world.circuits.find((c) => c.id === circuitId);
  if (!circuit) throw new Error(`없는 서킷: ${circuitId}`);
  return circuit;
}

/** 차와 드라이버 실력에 따른 기본 속도 손해(초). 낮을수록 빠르다. */
function basePenalty(world, circuit, car, driver) {
  const b = world.balance;
  return (100 - carScore(car, circuit)) * b.carSecondsPerPoint + (100 - driver.speed) * b.driverSecondsPerPoint;
}

function lapNoiseSd(world, driver) {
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
function entries(world) {
  return world.teams.flatMap((team) => team.driverIds.map((driverId) => ({ driverId, teamId: team.id, carId: team.carId })));
}

/**
 * 예선: 새 소프트 타이어, 연료 적은 상태로 1랩씩 계산해서 출발 순서를 정한다.
 * 돌려주는 값: [{ driverId, teamId, time }] 빠른 순서
 */
export function runQualifying(world, circuitId, seed) {
  const circuit = findCircuit(world, circuitId);
  const { drivers, cars } = lookup(world);
  const rng = createRng(`quali:${seed}:${circuitId}`);
  const form = weekendForm(world, circuitId, seed);
  const soft = world.tyres.compounds.soft;
  const laps = entries(world).map((e) => {
    const driver = drivers.get(e.driverId);
    const car = cars.get(e.carId);
    const time =
      circuit.baseLapTime +
      basePenalty(world, circuit, car, driver) +
      form[e.driverId] +
      soft.pace +
      rng.normal(lapNoiseSd(world, driver) * 1.2);
    return { driverId: e.driverId, teamId: e.teamId, time: round3(time) };
  });
  laps.sort((a, b) => a.time - b.time);
  return laps;
}

/**
 * 레이스 상태를 만든다.
 * options.grid: runQualifying 결과 (없으면 예선을 바로 돌린다)
 * options.strategies: { [driverId]: { startTyre, stops: [{lap, tyre}] } } 플레이어 전략. 없는 드라이버는 AI가 정한다
 * options.playerDriverIds: 플레이어가 조종하는 드라이버 (AI 비상 피트를 하지 않는다)
 */
export function createRace(world, options) {
  const { circuitId, seed } = options;
  const circuit = findCircuit(world, circuitId);
  const { drivers } = lookup(world);
  const grid = options.grid ?? runQualifying(world, circuitId, seed);
  const rng = createRng(`race:${seed}:${circuitId}`);
  const playerIds = new Set(options.playerDriverIds ?? []);
  const ranked = rankStrategies(world, circuit, 1);
  const form = weekendForm(world, circuitId, seed);
  const b = world.balance;

  const cars = grid.map((g, index) => {
    const driver = drivers.get(g.driverId);
    const team = world.teams.find((t) => t.id === g.teamId);
    const given = options.strategies?.[g.driverId];
    const plan = given ? cloneStrategy(given) : pickAiStrategy(ranked, circuit, rng);
    return {
      driverId: g.driverId,
      teamId: g.teamId,
      carId: team.carId,
      isPlayer: playerIds.has(g.driverId),
      gridPosition: index + 1,
      position: index + 1,
      // 출발 대열 간격만큼 뒤에서 시작
      totalTime: index * b.gridGapSeconds,
      lastLap: null,
      bestLap: null,
      tyre: plan.startTyre,
      tyreLaps: 0,
      wear: 0,
      compoundsUsed: [plan.startTyre],
      plan: plan.stops.map((s) => ({ ...s })),
      pendingPit: null,
      paceMode: 'normal',
      form: form[g.driverId] ?? 0,
      pitStops: [],
      pittedThisLap: false,
      status: 'running',
    };
  });

  return {
    circuitId,
    seed,
    totalLaps: circuit.laps,
    lap: 0,
    finished: false,
    rngState: rng.state,
    cars,
    fastestLap: null,
    events: [],
  };
}

/** 지금 순위대로 정렬된 차 목록 (레이스 상태를 바꾸지 않는다) */
export function getStandings(race) {
  return [...race.cars].sort((a, b) => a.position - b.position);
}

/** 플레이어 지시: 이번에 계산할 랩이 끝날 때 피트인. 다음 계획 피트 하나를 대신한다. */
export function callPit(race, driverId, tyre) {
  const car = race.cars.find((c) => c.driverId === driverId);
  if (!car || race.finished) return false;
  if (race.lap + 1 >= race.totalLaps) return false; // 마지막 랩에는 피트인할 수 없다
  car.pendingPit = { tyre };
  return true;
}

/** 지시 취소 */
export function cancelPit(race, driverId) {
  const car = race.cars.find((c) => c.driverId === driverId);
  if (car) car.pendingPit = null;
}

/** 플레이어 지시: 페이스 모드 attack(공격) / normal(보통) / save(절약) */
export function setPaceMode(race, driverId, mode) {
  const car = race.cars.find((c) => c.driverId === driverId);
  if (car && ['attack', 'normal', 'save'].includes(mode)) car.paceMode = mode;
}

/** 남은 피트 계획을 바꾼다. stops: [{lap, tyre}] */
export function setPlan(race, driverId, stops) {
  const car = race.cars.find((c) => c.driverId === driverId);
  if (car) car.plan = stops.filter((s) => s.lap > race.lap).map((s) => ({ ...s })).sort((a, b) => a.lap - b.lap);
}

/** 한 랩을 계산한다. 레이스가 끝나면 race.finished가 true가 된다. */
export function stepLap(world, race) {
  if (race.finished) return race;
  const circuit = findCircuit(world, race.circuitId);
  const { drivers, cars: carData } = lookup(world);
  const rng = createRng(race.seed, race.rngState);
  const b = world.balance;
  const compounds = world.tyres.compounds;
  const lapNo = race.lap + 1;
  const lapsLeftBefore = race.totalLaps - race.lap;

  const order = getStandings(race);
  const prevTimes = new Map(order.map((c) => [c.driverId, c.totalTime]));

  // 1) 각 차의 이번 랩 기록 계산
  for (const car of order) {
    const driver = drivers.get(car.driverId);
    const compound = compounds[car.tyre];
    const mode = b.paceModes[car.paceMode];
    let time =
      circuit.baseLapTime +
      basePenalty(world, circuit, carData.get(car.carId), driver) +
      car.form +
      compound.pace +
      wearPenalty(world, car.wear) +
      b.fuelStartPenalty * (lapsLeftBefore / race.totalLaps) +
      mode.pace +
      rng.normal(lapNoiseSd(world, driver));
    if (lapNo === 1) time += Math.abs(rng.normal(b.startNoiseSd));

    // 타이어 마모
    car.wear += compound.wearPerLap * mode.wear * tyreManagementFactor(world, driver.tyreManagement);
    car.tyreLaps += 1;

    // 피트스톱 (이번 랩 끝에 들어온다)
    car.pittedThisLap = false;
    const pitTyre = decidePit(world, race, car, lapNo);
    if (pitTyre) {
      const service = rng.range(b.pitServiceMin, b.pitServiceMax);
      const duration = circuit.pitLossTime + service;
      time += duration;
      car.pitStops.push({ lap: lapNo, from: car.tyre, to: pitTyre, duration: round3(duration), service: round3(service) });
      race.events.push({ lap: lapNo, type: 'pit', driverId: car.driverId, from: car.tyre, to: pitTyre, service: round3(service) });
      car.tyre = pitTyre;
      car.tyreLaps = 0;
      car.wear = 0;
      if (!car.compoundsUsed.includes(pitTyre)) car.compoundsUsed.push(pitTyre);
      car.pittedThisLap = true;
    }

    car.lastLap = time;
    car.totalTime += time;
  }

  // 2) 추월 판정: 앞 순서부터, 따라잡은 차가 앞차를 넘을 수 있는지
  resolveOvertakes(world, race, circuit, order, prevTimes, drivers, rng);

  // 3) 순위, 최고 랩 갱신
  const sorted = [...race.cars].sort((a, b) => a.totalTime - b.totalTime);
  sorted.forEach((car, i) => {
    car.position = i + 1;
    // 피트인한 랩은 최고 랩에서 뺀다
    if (!car.pittedThisLap && (car.bestLap === null || car.lastLap < car.bestLap.time)) {
      car.bestLap = { time: round3(car.lastLap), lap: lapNo };
      if (!race.fastestLap || car.lastLap < race.fastestLap.time) {
        race.fastestLap = { driverId: car.driverId, time: round3(car.lastLap), lap: lapNo };
        if (lapNo > 1) race.events.push({ lap: lapNo, type: 'fastestLap', driverId: car.driverId, time: round3(car.lastLap) });
      }
    }
  });

  race.lap = lapNo;
  race.rngState = rng.state;
  if (race.lap >= race.totalLaps) finishRace(world, race);
  return race;
}

/** 레이스를 끝까지 계산한다 */
export function runToEnd(world, race) {
  while (!race.finished) stepLap(world, race);
  return race;
}

/** 이번 랩 끝에 피트인할지, 한다면 어떤 타이어로 바꿀지 */
function decidePit(world, race, car, lapNo) {
  if (lapNo >= race.totalLaps) return null;

  if (car.pendingPit) {
    const tyre = car.pendingPit.tyre;
    car.pendingPit = null;
    // 플레이어가 직접 부른 피트는 다음 계획 피트 하나를 대신한다
    if (car.plan.length) car.plan.shift();
    return tyre;
  }

  const next = car.plan[0];
  if (next && next.lap <= lapNo) {
    car.plan.shift();
    return next.tyre;
  }

  // AI 비상 피트: 타이어가 절벽을 한참 넘었는데 곧 들어올 계획이 없으면
  if (!car.isPlayer) {
    const lapsLeft = race.totalLaps - lapNo;
    const plannedSoon = next && next.lap - lapNo <= 2;
    if (car.wear >= 88 && !plannedSoon && lapsLeft > 3) {
      const tyre = aiEmergencyTyre(world, car, lapsLeft);
      // 남은 계획에 이 타이어로 바꾸는 계획이 있으면 대신 쓴 것으로 친다
      if (next) car.plan.shift();
      return tyre;
    }
  }
  return null;
}

function aiEmergencyTyre(world, car, lapsLeft) {
  const compounds = world.tyres.compounds;
  const usedDry = car.compoundsUsed.filter((c) => DRY_COMPOUNDS.includes(c));
  // 규정을 아직 못 채웠으면 안 쓴 컴파운드 중에서
  const options = usedDry.length >= 2 ? DRY_COMPOUNDS : DRY_COMPOUNDS.filter((c) => !usedDry.includes(c));
  // 남은 랩을 절벽 전에 버틸 수 있는 가장 빠른 타이어
  const fits = options.filter((c) => compounds[c].wearPerLap * lapsLeft <= world.tyres.model.cliffStart);
  if (fits.length) return [...fits].sort((a, b) => compounds[a].pace - compounds[b].pace)[0];
  // 어느 것도 못 버티면 가장 오래가는 타이어
  return [...options].sort((a, b) => compounds[a].wearPerLap - compounds[b].wearPerLap)[0];
}

function resolveOvertakes(world, race, circuit, order, prevTimes, drivers, rng) {
  const o = world.balance.overtake;
  const ahead = []; // 이미 자리가 정해진 차들 (이전 순위가 앞이었던 차)
  for (const car of order) {
    // 앞에 있던 차 중 이번 랩에 이 차보다 기록이 늦어진 차 = 이 차가 넘으려는 차
    const targets = ahead.filter((a) => a.totalTime > car.totalTime).sort((x, y) => y.totalTime - x.totalTime);
    for (const target of targets) {
      // 피트인한 차를 지나가는 건 추월 다툼이 아니다
      if (target.pittedThisLap || car.pittedThisLap) continue;
      const gapBefore = prevTimes.get(car.driverId) - prevTimes.get(target.driverId);
      const fasterBy = target.lastLap - car.lastLap;
      // 간격이 넓었는데 따라잡았다면 속도 차이가 커서 쉽게 지나간다
      if (gapBefore > o.attackWindow) {
        logOvertake(race, car, target);
        continue;
      }
      const attacker = drivers.get(car.driverId);
      const defender = drivers.get(target.driverId);
      let p = o.base + fasterBy * o.perSecondFaster + (attacker.overtaking - defender.defending) * o.perSkillPoint;
      p *= 1 - circuit.overtakingDifficulty * o.difficultyFactor;
      p = Math.min(o.max, Math.max(o.min, p));
      if (rng.chance(p)) {
        // 추월 성공: 넘긴 차는 조금 손해를 본다
        target.totalTime = Math.max(target.totalTime, car.totalTime + o.passLoss);
        logOvertake(race, car, target);
      } else {
        // 추월 실패: 앞차 뒤에 막힌다
        car.totalTime = target.totalTime + o.blockedGap;
        break;
      }
    }
    ahead.push(car);
  }
}

function logOvertake(race, car, target) {
  race.events.push({ lap: race.lap + 1, type: 'overtake', driverId: car.driverId, otherId: target.driverId });
}

function finishRace(world, race) {
  race.finished = true;
  for (const car of race.cars) {
    car.status = 'finished';
    if (!usesTwoDryCompounds({ startTyre: car.compoundsUsed[0], stops: car.compoundsUsed.slice(1).map((t) => ({ tyre: t })) })) {
      car.status = 'dsq';
      race.events.push({ lap: race.lap, type: 'dsq', driverId: car.driverId, reason: 'tyreRule' });
    }
  }
  const finished = race.cars.filter((c) => c.status === 'finished').sort((a, b) => a.totalTime - b.totalTime);
  const dsq = race.cars.filter((c) => c.status === 'dsq').sort((a, b) => a.totalTime - b.totalTime);
  [...finished, ...dsq].forEach((car, i) => {
    car.position = i + 1;
  });
}

/**
 * 레이스 결과.
 * rows: [{ position, driverId, teamId, gridPosition, status, totalTime, gap, pitStops, bestLap, compoundsUsed }]
 */
export function getRaceResult(race) {
  const rows = getStandings(race);
  const winnerTime = rows[0]?.totalTime ?? 0;
  return {
    circuitId: race.circuitId,
    seed: race.seed,
    laps: race.totalLaps,
    fastestLap: race.fastestLap,
    rows: rows.map((car) => ({
      position: car.position,
      driverId: car.driverId,
      teamId: car.teamId,
      gridPosition: car.gridPosition,
      status: car.status,
      totalTime: round3(car.totalTime),
      gap: round3(car.totalTime - winnerTime),
      pitStops: car.pitStops.map((p) => ({ ...p })),
      bestLap: car.bestLap,
      compoundsUsed: [...car.compoundsUsed],
    })),
  };
}

/** 예선부터 결승 끝까지 한 번에 (AI 전용, 테스트용) */
export function simulateRace(world, circuitId, seed, options = {}) {
  const grid = runQualifying(world, circuitId, seed);
  const race = createRace(world, { circuitId, seed, grid, ...options });
  runToEnd(world, race);
  return { grid, race, result: getRaceResult(race) };
}

function cloneStrategy(s) {
  return { startTyre: s.startTyre, stops: s.stops.map((x) => ({ lap: x.lap, tyre: x.tyre })) };
}

function round3(x) {
  return Math.round(x * 1000) / 1000;
}
