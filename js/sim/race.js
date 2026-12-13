// 레이스 시뮬레이션: 본선을 한 랩씩 계산한다. (예선은 qualifying.js)
// 화면(DOM)을 건드리지 않는다. 난수는 시드 기반(random.js)만 쓴다.
//
// 사용 순서
//   const grid = runQualifying(world, circuitId, seed);   // 예선은 qualifying.js (탈락식)
//   const race = createRace(world, { circuitId, seed, grid, strategies });
//   while (!race.finished) stepLap(world, race);   // 중간에 callPit / setPaceMode 가능
//   const result = getRaceResult(race);
//
// 레이스 상태(race)는 평범한 데이터라서 그대로 저장했다가 이어서 계산할 수 있다.
// 3단계-1: 날씨(비·노면 젖음), 고장·사고 리타이어, 세이프티카, AI의 날씨·세이프티카 대응.
// 4단계 추가: 스타트, 더티에어·슬립스트림, DRS, 거리 두기, 브레이킹 실수·늦은 브레이킹 (balance.racecraft).

import { perked, perkedMap } from './perks.js';
import { createRng } from './random.js';
import { carScore, lookup, findCircuit, basePenalty, lapNoiseSd, weekendForm, copyCarStats, carStatsOf } from './pace.js';
import { runQualifying } from './qualifying.js';
import {
  weatherPlan,
  nextWetness,
  tyrePace,
  tyreWearRate,
  conditionTyre,
  tyreKind,
  isDryTyre,
  radarForecast,
} from './weather.js';

// 예전부터 race.js에서 불러 쓰던 함수들 (다른 파일이 그대로 쓸 수 있게)
export { carScore, weekendForm, runQualifying };
import {
  DRY_COMPOUNDS,
  wearPenalty,
  wearLevel,
  tyreManagementFactor,
  rankStrategies,
  pickAiStrategy,
  strategyCost,
  checkStrategy,
  bestStopLaps,
  usesTwoDryCompounds,
  planDryFinish,
  planFromTyre,
  pitNowGain,
} from './strategy.js';

/**
 * 레이스 상태를 만든다.
 * options.grid: runQualifying 결과 (없으면 예선을 바로 돌린다)
 * options.strategies: { [driverId]: { startTyre, stops: [{lap, tyre}] } } 플레이어 전략. 없는 드라이버는 AI가 정한다
 * options.playerDriverIds: 플레이어가 조종하는 드라이버 (AI처럼 알아서 피트하지 않는다)
 * options.cars: 세이브의 차량 수치(save.cars, 개발 반영). 없으면 데이터 기본값
 * options.pitCrew: { 팀 id: 초 } 레이스 엔지니어 덕분에 줄어드는 피트 정비 시간 (4단계-2)
 * options.playerAuto: true면 플레이어 차도 날씨·세이프티카·타이어 마모에 AI처럼 대응한다 (테스트 모드, 건너뛰기)
 * options.controlledDriverId: (드라이버 모드, 5단계) 플레이어가 조작하는 드라이버 1명. 팀 전략(피트 시점·타이어)은 AI가 정하고,
 *   플레이어는 그 드라이버에게만 지시한다: 타이어 희망(setTyreWish), 페이스 모드(setPaceMode), 피트 요청(requestPit).
 *   팀메이트와 나머지 드라이버는 모두 AI. playerDriverIds에 같은 드라이버가 있어도 조작 드라이버로 본다. 없으면 예전과 똑같다
 * options.teamTrust: 조작 드라이버의 팀 신뢰도 0~100 (피트 요청 수락 확률). 없으면 50
 * options.leadDriver: 조작 드라이버가 1번 드라이버 대우 계약이면 true (팀 오더 양보 요청 없음)
 */
export function createRace(world, options) {
  const { circuitId, seed } = options;
  const circuit = findCircuit(world, circuitId);
  const { drivers } = lookup(world);
  const grid = options.grid ?? runQualifying(world, circuitId, seed);
  const rng = createRng(`race:${seed}:${circuitId}`);
  // AI 성향(날씨 판단 기준)은 따로 뽑아서 다른 난수 순서에 영향을 주지 않게
  const aiRng = createRng(`ai:${seed}:${circuitId}`);
  const controlledId = options.controlledDriverId ?? null;
  const playerIds = new Set((options.playerDriverIds ?? []).filter((id) => id !== controlledId));
  const playerAuto = !!options.playerAuto;
  const ranked = rankStrategies(world, circuit, 1);
  const form = weekendForm(world, circuitId, seed);
  const b = world.balance;
  const wx = weatherPlan(world, circuitId, seed);
  const startKind = wx.startWetness > 0 ? conditionTyre(world, wx.startWetness) : 'dry';

  const cars = grid.map((g, index) => {
    const team = world.teams.find((t) => t.id === g.teamId);
    const given = options.strategies?.[g.driverId];
    const plan = given ? cloneStrategy(given) : pickAiStrategy(ranked, circuit, rng);
    const isPlayer = playerIds.has(g.driverId);
    const weatherCall = aiRng.range(b.weather.aiCallMin, b.weather.aiCallMax);
    // 젖은 출발: AI(와 자동 대응 중인 플레이어)는 젖은 노면용 타이어로 출발하고, 마른 뒤 계획은 나중에 다시 세운다
    if (startKind !== 'dry' && (!isPlayer || playerAuto)) {
      plan.startTyre = startKind;
      plan.stops = [];
    }
    return {
      driverId: g.driverId,
      teamId: g.teamId,
      carId: team.carId,
      isPlayer,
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
      followMode: 'attack', // 'attack' 붙어서 공격 / 'back' 거리 두기
      lapFx: null, // 지난 랩에 받은 영향 { dirty, slip, drs } (화면 표시용)
      form: form[g.driverId] ?? 0,
      pitStops: [],
      pittedThisLap: false,
      pitTime: 0,
      weatherCall,
      lapsDone: 0,
      retiredLap: null,
      retireReason: null,
      damage: null, // 손상 (5단계-38): { wing: 랩마다 손해 초, box: 바꾸러 들어갈지, ask: 무전으로 물어볼지 } | { puncture: 기어 들어오는 손해 초 }
      status: 'running',
    };
  });
  // 조작 드라이버 표시 (지정했을 때만 붙여서, 지정이 없으면 레이스 상태가 예전과 똑같다)
  const controlled = controlledId ? cars.find((c) => c.driverId === controlledId) : null;
  if (controlled) {
    controlled.isControlled = true;
    controlled.tyreWish = null; // 다음 타이어 희망 (팀이 다음 피트에서 들어준다)
  }

  return {
    circuitId,
    seed,
    totalLaps: circuit.laps,
    lap: 0,
    finished: false,
    rngState: rng.state,
    playerAuto,
    carStats: copyCarStats(options.cars),
    pitCrew: options.pitCrew ? { ...options.pitCrew } : {},
    cars,
    fastestLap: null,
    events: [],
    weather: {
      chance: wx.chance,
      sky: wx.sky,
      rainByLap: wx.rainByLap,
      rain: wx.startWetness > 0 ? wx.rainByLap[0] : 0,
      wetness: wx.startWetness,
      wetStart: wx.startWetness > 0,
      wetRace: wx.startWetness > 0,
      rainLaps: 0,
    },
    safetyCar: { lapsLeft: 0, count: 0, laps: [] },
    vsc: { lapsLeft: 0, count: 0, laps: [] }, // 가상 세이프티카 (5단계-22)
    redFlags: 0, // 적색기 횟수. 중단 중이면 redFlag: { lap, reason, tyres: { driverId: 희망 타이어 } }
    yellowLap: 0, // 이 랩은 사고 지점 황색기 (추월이 어렵고 조금 느리다)
    drs: false, // 지금 DRS를 쓸 수 있는지 (바뀔 때 사건 기록)
    ...(controlled
      ? { controlledDriverId: controlledId, teamTrust: clampTrust(options.teamTrust ?? 50), pitRequests: [], leadDriver: !!options.leadDriver }
      : {}),
  };
}

function clampTrust(n) {
  return Math.max(0, Math.min(100, Number(n) || 0));
}

/** 조작 드라이버의 차 (드라이버 모드가 아니면 null) */
export function controlledCar(race) {
  if (!race.controlledDriverId) return null;
  return findCar(race, race.controlledDriverId) || null;
}

/**
 * 드라이버 모드 지시: 타이어 희망. 마른 타이어만 (젖은 노면 타이어는 팀이 정한다).
 * 출발 전(0랩)에 말하면 출발 타이어가 바뀌고(남은 계획이 같은 타이어뿐이면 규정을 위해 첫 피트 타이어를 원래 출발 타이어로),
 * 레이스 중에 말하면 다음 피트에서 팀이 그 타이어를 끼워 준다(노면에 맞을 때). 돌려주는 값: 받아들였으면 true
 */
export function setTyreWish(world, race, driverId, tyre) {
  const car = controlledCar(race);
  if (!car || car.driverId !== driverId || race.finished || car.status !== 'running') return false;
  if (tyre !== null && !DRY_COMPOUNDS.includes(tyre)) return false;
  if (race.lap === 0 && tyre && isDryTyre(world, car.tyre) && car.tyre !== tyre) {
    const old = car.tyre;
    car.tyre = tyre;
    car.compoundsUsed = [tyre];
    // 출발 타이어가 바뀌면 피트 계획(시점·타이어)도 새 타이어에 맞게 다시 세운다 (예: 소프트 → 하드면 첫 피트가 늦어진다)
    const circuit = findCircuit(world, race.circuitId);
    // 더 단단한 타이어면 원래 첫 피트보다 늦게, 더 무른 타이어면 더 일찍 들어간다 (그런 계획이 없으면 제한 없이)
    const tm = tyreManagementFactor(world, driverTm(world, car));
    const oldFirst = car.plan.length ? car.plan[0].lap : null;
    const harder = DRY_COMPOUNDS.indexOf(tyre) > DRY_COMPOUNDS.indexOf(old);
    const range = oldFirst == null ? null : harder ? { min: oldFirst + 1 } : { max: oldFirst - 1 };
    const fresh = (range && planFromTyre(world, circuit, 0, tyre, [], tm, range)) || planFromTyre(world, circuit, 0, tyre, [], tm);
    if (fresh) car.plan = fresh.map((s) => ({ ...s }));
    else if (car.plan.length && car.plan.every((s) => s.tyre === tyre)) car.plan[0] = { ...car.plan[0], tyre: old };
    car.tyreWish = null;
    return true;
  }
  car.tyreWish = tyre;
  // 이미 받아 준 피트 요청이면 끼울 타이어도 바꾼다
  if (car.pendingPit && car.pendingPit.request) car.pendingPit.tyre = tyre;
  return true;
}

/**
 * 드라이버 모드: 지금 피트 요청을 하면 팀이 어떻게 볼지 (5단계-11). 상태를 바꾸지 않는다.
 * 팀은 확률만 보지 않고 계산한다. 지금 들어가는 게 이득이면(agree) 신뢰도와 상관없이 받아 준다:
 *   - 마른 노면: 지금 들어가서 새 타이어로 남은 랩을 달리는 것이 그대로 달리는 것보다 driverMode.trust.agreeGain초 넘게 빠름('gain')
 *     (세이프티카 중이면 피트 손실이 줄어서 이득이 커진다)
 *   - 노면에 안 맞는 타이어라 바꾸는 게 이득('wrongTyre')
 * 그 밖에는 신뢰도 확률. 세이프티카 중이면 못 받을 확률이 driverMode.trust.scShare만큼 줄어든다.
 * 돌려주는 값: { chance 받아줄 확률 %, agree, why: 'gain' | 'wrongTyre' | 'sc' | 'trust', gain 예상 이득 초(계산했을 때, 아니면 null), tyre 끼울 타이어 }
 * (요청할 수 없으면 null)
 */
export function pitRequestOdds(world, race, driverId) {
  const car = controlledCar(race);
  if (!car || car.driverId !== driverId || race.finished || car.status !== 'running') return null;
  const lapNo = race.lap + 1;
  if (lapNo >= race.totalLaps) return null;
  const underSC = !!neutralState(race);
  const rules = (world.driverMode && world.driverMode.trust) || {};
  const advice = adviceFor(world, race, [driverId]).drivers[0];
  if (advice && advice.wrong && advice.pit) return { chance: 100, agree: true, why: 'wrongTyre', gain: advice.gain, tyre: advice.suggest };
  const est = advice && advice.wrong ? null : pitGainNow(world, race, car, lapNo);
  // 비 대기 (5단계-27): 곧 비가 오면 팀은 마른 타이어 피트에 반대한다 (받아줄 확률도 줄어든다)
  const rainIn = advice && !advice.wrong ? rainHoldIn(world, race, car, lapNo) : null;
  if (rainIn !== null) {
    const base = underSC ? Math.round(race.teamTrust + (100 - race.teamTrust) * (rules.scShare || 0)) : race.teamTrust;
    return { chance: Math.round(base * world.balance.weather.rainHold.requestFactor), agree: false, why: 'rainSoon', rainIn, gain: est ? Math.round(est.gain) : null, tyre: est ? est.tyre : null };
  }
  if (est && est.gain >= (rules.agreeGain || 0)) return { chance: 100, agree: true, why: 'gain', gain: Math.round(est.gain), tyre: est.tyre };
  const trust = race.teamTrust;
  const chance = underSC ? Math.round(trust + (100 - trust) * (rules.scShare || 0)) : trust;
  return { chance, agree: false, why: underSC ? 'sc' : 'trust', gain: est ? Math.round(est.gain) : null, tyre: est ? est.tyre : null };
}

/**
 * 마른 노면에서 지금 피트 요청이 받아들여지면 아끼는 예상 시간. 끼울 타이어는 decidePit과 같게 고른다
 * (희망 타이어 → 다음 계획 타이어 → 남은 랩을 버틸 타이어). 돌려주는 값: { gain 초, tyre } 또는 null (젖은 노면 등)
 */
function pitGainNow(world, race, car, lapNo) {
  const want = conditionTyre(world, race.weather.wetness);
  if (want !== 'dry' || tyreKind(world, car.tyre) !== 'dry') return null;
  const circuit = findCircuit(world, race.circuitId);
  const used = race.weather.wetRace ? null : car.compoundsUsed.filter((c) => DRY_COMPOUNDS.includes(c));
  const tm = tyreManagementFactor(world, driverTm(world, car));
  const asked = car.tyreWish;
  const wish = legalWish(race, car, asked) || (asked && planFromTyre(world, circuit, lapNo, asked, used, tm) ? asked : null);
  const tyre = wish || (car.plan[0] && car.plan[0].tyre) || bestDryTyre(world, race, car, lapNo);
  if (tyreKind(world, tyre) !== 'dry') return null;
  const gain = pitNowGain(world, circuit, lapNo, car.tyre, car.wear, tyre, used, tm, pitCostNow(world, race, car));
  return gain === null ? null : { gain, tyre };
}

/**
 * 드라이버 모드: 피트 요청할 때 고를 수 있는 타이어와 팀 계산 (5단계-22). 상태를 바꾸지 않는다.
 * 마른 노면일 때만 (젖은 노면이면 팀이 노면에 맞는 타이어를 끼운다 → null).
 * 돌려주는 값: { team 팀이 끼울 타이어, wish 지금 희망, choices: [{ tyre, gain 지금 들어가서 이 타이어로 끝까지 가면 그대로보다 몇 초 이득(계산 못 하면 null) }] }
 */
export function pitTyreChoices(world, race, driverId) {
  const car = controlledCar(race);
  if (!car || car.driverId !== driverId || race.finished || car.status !== 'running') return null;
  if (conditionTyre(world, race.weather.wetness) !== 'dry' || tyreKind(world, car.tyre) !== 'dry') return null;
  const lapNo = race.lap + 1;
  const circuit = findCircuit(world, race.circuitId);
  const used = race.weather.wetRace ? null : car.compoundsUsed.filter((c) => DRY_COMPOUNDS.includes(c));
  const tm = tyreManagementFactor(world, driverTm(world, car));
  const next = car.plan[0] && tyreKind(world, car.plan[0].tyre) === 'dry' ? car.plan[0].tyre : null;
  const team = next || bestDryTyre(world, race, car, lapNo);
  const cost = pitCostNow(world, race, car);
  const choices = DRY_COMPOUNDS.filter((t) => world.tyres.compounds[t]).map((t) => {
    const g = pitNowGain(world, circuit, lapNo, car.tyre, car.wear, t, used, tm, cost);
    return { tyre: t, gain: g === null ? null : Math.round(g) };
  });
  return { team, wish: car.tyreWish || null, choices };
}

/**
 * 드라이버 모드 지시: 피트 요청 (한 랩에 한 번). 팀이 이득이라고 보면 꼭 받아 주고, 아니면 팀 신뢰도에 비례한 확률 (pitRequestOdds).
 * 받아들이면 이번에 계산할 랩 끝에 들어오고, 타이어는 희망(없으면 다음 계획 타이어)을 노면에 맞춰 팀이 고른다.
 * 돌려주는 값: { accepted, agree, chance, reason } reason: 'ok' | 'declined' | 'lastLap' | 'already' | 'notRunning' | 'noCar'
 */
export function requestPit(world, race, driverId) {
  const car = controlledCar(race);
  if (!car || car.driverId !== driverId) return { accepted: false, reason: 'noCar' };
  if (race.finished || car.status !== 'running') return { accepted: false, reason: 'notRunning' };
  if (race.lap + 1 >= race.totalLaps) return { accepted: false, reason: 'lastLap' };
  const lapNo = race.lap + 1;
  if (car.pendingPit || race.pitRequests.some((r) => r.lap === lapNo)) return { accepted: false, reason: 'already' };
  const odds = pitRequestOdds(world, race, driverId);
  // 레이스 난수와 따로 뽑아서 다른 차 계산에 영향을 주지 않게
  const rng = createRng(`pitreq:${race.seed}:${race.circuitId}:${lapNo}`);
  const roll = rng.chance(odds.chance / 100);
  const accepted = odds.agree || roll;
  race.pitRequests.push({ lap: lapNo, accepted, agree: odds.agree });
  if (accepted) { car.pendingPit = { tyre: car.tyreWish, request: true, agree: odds.agree }; car.stayOut = false; }
  return { accepted, agree: odds.agree, chance: odds.chance, reason: accepted ? 'ok' : 'declined' };
}

/**
 * 드라이버 모드: 피트 미루기 요청의 팀 생각 (5단계-28). 상태를 바꾸지 않는다.
 * 돌려주는 값: null(요청할 수 없음) 또는 { can, why, chance, agree, lap 계획 피트 랩, to 미룬 랩, wear 미룬 랩의 예상 마모 }
 *   why: 'ok' 요청 가능 / 'noPlan' window랩 안에 계획 피트 없음 / 'wrongTyre' 노면에 안 맞는 타이어 / 'worn' 너무 닳음 / 'pending' 이미 받아 준 피트 요청 있음
 */
export function noPitOdds(world, race, driverId) {
  const car = controlledCar(race);
  if (!car || car.driverId !== driverId || race.finished || car.status !== 'running') return null;
  const cfg = world.driverMode.noPit;
  const lapNo = race.lap + 1;
  if (lapNo >= race.totalLaps) return null;
  const next = car.plan[0];
  if (car.pendingPit) return { can: false, why: 'pending' };
  if (!next || next.lap - lapNo > cfg.window) return { can: false, why: 'noPlan', lap: next ? next.lap : null };
  if (tyreKind(world, car.tyre) !== conditionTyre(world, race.weather.wetness) || tyreKind(world, next.tyre) !== tyreKind(world, car.tyre)) return { can: false, why: 'wrongTyre', lap: next.lap };
  const after = car.plan[1] ? car.plan[1].lap - 3 : Infinity; // 그다음 계획 피트와 너무 붙지 않게
  // 지금까지 랩당 마모로 미룬 랩의 마모를 어림한다. 마모가 maxWear를 넘지 않는 랩까지만 미룬다
  const perLap = car.tyreLaps > 0 ? Math.max(0.5, car.wear / car.tyreLaps) : 2;
  const byWear = race.lap + Math.floor((cfg.maxWear - car.wear) / perLap);
  const to = Math.min(race.totalLaps - 2, next.lap + cfg.delay, after, byWear);
  if (to <= next.lap) return { can: false, why: byWear <= next.lap ? 'worn' : 'noPlan', lap: next.lap };
  const wear = Math.round(car.wear + perLap * (to - race.lap));
  const agree = wear < cfg.agreeWear;
  return { can: true, why: 'ok', agree, chance: agree ? 100 : race.teamTrust, lap: next.lap, to, wear };
}

/**
 * 드라이버 모드 지시: 피트 미루기 요청 (한 랩에 한 번, 5단계-28). "아직 들어가기 싫어요"를 팀에 알린다.
 * 받아들이면 다음 계획 피트를 noPit.delay랩 미룬다. 세이프티카 중이면 "밖에 남기"(setStayOut)를 쓴다.
 * 돌려주는 값: { accepted, agree, chance, reason, to } reason: 'ok' | 'declined' | 'already' | 'noPlan' | 'wrongTyre' | 'worn' | 'pending' | 'noCar'
 */
export function requestNoPit(world, race, driverId) {
  const odds = noPitOdds(world, race, driverId);
  if (!odds) return { accepted: false, reason: 'noCar' };
  if (!odds.can) return { accepted: false, reason: odds.why };
  const lapNo = race.lap + 1;
  race.noPitRequests = race.noPitRequests || [];
  if (race.noPitRequests.some((r) => r.lap === lapNo)) return { accepted: false, reason: 'already' };
  const rng = createRng(`nopit:${race.seed}:${race.circuitId}:${lapNo}`);
  const accepted = odds.agree || rng.chance(odds.chance / 100);
  race.noPitRequests.push({ lap: lapNo, accepted, agree: odds.agree });
  const car = controlledCar(race);
  if (accepted) {
    car.plan[0].lap = odds.to;
    race.events.push({ lap: lapNo, type: 'noPit', driverId, from: odds.lap, to: odds.to });
  }
  return { accepted, agree: odds.agree, chance: odds.chance, reason: accepted ? 'ok' : 'declined', to: odds.to };
}

/**
 * 드라이버 모드 지시: 세이프티카 때 "밖에 남기" (피트 안 함). 세이프티카가 끝날 때까지 팀이 일부러 불러들이지 않는다.
 * 노면에 안 맞는 타이어이거나 거의 다 닳았으면(85% 이상) 팀이 그래도 부른다. 이미 받아 준 피트 요청은 취소한다.
 * on: true면 밖에 남기, false면 팀에 맡기기. 돌려주는 값: { ok, reason } reason: 'ok' | 'noSC' | 'noCar'
 */
export function setStayOut(world, race, driverId, on = true) {
  const car = controlledCar(race);
  if (!car || car.driverId !== driverId || car.status !== 'running') return { ok: false, reason: 'noCar' };
  if (!neutralState(race) && on) return { ok: false, reason: 'noSC' };
  car.stayOut = !!on;
  if (on && car.pendingPit && car.pendingPit.request) car.pendingPit = null;
  return { ok: true, reason: 'ok' };
}

/** 드라이버 모드: 이번 세이프티카 때 팀이 (요청이 없어도) 불러들일 것 같은지. 상태를 바꾸지 않는다 */
export function teamScPitLikely(world, race, driverId) {
  const car = controlledCar(race);
  if (!car || car.driverId !== driverId || !neutralState(race)) return false;
  const lapNo = race.lap + 1;
  const lapsLeft = race.totalLaps - lapNo;
  if (lapsLeft <= 3) return false;
  const next = car.plan[0];
  if (next) return next.lap - lapNo <= scPitWindow(world, race);
  return car.wear >= 45 && lapsLeft >= 6;
}

/** 세이프티카(또는 가상 세이프티카) 때 AI가 계획 피트를 앞당기는 랩 수 */
function scPitWindow(world, race) {
  const inc = world.balance.incidents;
  return neutralState(race) === 'vsc' ? inc.aiVscPitWindow : inc.aiScPitWindow;
}

export function getStandings(race) {
  return [...race.cars].sort((a, b) => a.position - b.position);
}

function findCar(race, driverId) {
  return race.cars.find((c) => c.driverId === driverId);
}

/** 플레이어 지시: 이번에 계산할 랩이 끝날 때 피트인. 다음 계획 피트 하나를 대신한다. */
export function callPit(race, driverId, tyre) {
  const car = findCar(race, driverId);
  if (!car || race.finished || car.status !== 'running') return false;
  if (race.lap + 1 >= race.totalLaps) return false; // 마지막 랩에는 피트인할 수 없다
  car.pendingPit = { tyre };
  return true;
}

/** 지시 취소 (판단 칸에서 계획을 바꿨으면 원래 계획으로 되돌린다) */
export function cancelPit(race, driverId) {
  const car = findCar(race, driverId);
  if (!car) return;
  if (car.pendingPit && car.pendingPit.prevPlan) car.plan = car.pendingPit.prevPlan;
  car.pendingPit = null;
}

/**
 * 판단 칸의 "피트인": raceDecision 추천(d)대로 피트인을 부른다.
 * 곧 들어올 계획 피트를 당기는 경우가 아니면, 남은 피트 계획도 새 타이어에 맞게 다시 세운다
 * (젖은 노면이면 계획 없음, 마른 노면이면 끝까지 가는 계획). 취소하면 원래 계획으로 돌아간다.
 */
export function callDecisionPit(world, race, d) {
  const car = findCar(race, d.driverId);
  if (!car) return false;
  cancelPit(race, d.driverId);
  if (!callPit(race, d.driverId, d.suggest)) return false;
  if (d.why === 'scPlanned') return true;
  const prevPlan = car.plan.map((s) => ({ ...s }));
  const lapNo = race.lap + 1;
  let plan = [];
  if (tyreKind(world, d.suggest) === 'dry' && race.weather.wetRace) {
    const circuit = findCircuit(world, race.circuitId);
    const fresh = planDryFinish(world, circuit, lapNo, tyreManagementFactor(world, driverTm(world, car)));
    if (fresh.startTyre === d.suggest) plan = fresh.stops;
  }
  car.plan = plan;
  car.pendingPit = { tyre: d.suggest, keepPlan: true, prevPlan };
  return true;
}

/** 플레이어 지시: 페이스 모드 attack(공격) / normal(보통) / save(절약) */
export function setPaceMode(race, driverId, mode) {
  const car = findCar(race, driverId);
  if (car && ['attack', 'normal', 'save'].includes(mode)) car.paceMode = mode;
}

/** 남은 피트 계획을 바꾼다. stops: [{lap, tyre}] */
/**
 * 스타트 신호 미니게임: 신호 5개가 모두 켜진 뒤 꺼질 때까지 기다리는 시간(초).
 * 레이스 시드와 시도 횟수로 정한다 (미리 알 수 없게 lightsHoldMin~Max 사이)
 */
export function startLightsHold(world, race, tries = 0) {
  const rc = world.balance.racecraft;
  const rng = createRng(`lights:${race.seed}:${race.circuitId}:${tries}`);
  return round3(rng.range(rc.lightsHoldMin, rc.lightsHoldMax));
}

/**
 * 스타트 신호 미니게임 결과를 넣는다 (출발 전에만). reaction: 신호가 꺼진 뒤 누르기까지 초, jump: 꺼지기 전에 누름(부정 출발).
 * 내 드라이버 두 명 모두 첫 랩에 delta초가 더해진다 (음수면 이득). 돌려주는 값: { reaction, jump, delta } (출발 뒤면 null)
 */
export function setStartReaction(world, race, reaction, jump) {
  if (race.lap > 0) return null;
  const rc = world.balance.racecraft;
  // 사람이 반응할 수 없을 만큼 빠르면 미리 짐작해서 누른 것으로 본다 (부정 출발)
  if (!jump && reaction < rc.reactionMin) jump = true;
  const delta = jump
    ? rc.jumpStartPenalty
    : Math.min(rc.reactionMaxLoss, Math.max(-rc.reactionMaxGain, (reaction - rc.reactionRef) * rc.reactionPerSecond));
  race.startReaction = { reaction: jump ? null : round3(reaction), jump: !!jump, delta: round3(delta) };
  return race.startReaction;
}

/**
 * 다음 랩(race.lap + 1) 끝에 피트인할 내 차 [{ driverId, tyre }] (플레이어 지시나 계획대로. AI 대신 하는 자동 판단 중이면 빈 목록).
 * 피트스톱 미니게임을 랩 계산 전에 하려고 쓴다. 상태를 바꾸지 않는다
 */
export function playerPitsNext(race, driverIds) {
  const lapNo = race.lap + 1;
  if (race.finished || race.playerAuto || lapNo >= race.totalLaps) return [];
  const out = [];
  for (const id of driverIds) {
    const car = findCar(race, id);
    if (!car || car.status !== 'running') continue;
    if (car.pendingPit) out.push({ driverId: id, tyre: car.pendingPit.tyre });
    else if (car.plan.length > 0 && car.plan[0].lap <= lapNo) out.push({ driverId: id, tyre: car.plan[0].tyre });
  }
  return out;
}

/** 피트스톱 미니게임: 타이어마다 초록 칸 가운데 위치(막대 비율 0~1). 레이스 시드·랩·드라이버로 정한다 */
export function pitGameZones(world, race, driverId) {
  const g = world.balance.pitGame;
  const rng = createRng(`pitgame:${race.seed}:${race.lap + 1}:${driverId}`);
  const half = g.zoneWidth / 2;
  return Array.from({ length: g.wheels }, () => round3(rng.range(0.1 + half, 0.9 - half)));
}

/** 피트스톱 미니게임: 누른 곳이 초록 칸 가운데에서 떨어진 거리(막대 비율, 안 눌렀으면 null) → 등급 */
export function pitGameGrade(world, distance) {
  const g = world.balance.pitGame;
  if (distance === null || distance === undefined) return 'miss';
  const r = Math.abs(distance) / g.zoneWidth;
  if (r <= g.perfectWithin) return 'perfect';
  if (r <= 0.5) return 'good';
  if (r <= 1) return 'ok';
  return 'miss';
}

/** 피트스톱 미니게임 결과를 넣는다: 이 차의 다음 피트 정비 시간에 등급별 초를 더한다. 돌려주는 값: 더하는 초 */
export function setPitGame(world, race, driverId, grades) {
  const car = findCar(race, driverId);
  if (!car) return 0;
  const g = world.balance.pitGame;
  const delta = round3(grades.reduce((sum, x) => sum + (g.grades[x] ?? g.grades.miss), 0));
  car.pitGame = { delta, grades: grades.map((x) => x[0]).join('') };
  return delta;
}

/** 앞차 따라가기: 'attack' 붙어서 공격 / 'back' 거리 두기 (더티에어를 피하고 추월은 안 함) */
export function setFollowMode(race, driverId, mode) {
  const car = findCar(race, driverId);
  if (car && (mode === 'attack' || mode === 'back')) car.followMode = mode;
}

/**
 * 차마다 코스 위에서 바로 앞에 있는, 랩 수가 다른 차(백마커 또는 나를 랩 다운시킨 차)까지의 간격(초). 없으면 Infinity.
 * 누적 시간 차이를 평균 랩 타임(선두 누적 시간 / 끝낸 랩)으로 나눈 나머지로 코스 위 자리를 어림한다.
 * order: 순위 순서 차 목록, lapsDone: 끝낸 랩 수
 */
export function lappedGaps(order, lapsDone) {
  const out = new Map();
  const lead = order[0];
  if (!lead || lapsDone < 1) { order.forEach((c) => out.set(c.driverId, Infinity)); return out; }
  const L = lead.totalTime / lapsDone;
  for (const b of order) {
    let best = Infinity;
    for (const a of order) {
      if (a === b || Math.abs(a.totalTime - b.totalTime) <= L * 0.5) continue;
      const g = (((b.totalTime - a.totalTime) % L) + L) % L; // b가 a(코스 위 앞)까지 가는 시간
      if (g < best) best = g;
    }
    out.set(b.driverId, best);
  }
  return out;
}

/**
 * 이번 랩에 DRS를 쓸 수 있는지와 이유.
 * 돌려주는 값: { on, reason: 'early'(아직 drsFromLap 전) | 'sc'(세이프티카 중·직후) | 'wet'(젖은 노면) | null }
 */
export function drsState(world, race, lapNo, wetness) {
  const rc = world.balance.racecraft;
  if (lapNo < rc.drsFromLap) return { on: false, reason: 'early' };
  if (race.safetyCar.lapsLeft > 0 || race.safetyCar.laps.includes(lapNo - 1)) return { on: false, reason: 'sc' };
  if (race.vsc && (race.vsc.lapsLeft > 0 || race.vsc.laps.includes(lapNo - 1))) return { on: false, reason: 'vsc' };
  if (race.redFlag || (race.restartLap && lapNo < race.restartLap + 2)) return { on: false, reason: 'restart' };
  if (race.yellowLap === lapNo) return { on: false, reason: 'yellow' }; // 황색기 구간은 DRS도 못 쓴다
  if (wetness > rc.drsWetLimit) return { on: false, reason: 'wet' };
  return { on: true, reason: null };
}

/** 이 서킷에서 앞차 가까이 붙었을 때 랩당 더티에어 손해·슬립스트림 이득(초) */
export function followEffects(world, circuit) {
  const rc = world.balance.racecraft;
  return {
    dirty: rc.dirtyAirLoss * (circuit.overtakingDifficulty / 50),
    slip: rc.slipGain * (circuit.powerWeight / 0.4),
    drs: rc.drsGain * (circuit.powerWeight / 0.4) * drsZoneFactor(world, circuit),
  };
}

/** DRS 구간 수에 따른 배율 (2구간이면 1, 구간이 많을수록 DRS 효과가 크다) */
export function drsZoneFactor(world, circuit) {
  const rc = world.balance.racecraft;
  if (!Number.isInteger(circuit.drsZones) || rc.drsZoneBase === undefined) return 1;
  return rc.drsZoneBase + rc.drsZoneStep * circuit.drsZones;
}

/**
 * 화면용: 내 차가 지금 앞차와 얼마나 떨어져 있고 무엇의 영향을 받는지.
 * 돌려주는 값: { gapAhead(선두면 null), near, dirty, slip, window, drs: { on, reason }(다음 랩), drsGain, followMode, last }
 */
export function racecraftStatus(world, race, driverId) {
  const car = findCar(race, driverId);
  if (!car) return null;
  const rc = world.balance.racecraft;
  const circuit = findCircuit(world, race.circuitId);
  const order = getStandings(race).filter((c) => c.status === 'running');
  const i = order.indexOf(car);
  const gapAhead = i > 0 ? round3(car.totalTime - order[i - 1].totalTime) : null;
  const fx = followEffects(world, circuit);
  return {
    gapAhead,
    near: gapAhead !== null && gapAhead <= rc.window && race.lap > 0,
    dirty: round3(fx.dirty),
    slip: round3(fx.slip),
    window: rc.window,
    drs: drsState(world, race, race.lap + 1, race.weather.wetness),
    drsGain: round3(fx.drs),
    followMode: car.followMode,
    last: car.lapFx,
  };
}

export function setPlan(race, driverId, stops) {
  const car = findCar(race, driverId);
  if (car) car.plan = stops.filter((s) => s.lap > race.lap).map((s) => ({ ...s })).sort((a, b) => a.lap - b.lap);
}

/** 출발 전(0랩)에만: 출발 타이어 바꾸기 (비 오는 출발 대비) */
export function setStartTyre(race, driverId, tyre) {
  const car = findCar(race, driverId);
  if (!car || race.lap !== 0) return false;
  car.tyre = tyre;
  car.compoundsUsed = [tyre];
  return true;
}

/** 플레이어 차도 AI처럼 날씨·세이프티카에 대응하게 (결과로 건너뛸 때) */
export function setPlayerAuto(race, on) {
  race.playerAuto = !!on;
}

/** 지금 피트인하면 피트 레인에서 잃는 시간(초, 정비 시간 제외). 세이프티카 중이면 줄어든다 */
export function pitLossNow(world, race) {
  const circuit = findCircuit(world, race.circuitId);
  return circuit.pitLossTime * neutralPitFactor(world, race);
}

/** 지금 코스 상태: 'sc' 세이프티카 / 'vsc' 가상 세이프티카 / null 보통 (적색기는 race.redFlag) */
export function neutralState(race) {
  if (race.safetyCar.lapsLeft > 0) return 'sc';
  if (race.vsc && race.vsc.lapsLeft > 0) return 'vsc';
  return null;
}

/** 세이프티카·가상 세이프티카 중 피트 손실 배율 (보통 1) */
function neutralPitFactor(world, race) {
  const inc = world.balance.incidents;
  const n = neutralState(race);
  return n === 'sc' ? inc.scPitLossFactor : n === 'vsc' ? inc.vscPitLossFactor : 1;
}

/**
 * 적색기 중 타이어 고르기 (감독 모드 내 차, 드라이버 모드 조작 차). 재출발 때 공짜로 바꿔 준다.
 * tyre: 컴파운드 id (null이면 팀에 맡김). 돌려주는 값: true면 받아들임
 */
export function setRedFlagTyre(world, race, driverId, tyre) {
  const rf = race.redFlag;
  const car = findCar(race, driverId);
  if (!rf || !car || car.status !== 'running') return false;
  if (tyre !== null && !world.tyres.compounds[tyre]) return false;
  rf.tyres[driverId] = tyre;
  return true;
}

/** 적색기 재출발 때 팀이 고르는 타이어 (노면에 맞게, 마른 노면이면 다음 계획 타이어 또는 같은 종류 새 타이어) */
export function redFlagTeamTyre(world, race, driverId) {
  const car = findCar(race, driverId);
  if (!car) return null;
  // 재출발 뒤 몇 랩의 노면(레이더)을 보고 고른다 (5단계-28): 지금 노면만 보면 비가 오는 중에 슬릭을 끼웠다가
  // 재출발 랩에 바로 인터로 또 들어오는 일이 있었다 (적색기 200번 중 51번)
  const dry = car.plan[0] && tyreKind(world, car.plan[0].tyre) === 'dry' ? car.plan[0].tyre
    : tyreKind(world, car.tyre) === 'dry' ? car.tyre : bestDryTyre(world, race, car, race.lap + 1);
  const h = world.balance.weather.rainHold;
  const ahead = weatherRadar(world, race).laps.slice(0, h ? h.lookahead : 4);
  if (!ahead.length) {
    const want = conditionTyre(world, race.weather.wetness);
    return want === 'dry' ? dry : want;
  }
  const inc = world.balance.incidents;
  const crashCost = world.balance.weather.adviceCrashCost;
  const cost = (t) => ahead.reduce((sum, l) => {
    let c = tyrePace(world, t, l.wetness);
    if (isDryTyre(world, t) && l.wetness > 20) c += inc.crashBase * (1 + (l.wetness / 100) * inc.wetCrashFactor) * (l.wetness - 20) * inc.slickOnWetPerPoint * crashCost;
    return sum + c;
  }, 0);
  let best = dry;
  for (const t of ['intermediate', 'wet']) if (world.tyres.compounds[t] && cost(t) < cost(best)) best = t;
  return best;
}

/** 적색기 뒤 재출발: 모두 공짜로 타이어를 바꾸고, 순서대로 출발 대열처럼 줄을 선다 */
function redFlagRestart(world, race, lapNo) {
  const rf = race.redFlag;
  const inc = world.balance.incidents;
  const order = getStandings(race).filter((c) => c.status === 'running');
  const leadTime = order.length ? order[0].totalTime : 0;
  const circuit = findCircuit(world, race.circuitId);
  order.forEach((car, i) => {
    const chosen = rf.tyres[car.driverId];
    const team = redFlagTeamTyre(world, race, car.driverId);
    const tyre = chosen && tyreKind(world, chosen) === tyreKind(world, team) ? chosen : team;
    car.tyre = tyre;
    if (!car.compoundsUsed.includes(tyre)) car.compoundsUsed.push(tyre);
    // 남은 계획을 새 타이어에 맞게 다시 세운다 (마른 노면). 젖은 노면이면 날씨에 맞춰 팀이 정한다
    if (isDryTyre(world, tyre)) {
      const used = race.weather.wetRace ? null : car.compoundsUsed.filter((c) => DRY_COMPOUNDS.includes(c));
      const stops = planFromTyre(world, circuit, lapNo - 1, tyre, used, tyreManagementFactor(world, driverTm(world, car)));
      if (stops) car.plan = stops.map((x) => ({ lap: x.lap, tyre: x.tyre }));
    } else car.plan = [];
    car.tyreLaps = 0;
    car.wear = 0;
    car.damage = null; // 적색기 동안 손상도 고친다 (5단계-38)
    car.pendingPit = null;
    car.stayOut = false;
    car.totalTime = leadTime + i * inc.redRestartGap;
  });
  race.events.push({ lap: lapNo, type: 'restart' });
  race.restartLap = lapNo;
  race.redFlag = null;
}

/** 한 랩을 계산한다. 레이스가 끝나면 race.finished가 true가 된다. */
export function stepLap(world, race) {
  if (race.finished) return race;
  const circuit = findCircuit(world, race.circuitId);
  let { drivers } = lookup(world);
  const carOf = (id) => carStatsOf(world, race.carStats, id);
  const rng = createRng(race.seed, race.rngState);
  const b = world.balance;
  const inc = b.incidents;
  const lapNo = race.lap + 1;
  const lapsLeftBefore = race.totalLaps - race.lap;

  if (!race.vsc) race.vsc = { lapsLeft: 0, count: 0, laps: [] }; // 예전 레이스 상태
  // 답하지 않은 팀 무전 선택은 기본 답으로 간다
  if (race.radioCall) answerRadioCall(world, race, race.radioCall.def, true);
  // 적색기 뒤 첫 랩: 재출발 (공짜 타이어 교체, 출발 대열)
  if (race.redFlag) redFlagRestart(world, race, lapNo);
  const startLap = lapNo === 1 || race.restartLap === lapNo; // 출발 또는 재출발 랩
  const yellow = race.yellowLap === lapNo;

  // 0) 날씨: 이번 랩의 비와 노면
  const wetness = advanceWeather(world, race, lapNo);
  drivers = perkedMap(world, drivers, { wetness }); // 특기 (5단계-40): 이번 랩 상황에 맞는 능력치
  const underSC = race.safetyCar.lapsLeft > 0;
  const underVSC = !underSC && race.vsc.lapsLeft > 0;
  const neutral = underSC || underVSC;
  const pitLoss = circuit.pitLossTime * neutralPitFactor(world, race);

  const order = getStandings(race).filter((c) => c.status === 'running');
  const prevTimes = new Map(order.map((c) => [c.driverId, c.totalTime]));
  const incidents = [];
  const rc = b.racecraft;
  const fx = followEffects(world, circuit);
  // 랩 시작 때 앞차·뒤차와의 간격 (첫 랩은 출발 대열이라 따지지 않는다)
  const gapAheadOf = new Map();
  const gapBehindOf = new Map();
  // 스타트 신호 미니게임 결과 (플레이어 차 첫 랩에 더함)
  const reactionFx = lapNo === 1 && race.startReaction ? race.startReaction : null;
  if (reactionFx) race.events.push({ lap: lapNo, type: 'reaction', reaction: reactionFx.reaction, jump: reactionFx.jump, delta: reactionFx.delta });

  // DRS: 쓸 수 있는지가 바뀌면 사건 기록에 남긴다
  const drs = drsState(world, race, lapNo, wetness);
  if (drs.on !== race.drs) {
    if (drs.on || drs.reason === 'wet') race.events.push({ lap: lapNo, type: 'drs', on: drs.on, reason: drs.reason });
    race.drs = drs.on;
  }
  order.forEach((car, i) => {
    gapAheadOf.set(car.driverId, i > 0 ? car.totalTime - order[i - 1].totalTime : Infinity);
    gapBehindOf.set(car.driverId, i < order.length - 1 ? order[i + 1].totalTime - car.totalTime : Infinity);
  });
  // 코스 위 바로 앞의 랩 다운 차(백마커)·랩 앞선 차와의 간격: 실제 규칙처럼 DRS는 그런 차와 1초 안이어도 켤 수 있다
  const lappedGapOf = lappedGaps(order, race.lap);

  // 1) 각 차의 이번 랩 기록 계산
  for (const car of order) {
    const driver = drivers.get(car.driverId);
    const mode = b.paceModes[car.paceMode];
    let time =
      circuit.baseLapTime +
      basePenalty(world, circuit, carOf(car.carId), driver) +
      car.form +
      tyrePace(world, car.tyre, wetness) +
      wearPenalty(world, car.wear) +
      b.fuelStartPenalty * (lapsLeftBefore / race.totalLaps) +
      mode.pace +
      rng.normal(lapNoiseSd(world, driver) * (1 + (wetness / 100) * b.weather.wetNoiseFactor));

    // 스타트: 드라이버 스타트 실력(일관성·추월)과 페이스 모드. 가끔 바퀴가 헛돈다
    if (startLap) {
      const skill = (driver.consistency + driver.overtaking) / 2 + (driver.startSkill || 0); // 스타트 귀신 특기
      time += Math.max(0, rc.startBase + rng.normal(rc.startSd) - (skill - 80) * rc.startPerPoint + (rc.startModePace[car.paceMode] ?? 0));
      if (reactionFx && (car.isPlayer || car.isControlled)) time += reactionFx.delta;
      const badChance = rc.badStartChance * (1 + (wetness / 100) * rc.badStartWetFactor) * (rc.badStartModeFactor[car.paceMode] ?? 1);
      if (rng.next() < badChance) {
        const loss = rng.range(rc.badStartLossMin, rc.badStartLossMax);
        time += loss;
        race.events.push({ lap: lapNo, type: 'badStart', driverId: car.driverId, loss: round3(loss) });
      }
    }

    // 앞차와 가까우면: 더티에어(느려지고 타이어가 더 닳음)·슬립스트림·DRS
    const near = !startLap && !neutral && car.followMode === 'attack' && gapAheadOf.get(car.driverId) <= rc.window;
    if (yellow) time += inc.yellowLoss; // 사고 지점 황색기: 그 구간은 천천히
    const lapFx = { dirty: 0, slip: 0, drs: false };
    if (near) {
      lapFx.dirty = fx.dirty;
      lapFx.slip = fx.slip;
      time += fx.dirty - fx.slip;
      if (drs.on) {
        lapFx.drs = true;
        time -= fx.drs;
      }
    }
    // 순위 앞차가 멀어도 코스 위 앞의 백마커와 가까우면 DRS (더티에어·슬립스트림은 따지지 않는다: 백마커는 파란 깃발에 비켜 준다)
    if (!lapFx.drs && drs.on && !startLap && !neutral && lappedGapOf.get(car.driverId) <= rc.window) {
      lapFx.drs = true;
      lapFx.drsBackmarker = true;
      time -= fx.drs;
    }
    car.lapFx = lapFx;
    car.stuck = near ? (car.stuck || 0) + 1 : 0; // 앞차에 막혀 따라간 랩 수 (언더컷 판단용)

    // 손상 (5단계-38): 부서진 앞날개는 바꿀 때까지 랩마다 느리다. 펑크는 이번 랩에 천천히 기어 들어와 피트인
    if (car.damage && car.damage.wing) time += car.damage.wing;
    if (car.damage && car.damage.puncture && !car.damage.limped) {
      time += car.damage.puncture;
      car.damage.limped = true;
      car.pendingPit = { request: true, agree: true, repair: true };
    }

    // 고장·사고·브레이킹 실수 판정 (차마다 언제나 세 번 뽑는다)
    const failRoll = rng.next();
    const crashRoll = rng.next();
    const mistakeRoll = rng.next();

    // 타이어 마모
    car.wear += tyreWearRate(world, car.tyre, wetness) * mode.wear *
      tyreManagementFactor(world, driver.tyreManagement) * (underSC ? inc.scWearFactor : underVSC ? inc.vscWearFactor : 1) * (near ? rc.dirtyAirWear : 1);
    car.tyreLaps += 1;

    const failChance = (100 - carOf(car.carId).reliability) * inc.mechanicalPerPoint;
    if (failRoll < failChance) {
      retire(race, car, lapNo, 'mechanical');
      incidents.push({ kind: 'mechanical', driverId: car.driverId });
      continue;
    }
    // 혼자 사고 (5단계-38): 큰 사고(리타이어)는 예전 확률 그대로, 그 위에 스핀·앞날개·펑크 같은 작은 사고가 더 있다
    // (같은 난수 crashRoll 하나로 종류까지 정한다: 큰 사고 몫 solo.heavy 아래면 리타이어)
    const dmg = inc.damage;
    const soloP = crashChance(world, car, driver, wetness, lapNo, neutral) / dmg.solo.heavy;
    if (crashRoll < soloP) {
      const kind = pickShare(dmg.solo, crashRoll / soloP);
      if (kind === 'heavy') {
        retire(race, car, lapNo, 'crash');
        incidents.push({ kind: 'crash', driverId: car.driverId });
        continue;
      }
      const loss = applyDamage(world, race, car, kind, rng, lapNo);
      time += loss;
      race.events.push({ lap: lapNo, type: 'incident', driverId: car.driverId, kind, loss: round3(loss), ...(car.damage && car.damage.wing ? { perLap: round3(car.damage.wing), box: car.damage.box } : {}) });
      if (car.damage && car.damage.puncture) {
        time += car.damage.puncture;
        car.damage.limped = true;
        car.pendingPit = { request: true, agree: true, repair: true };
      }
    }
    if (!neutral && mistakeRoll < mistakeChance(world, car, driver, wetness, gapBehindOf.get(car.driverId) <= rc.window)) {
      const loss = rng.range(rc.mistakeLossMin, rc.mistakeLossMax);
      time += loss;
      race.events.push({ lap: lapNo, type: 'mistake', driverId: car.driverId, reason: 'lockup', loss: round3(loss) });
    }

    // 피트스톱 (이번 랩 끝에 들어온다)
    car.pittedThisLap = false;
    car.pitTime = 0;
    const pitTyre = decidePit(world, race, circuit, car, lapNo, { wetness, underSC: neutral, vsc: underVSC }, rng);
    if (pitTyre) {
      // 피트스톱 미니게임 결과(있으면)를 더한다. 난수는 늘 같은 순서로 쓴다
      const game = car.pitGame ? car.pitGame.delta : 0;
      let service = Math.max(1.5, rng.range(b.pitServiceMin, b.pitServiceMax) - ((race.pitCrew && race.pitCrew[car.teamId]) || 0) + game);
      // 손상 고치기 (5단계-38): 앞날개(노즈) 교체는 정비 시간이 길다. 펑크는 타이어만 바꾸면 된다
      const repair = car.damage ? (car.damage.wing ? 'wing' : car.damage.puncture ? 'puncture' : null) : null;
      if (repair === 'wing') service += rng.range(inc.damage.noseChangeMin, inc.damage.noseChangeMax);
      car.damage = null;
      const duration = pitLoss + service;
      car.pitTime = duration;
      car.pitStops.push({ lap: lapNo, from: car.tyre, to: pitTyre, duration: round3(duration), service: round3(service), underSC: neutral, ...(repair ? { repair } : {}) });
      race.events.push({ lap: lapNo, type: 'pit', driverId: car.driverId, from: car.tyre, to: pitTyre, service: round3(service), underSC: neutral,
        ...(underVSC ? { vsc: true } : {}),
        ...(car.undercut === lapNo ? { undercut: true } : {}),
        ...(repair ? { repair } : {}),
        ...(car.pitGame ? { game: round3(game), grades: car.pitGame.grades } : {}) });
      car.pitGame = null;
      car.tyre = pitTyre;
      car.tyreLaps = 0;
      car.wear = 0;
      if (!car.compoundsUsed.includes(pitTyre)) car.compoundsUsed.push(pitTyre);
      car.pittedThisLap = true;
    } else {
      car.pitGame = null; // 미니게임을 했는데 피트인하지 않았으면(리타이어 등) 버린다
    }
    car.lastLap = time + car.pitTime;
    car.lapsDone = lapNo;
  }

  const running = order.filter((c) => c.status === 'running');
  if (underSC) {
    // 세이프티카: 모두 같은 느린 속도로, 앞차와 간격이 줄어든다. 추월 없음 (피트인한 차만 뒤로 밀린다)
    const scLap = circuit.baseLapTime * inc.scLapFactor;
    let trackPrev = null;
    let oldPrev = null;
    for (const car of running) {
      const old = prevTimes.get(car.driverId);
      const onTrack = trackPrev === null ? old + scLap : trackPrev + Math.max(inc.scMinGap, (old - oldPrev) * inc.scGapClose);
      trackPrev = onTrack;
      oldPrev = old;
      car.totalTime = onTrack + car.pitTime;
      car.lastLap = car.totalTime - old;
    }
  } else if (underVSC) {
    // 가상 세이프티카: 모두 정해진 느린 기록으로 달려 간격이 그대로다. 추월 없음 (피트인한 차만 뒤로 밀린다)
    const vscLap = circuit.baseLapTime * inc.vscLapFactor;
    for (const car of running) {
      car.totalTime = prevTimes.get(car.driverId) + vscLap + car.pitTime;
      car.lastLap = car.totalTime - prevTimes.get(car.driverId);
    }
  } else {
    for (const car of running) car.totalTime += car.lastLap;
    // 2) 추월 판정: 앞 순서부터, 따라잡은 차가 앞차를 넘을 수 있는지
    resolveOvertakes(world, race, circuit, running, prevTimes, drivers, rng, lapNo, wetness, incidents);
    // 거리 두기: 앞차와 backOffGap초보다 가까우면 그만큼 물러난다
    const now = sortCars(running);
    now.forEach((car, i) => {
      if (i === 0 || startLap || car.followMode !== 'back' || car.pittedThisLap || car.status !== 'running' || now[i - 1].status !== 'running') return;
      const min = now[i - 1].totalTime + rc.backOffGap;
      if (car.totalTime < min) car.totalTime = min;
    });
  }

  // 3) 순위, 최고 랩 갱신
  const sorted = sortCars(race.cars);
  sorted.forEach((car, i) => {
    const before = car.position;
    car.position = i + 1;
    // 첫 랩: 출발에서 3계단 넘게 바뀐 차와 플레이어 차는 기록에 남긴다
    if (lapNo === 1 && car.status === 'running' && (car.isPlayer || Math.abs(before - car.position) >= 3)) {
      race.events.push({ lap: lapNo, type: 'start', driverId: car.driverId, from: car.gridPosition, to: car.position });
    }
    if (car.status !== 'running' || neutral) return;
    // 피트인한 랩은 최고 랩에서 뺀다
    if (!car.pittedThisLap && (car.bestLap === null || car.lastLap < car.bestLap.time)) {
      car.bestLap = { time: round3(car.lastLap), lap: lapNo };
      if (!race.fastestLap || car.lastLap < race.fastestLap.time) {
        race.fastestLap = { driverId: car.driverId, time: round3(car.lastLap), lap: lapNo };
        if (lapNo > 1) race.events.push({ lap: lapNo, type: 'fastestLap', driverId: car.driverId, time: round3(car.lastLap) });
      }
    }
  });

  // 4) 깃발: 세이프티카·가상 세이프티카가 진행 중이면 한 랩 줄이고, 아니면 이번 랩 사고·고장에 따라
  //    황색기(다음 랩 사고 지점) / 가상 세이프티카 / 세이프티카 / 적색기(레이스 중단) 중 하나. 아주 강한 비에도 적색기가 나올 수 있다
  const sc = race.safetyCar;
  const vsc = race.vsc;
  if (underSC) {
    sc.lapsLeft -= 1;
    sc.laps.push(lapNo);
    if (sc.lapsLeft === 0 && lapNo < race.totalLaps) race.events.push({ lap: lapNo, type: 'safetyCarIn' });
  } else if (underVSC) {
    vsc.lapsLeft -= 1;
    vsc.laps.push(lapNo);
    if (vsc.lapsLeft === 0 && lapNo < race.totalLaps) race.events.push({ lap: lapNo, type: 'vscIn' });
  } else {
    const lapsLeft = race.totalLaps - lapNo;
    let flagged = false;
    for (const it of incidents) {
      const w = it.kind === 'crash' ? inc.responseAfterCrash : inc.responseAfterFailure;
      const roll = rng.next();
      let pick = 'none';
      let acc = 0;
      for (const k of ['yellow', 'vsc', 'sc', 'red']) { acc += w[k] || 0; if (roll < acc) { pick = k; break; } }
      if (pick === 'red' && lapsLeft < inc.redMinLapsLeft) pick = 'sc';
      if (pick === 'none' || lapsLeft <= 0) continue;
      if (pick === 'yellow') {
        race.yellowLap = lapNo + 1;
        race.events.push({ lap: lapNo, type: 'yellow', cause: it.driverId });
      } else if (pick === 'vsc') {
        const laps = Math.min(rng.int(inc.vscLapsMin, inc.vscLapsMax), lapsLeft);
        vsc.lapsLeft = laps;
        vsc.count += 1;
        race.events.push({ lap: lapNo, type: 'vsc', laps, cause: it.driverId, pitLoss: Math.round(circuit.pitLossTime * inc.vscPitLossFactor), normalPitLoss: circuit.pitLossTime });
      } else if (pick === 'sc') {
        const laps = Math.min(rng.int(inc.safetyCarLapsMin, inc.safetyCarLapsMax), lapsLeft);
        sc.lapsLeft = laps;
        sc.count += 1;
        race.events.push({ lap: lapNo, type: 'safetyCar', laps, cause: it.driverId, pitLoss: Math.round(circuit.pitLossTime * inc.scPitLossFactor), normalPitLoss: circuit.pitLossTime });
      } else {
        race.redFlag = { lap: lapNo, reason: 'crash', tyres: {} };
        race.redFlags = (race.redFlags || 0) + 1;
        race.events.push({ lap: lapNo, type: 'redFlag', reason: 'crash', cause: it.driverId });
      }
      flagged = true;
      break;
    }
    // 아주 강한 비: 랩마다 작은 확률로 적색기 (레이스당 한 번)
    if (!flagged && !race.redFlags && race.weather.rain >= 2 && wetness >= inc.redRainWetness && lapsLeft >= inc.redMinLapsLeft && rng.chance(inc.redRainChance)) {
      race.redFlag = { lap: lapNo, reason: 'rain', tyres: {} };
      race.redFlags = 1;
      race.events.push({ lap: lapNo, type: 'redFlag', reason: 'rain' });
    }
  }

  race.lap = lapNo;
  race.rngState = rng.state;
  if (race.lap >= race.totalLaps) finishRace(world, race);
  if (race.controlledDriverId) teamRadioLap(world, race);
  return race;
}

/**
 * 드라이버 모드 팀 무전: 랩이 끝날 때마다 조작 드라이버에게 할 말을 race.radio에 쌓는다 (난수 안 씀).
 * - pitSoon: 다음 랩 끝에 피트 예정 { pitLap, tyre(계획 타이어, 팀이 날씨에 맞춰 바꿀 수 있음) }
 * - tyre: 타이어 상태 경고 { level: 'worn'(느려지기 시작) | 'over'(너무 닳음), wear }. 한 타이어에 단계마다 한 번
 * - gap: 앞차·뒤차 간격 { ahead: { driverId, gap } | null, behind: 같은 모양 | null, position }. 첫 랩과 3랩마다
 * - finish: 체커기 { position, status }
 * - replan: 피트 요청으로 들어온 뒤 다시 세운 전략 { tyre 끼운 타이어, stops: [{ lap, tyre }] } (5단계-9)
 * 모든 메시지에 lap이 붙는다. 화면은 race.radio를 보여주기만 한다
 */
function teamRadioLap(world, race) {
  const car = race.cars.find((c) => c.driverId === race.controlledDriverId);
  if (!car) return;
  if (!race.radio) {
    race.radio = [];
    race.radioSaid = {};
  }
  const lap = race.lap;
  const say = (m) => race.radio.push({ lap, ...m });
  if (race.finished) {
    say({ type: 'finish', position: car.position, status: car.status });
    return;
  }
  if (car.status !== 'running') {
    if (!race.radioSaid.out) say({ type: 'out', reason: car.retireReason });
    race.radioSaid.out = true;
    return;
  }
  // 피트 요청으로 전략을 다시 세웠으면 알린다 (5단계-9)
  if (race.replan && race.replan.lap === lap) {
    say({ type: 'replan', tyre: race.replan.tyre, stops: race.replan.stops });
    race.replan = null;
  }
  const next = car.pendingPit ? { lap: lap + 1, tyre: car.pendingPit.tyre || car.tyreWish || (car.plan[0] && car.plan[0].tyre) } : car.plan[0];
  if (next && next.lap === lap + 1 && lap + 1 < race.totalLaps) {
    const key = `pit${next.lap}`;
    if (!race.radioSaid[key]) say({ type: 'pitSoon', pitLap: next.lap, tyre: next.tyre || null });
    race.radioSaid[key] = true;
  }
  const level = wearLevel(world, car.wear);
  const tyreKey = `tyre${car.pitStops.length}${level}`;
  if (level !== 'ok' && !race.radioSaid[tyreKey]) say({ type: 'tyre', level, wear: Math.round(car.wear) });
  race.radioSaid[tyreKey] = true;
  if (lap === 1 || lap % 5 === 0) {
    const order = getStandings(race).filter((c) => c.status === 'running');
    const i = order.indexOf(car);
    const gapTo = (other) => (other ? { driverId: other.driverId, gap: round3(Math.abs(other.totalTime - car.totalTime)) } : null);
    say({ type: 'gap', position: car.position, ahead: gapTo(order[i - 1]), behind: gapTo(order[i + 1]) });
  }
  moreRadio(world, race, car, say);
  maybeRadioCall(world, race, car, say);
}

const FLAG_RADIO = ['yellow', 'vsc', 'vscIn', 'safetyCar', 'safetyCarIn', 'redFlag', 'restart'];

/**
 * 더 다양한 팀 무전 (5단계-22, 난수 안 씀):
 * - flag: 깃발 소식 { flag: 이벤트 type, pitLoss, normalPitLoss, reason }
 * - rivalPit: 바로 앞·뒤 차가 피트인 { driverId, rel: 'ahead' | 'behind', tyre } (뒤차면 언더컷 경고)
 * - pb: 내 최고 랩 { time, overall: 전체 가장 빠른 랩인지 }
 * - rainSoon: 곧 비 { inLaps }
 * - rainHold: 비가 곧 와서 계획 피트를 미룸 { inLaps } (5단계-27)
 * - tyreGap: 가까운 앞·뒤 차와 타이어 나이 차이 { driverId, rel, diff }
 */
function moreRadio(world, race, car, say) {
  const lap = race.lap;
  const said = race.radioSaid;
  for (const e of race.events) {
    if (e.lap === lap && e.type === 'collision' && (e.driverId === car.driverId || e.otherId === car.driverId)) {
      const mine = e.driverId === car.driverId;
      say({ type: 'collision', otherId: mine ? e.otherId : e.driverId, out: e.out.includes(car.driverId), loss: e.losses[car.driverId] || 0, penalty: mine ? e.penalty : 0, damage: (e.damage && e.damage[car.driverId]) || null });
    }
    if (e.lap === lap && e.type === 'incident' && e.driverId === car.driverId) say({ type: 'incident', kind: e.kind, loss: e.loss, perLap: e.perLap || 0 });
    if (e.lap === lap && e.type === 'pit' && e.driverId === car.driverId && e.repair) say({ type: 'repaired', repair: e.repair, service: e.service });
    if (e.lap === lap && e.type === 'rainHold' && e.driverId === car.driverId) say({ type: 'rainHold', inLaps: e.inLaps });
    if (e.lap !== lap || !FLAG_RADIO.includes(e.type)) continue;
    say({ type: 'flag', flag: e.type, pitLoss: e.pitLoss ?? null, normalPitLoss: e.normalPitLoss ?? null, reason: e.reason || null });
  }
  const order = getStandings(race).filter((c) => c.status === 'running');
  const i = order.indexOf(car);
  const prev = race.radioPrev || {};
  if (!car.pittedThisLap) {
    for (const rel of ['ahead', 'behind']) {
      const other = prev[rel] && race.cars.find((c) => c.driverId === prev[rel]);
      if (other && other.pittedThisLap && other.status === 'running') say({ type: 'rivalPit', driverId: other.driverId, rel, tyre: other.tyre });
    }
  }
  race.radioPrev = { ahead: order[i - 1] ? order[i - 1].driverId : null, behind: order[i + 1] ? order[i + 1].driverId : null };
  if (car.bestLap && car.bestLap.lap === lap && lap >= 4 && lap - (said.pbLap || -99) >= 6) {
    said.pbLap = lap;
    const overall = !!race.fastestLap && race.fastestLap.driverId === car.driverId;
    say({ type: 'pb', time: car.bestLap.time, overall });
  }
  const wx = race.weather;
  if (wx.rain === 0 && tyreKind(world, car.tyre) === 'dry') {
    for (let k = 1; k <= 3; k++) {
      const r = wx.rainByLap[lap + k - 1] || 0;
      if (!r) continue;
      const key = `rain${lap + k}`;
      if (!said[key] && !said[`rain${lap + k - 1}`]) say({ type: 'rainSoon', inLaps: k, heavy: r >= 2 });
      said[key] = true;
      break;
    }
  }
  if (lap >= 3 && !race.safetyCar.lapsLeft) {
    for (const [rel, other] of [['ahead', order[i - 1]], ['behind', order[i + 1]]]) {
      if (!other) continue;
      const gap = Math.abs(other.totalTime - car.totalTime);
      const diff = other.tyreLaps - car.tyreLaps;
      const key = `tg${other.driverId}:${car.pitStops.length}:${other.pitStops.length}`;
      if (gap < 3 && Math.abs(diff) >= 8 && !said[key] && (rel === 'ahead' ? diff > 0 : diff < 0)) {
        said[key] = true;
        say({ type: 'tyreGap', driverId: other.driverId, rel, diff: Math.abs(diff) });
      }
    }
  }
}

/**
 * 중요한 순간의 팀 무전 선택 (5단계-22). 한 레이스에 driverMode.radioCalls.max번까지, gap랩 넘게 떨어져서.
 * race.radioCall = { lap, kind, options: [id], def 기본 답, otherId, ... } — 답하지 않고 다음 랩을 계산하면 기본 답으로 간다.
 * kind:
 * - teamOrder: 바로 뒤 팀메이트가 더 새 타이어로 붙어 있음 → 'obey'(자리 양보, 신뢰도 +) | 'refuse'(신뢰도 −)
 * - defend: 바로 뒤 차가 더 새 타이어로 붙어 있음 → 'defend'(추월 어렵게, 타이어·시간 조금 손해) | 'letBy'(보내 주고 타이어 아끼기) | 'normal'
 * - planB: 계획보다 일찍 들어가면 이득 (언더컷) → 'boxNow'(이번 랩 끝 피트) | 'planA'
 * - extend: 계획 피트가 곧인데 타이어가 아직 좋음 → 'extend'(extendLaps랩 늦추기) | 'planA'
 * - pushEnd: 마지막 몇 랩, 앞차가 가까움 → 'push'(공격 모드) | 'keep'
 */
function maybeRadioCall(world, race, car, say) {
  const rc = world.driverMode.radioCalls;
  if (!rc || race.radioCall || race.finished || car.status !== 'running') return;
  const lap = race.lap;
  const lapsLeft = race.totalLaps - lap;
  const calls = race.radioCallLog || [];
  // 앞날개가 부서졌으면 (5단계-38) 다른 무전보다 먼저, 횟수 제한 없이 묻는다
  if (car.damage && car.damage.wing && car.damage.ask) {
    car.damage.ask = false;
    if (lapsLeft >= 2 && !race.redFlag) {
      const call = { kind: 'damage', part: 'wing', perLap: car.damage.wing, options: ['boxNow', 'stayOut'], def: car.damage.box ? 'boxNow' : 'stayOut' };
      race.radioCall = { lap, ...call };
      race.radioCallLog = [...calls, { lap, kind: 'damage', answer: null }];
      say({ type: 'call', kind: 'damage', otherId: null });
      return;
    }
  }
  if (calls.filter((c) => c.kind !== 'damage').length >= rc.max || lapsLeft < 2 || lap < 3) return;
  if (calls.length && lap - calls[calls.length - 1].lap < rc.gap) return;
  if (race.redFlag || neutralState(race)) return;
  const order = getStandings(race).filter((c) => c.status === 'running');
  const i = order.indexOf(car);
  const ahead = order[i - 1] || null;
  const behind = order[i + 1] || null;
  const gapB = behind ? behind.totalTime - car.totalTime : Infinity;
  const gapA = ahead ? car.totalTime - ahead.totalTime : Infinity;
  const done = (kind) => calls.some((c) => c.kind === kind);
  let call = null;
  // 1번 드라이버 대우 계약(5단계-30)이면 팀메이트에게 양보하라는 요청이 없다
  if (behind && behind.teamId === car.teamId && !race.leadDriver && gapB < rc.closeGap && behind.tyreLaps + rc.tyreDiff <= car.tyreLaps && !done('teamOrder')) {
    call = { kind: 'teamOrder', otherId: behind.driverId, options: ['obey', 'refuse'], def: 'obey' };
  } else if (behind && behind.teamId !== car.teamId && gapB < rc.defendGap && behind.tyreLaps + rc.tyreDiff <= car.tyreLaps && calls.filter((c) => c.kind === 'defend').length < 2) {
    call = { kind: 'defend', otherId: behind.driverId, options: ['defend', 'letBy', 'normal'], def: 'normal' };
  } else if (!car.pendingPit && car.plan[0] && tyreKind(world, car.tyre) === 'dry' && conditionTyre(world, race.weather.wetness) === 'dry') {
    const next = car.plan[0];
    const toPit = next.lap - (lap + 1);
    const circuit = findCircuit(world, race.circuitId);
    const used = race.weather.wetRace ? null : car.compoundsUsed.filter((c) => DRY_COMPOUNDS.includes(c));
    const tm = tyreManagementFactor(world, driverTm(world, car));
    if (toPit >= rc.planBMinLaps && ahead && gapA < rc.undercutGap && !done('planB')) {
      const g = pitNowGain(world, circuit, lap + 1, car.tyre, car.wear, next.tyre, used, tm, pitCostNow(world, race, car));
      if (g !== null && g > -rc.undercutWorth) call = { kind: 'planB', otherId: ahead.driverId, tyre: next.tyre, gain: Math.round(g), options: ['boxNow', 'planA'], def: 'planA' };
    }
    if (!call && toPit >= 0 && toPit <= 1 && car.wear < rc.extendWear && next.lap + rc.extendLaps < race.totalLaps - 1 && (!car.plan[1] || car.plan[1].lap > next.lap + rc.extendLaps + 3) && !done('extend')) {
      call = { kind: 'extend', tyre: next.tyre, pitLap: next.lap, laps: rc.extendLaps, wear: Math.round(car.wear), options: ['extend', 'planA'], def: 'planA' };
    }
  }
  if (!call && lapsLeft <= rc.pushLaps && lapsLeft >= 2 && ahead && gapA < rc.pushGap && car.paceMode !== 'attack' && !done('pushEnd')) {
    call = { kind: 'pushEnd', otherId: ahead.driverId, gap: round3(gapA), options: ['push', 'keep'], def: 'keep' };
  }
  if (!call) return;
  race.radioCall = { lap, ...call };
  race.radioCallLog = [...calls, { lap, kind: call.kind, answer: null }];
  say({ type: 'call', kind: call.kind, otherId: call.otherId || null });
}

/**
 * 팀 무전 선택에 답한다 (5단계-22). option: race.radioCall.options 중 하나. auto: 답이 없어 기본 답으로 간 경우.
 * 자리 바꾸기는 누적 시간을 바꿔서 한다 (바뀐 순위는 바로 반영). 돌려주는 값: true | false
 */
export function answerRadioCall(world, race, option, auto = false) {
  const call = race.radioCall;
  if (!call || !call.options.includes(option)) return false;
  const rc = world.driverMode.radioCalls;
  const car = controlledCar(race);
  race.radioCall = null;
  const log = race.radioCallLog[race.radioCallLog.length - 1];
  log.answer = option;
  log.auto = auto;
  if (!car || car.status !== 'running') return true;
  const other = call.otherId ? race.cars.find((c) => c.driverId === call.otherId) : null;
  const swapBehind = () => {
    if (!other || other.status !== 'running' || other.totalTime <= car.totalTime) return;
    const t = car.totalTime;
    other.totalTime = t;
    car.totalTime = t + rc.swapLoss;
    sortCars(race.cars).forEach((c, k) => { c.position = k + 1; });
  };
  if (call.kind === 'teamOrder') {
    if (option === 'obey') swapBehind();
    race.teamTrust = clampTrust(race.teamTrust + (option === 'obey' ? rc.obeyTrust : rc.refuseTrust));
    race.events.push({ lap: race.lap, type: 'teamOrder', driverId: car.driverId, otherId: call.otherId, obeyed: option === 'obey' });
  } else if (call.kind === 'defend') {
    if (option === 'defend') {
      race.defendCall = { lap: race.lap + 1, driverId: car.driverId };
      car.totalTime += rc.defendLoss;
      car.wear = Math.min(100, car.wear + rc.defendWear);
    } else if (option === 'letBy') {
      swapBehind();
      car.wear = Math.max(0, car.wear - rc.letByWearSave);
    }
  } else if (call.kind === 'planB' && option === 'boxNow') {
    car.pendingPit = { tyre: call.tyre, request: true, agree: true, planB: true };
    car.stayOut = false;
  } else if (call.kind === 'extend' && option === 'extend') {
    if (car.plan[0] && car.plan[0].lap === call.pitLap) car.plan[0] = { ...car.plan[0], lap: call.pitLap + call.laps };
  } else if (call.kind === 'damage') {
    if (car.damage && car.damage.wing) car.damage.box = option === 'boxNow';
  } else if (call.kind === 'pushEnd' && option === 'push') {
    car.paceMode = 'attack';
  }
  return true;
}

/**
 * 드라이버 모드 레이스 전 전략 제안 (5단계-34): 내가 고른 전략(몇 스톱, 구간마다 타이어, 피트 랩)을 팀이 어떻게 볼지. 상태를 바꾸지 않는다.
 * 팀은 혼자 달릴 때 예상 손해(strategyCost, 내 타이어 관리 능력 반영)를 팀 계획과 비교한다 (driverMode.strategyPitch):
 *   팀 계획보다 빠르거나 같으면 agreeChance%, closeSeconds초 안으로 느리면 팀 신뢰도%,
 *   더 느리면 초마다 perSecond%씩 줄어든다 (minChance% 아래로는 안 감). 규정에 어긋나면 낼 수 없다.
 * proposal: { startTyre, stops: [{ lap, tyre }] }
 * 돌려주는 값: { problems: [문구], team: 팀 계획, teamCost, myCost, diff(내 전략 − 팀, 초, 양수면 느림), chance(%) } 또는 낼 수 없으면 null(레이스 시작·비 출발·차 없음)
 */
export function strategyPitchView(world, race, driverId, proposal) {
  const car = controlledCar(race);
  if (!car || car.driverId !== driverId || race.lap !== 0 || !isDryTyre(world, car.tyre)) return null;
  const rules = world.driverMode.strategyPitch;
  const circuit = findCircuit(world, race.circuitId);
  const team = { startTyre: car.tyre, stops: car.plan.map((s) => ({ lap: s.lap, tyre: s.tyre })) };
  const problems = checkStrategy(world, circuit, proposal);
  if (proposal.stops.length < 1 || proposal.stops.length > rules.maxStops) problems.push(`피트는 1~${rules.maxStops}번이에요`);
  if (proposal.startTyre && !DRY_COMPOUNDS.includes(proposal.startTyre)) problems.push('마른 노면 타이어로 골라 주세요');
  if (proposal.stops.some((s) => !DRY_COMPOUNDS.includes(s.tyre))) problems.push('마른 노면 타이어로 골라 주세요');
  const ends = [...proposal.stops.map((s) => s.lap), circuit.laps];
  let from = 0;
  for (const e of ends) { if (e - from < rules.minStint) { problems.push(`한 타이어로 ${rules.minStint}랩 이상 달려야 해요`); break; } from = e; }
  const tm = tyreManagementFactor(world, driverTm(world, car));
  const teamCost = strategyCost(world, circuit, team, tm);
  const myCost = problems.length ? null : strategyCost(world, circuit, proposal, tm);
  const diff = myCost === null ? null : Math.round((myCost - teamCost) * 10) / 10;
  let chance = null;
  if (diff !== null) {
    if (diff <= 0) chance = rules.agreeChance;
    else if (diff <= rules.closeSeconds) chance = race.teamTrust;
    else chance = Math.max(rules.minChance, Math.round(race.teamTrust - (diff - rules.closeSeconds) * rules.perSecond));
  }
  return { problems: [...new Set(problems)], team, teamCost, myCost, diff, chance };
}

/** 전략 제안 화면용: 타이어 순서(seq)에서 내 드라이버에게 가장 빠른 피트 랩들 (driverMode.strategyPitch.minStint). 없으면 null */
export function pitchStopLaps(world, race, seq) {
  const car = controlledCar(race);
  if (!car) return null;
  const circuit = findCircuit(world, race.circuitId);
  return bestStopLaps(world, circuit, seq, tyreManagementFactor(world, driverTm(world, car)), world.driverMode.strategyPitch.minStint);
}

/**
 * 레이스 전 전략 제안을 팀에 한 번만 낸다 (5단계-34, 출발 타이어 희망 대신). 요청 난수는 레이스 난수와 따로.
 * 받아들이면 출발 타이어와 피트 계획이 내 전략으로 바뀐다. 돌려주는 값: { accepted, reason, chance, diff }
 * reason: 'ok' | 'declined' | 'already' | 'same' | 'invalid' | 'closed'
 */
export function pitchStrategy(world, race, driverId, proposal) {
  if (race.strategyPitch) return { accepted: false, reason: 'already' };
  const view = strategyPitchView(world, race, driverId, proposal);
  if (!view) return { accepted: false, reason: 'closed' };
  if (view.problems.length) return { accepted: false, reason: 'invalid' };
  const same = (a, b) => a.startTyre === b.startTyre && a.stops.length === b.stops.length && a.stops.every((s, i) => s.lap === b.stops[i].lap && s.tyre === b.stops[i].tyre);
  if (same(proposal, view.team)) return { accepted: false, reason: 'same' };
  const rng = createRng(`stratpitch:${race.seed}:${race.circuitId}`);
  const accepted = rng.chance(view.chance / 100);
  const plan = { startTyre: proposal.startTyre, stops: proposal.stops.map((s) => ({ lap: s.lap, tyre: s.tyre })) };
  race.strategyPitch = { proposal: plan, accepted, chance: view.chance, diff: view.diff };
  if (accepted) {
    const car = controlledCar(race);
    car.tyre = plan.startTyre;
    car.compoundsUsed = [plan.startTyre];
    car.plan = plan.stops.map((s) => ({ ...s }));
    car.tyreWish = null;
  }
  return { accepted, reason: accepted ? 'ok' : 'declined', chance: view.chance, diff: view.diff };
}

/** 이번 랩의 비를 적용하고 노면 젖음을 돌려준다. 바뀌면 사건 기록에 남긴다 */
function advanceWeather(world, race, lapNo) {
  const wx = race.weather;
  const rain = wx.rainByLap[lapNo - 1] || 0;
  if (rain !== wx.rain) {
    let type = null;
    if (wx.rain === 0) type = 'rainStart';
    else if (rain === 0) type = 'rainStop';
    else type = rain > wx.rain ? 'rainHeavy' : 'rainLight';
    race.events.push({ lap: lapNo, type, rain });
  }
  const before = conditionTyre(world, wx.wetness);
  wx.rain = rain;
  wx.wetness = Math.round(nextWetness(world, wx.wetness, rain) * 10) / 10;
  if (rain > 0) {
    wx.wetRace = true;
    wx.rainLaps += 1;
  }
  const after = conditionTyre(world, wx.wetness);
  if (after !== before) race.events.push({ lap: lapNo, type: 'trackChange', kind: after });
  return wx.wetness;
}

function crashChance(world, car, driver, wetness, lapNo, underSC) {
  const inc = world.balance.incidents;
  let p = inc.crashBase * (0.5 + (100 - driver.consistency) / 30);
  p *= inc.crashModeFactor[car.paceMode] ?? 1;
  p *= 1 + (wetness / 100) * inc.wetCrashFactor;
  if (isDryTyre(world, car.tyre) && wetness > 20) p *= 1 + (wetness - 20) * inc.slickOnWetPerPoint;
  if (lapNo === 1) p *= inc.firstLapFactor;
  if (underSC) p *= inc.underSafetyCarFactor;
  return p;
}

/** 한 랩 동안 브레이킹 실수(브레이크 잠김·코너 지나침)를 할 확률 */
function mistakeChance(world, car, driver, wetness, pressured) {
  const rc = world.balance.racecraft;
  let p = rc.mistakeBase * (0.5 + (100 - driver.consistency) / 30);
  p *= rc.mistakeModeFactor[car.paceMode] ?? 1;
  p *= 1 + (wetness / 100) * rc.mistakeWetFactor;
  if (pressured) p *= rc.mistakePressureFactor;
  return p;
}

function retire(race, car, lapNo, reason) {
  car.status = 'dnf';
  car.retiredLap = lapNo;
  car.retireReason = reason;
  car.pendingPit = null;
  car.plan = [];
  car.lastLap = null;
  car.pittedThisLap = false;
  race.events.push({ lap: lapNo, type: 'dnf', driverId: car.driverId, reason });
}

/** 달리는 차는 시간 순, 리타이어한 차는 오래 달린 순(늦게 멈춘 차가 앞), 실격은 맨 뒤 */
function sortCars(cars) {
  const rank = (c) => (c.status === 'dsq' ? 2 : c.status === 'dnf' ? 1 : 0);
  return [...cars].sort((a, b) => {
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    if (a.status === 'dnf' && a.lapsDone !== b.lapsDone) return b.lapsDone - a.lapsDone;
    return a.totalTime - b.totalTime;
  });
}

/** 레이스를 끝까지 계산한다 */
export function runToEnd(world, race) {
  while (!race.finished) stepLap(world, race);
  return race;
}

/** 이번 랩 끝에 피트인할지, 한다면 어떤 타이어로 바꿀지 */
function decidePit(world, race, circuit, car, lapNo, cond, rng) {
  if (lapNo >= race.totalLaps) return null;
  // 부서진 앞날개를 바꾸러 들어오기로 했으면 이번 랩 끝에 들어온다 (5단계-38)
  if (car.damage && car.damage.wing && car.damage.box && !car.damage.ask && !car.pendingPit) car.pendingPit = { request: true, agree: true, repair: true };

  if (car.pendingPit && car.pendingPit.request) {
    // 드라이버 모드 피트 요청: 다음 계획 피트 하나를 대신하고, 타이어는 팀이 노면에 맞춰 고른다
    const asked = car.pendingPit.tyre || car.tyreWish;
    car.pendingPit = null;
    car.tyreWish = null;
    const next = car.plan.shift();
    const want = conditionTyre(world, cond.wetness);
    const wasDry = tyreKind(world, car.tyre) === 'dry';
    const used = race.weather.wetRace ? null : car.compoundsUsed.filter((c) => DRY_COMPOUNDS.includes(c));
    const tm = tyreManagementFactor(world, driverTm(world, car));
    // 희망 타이어: 남은 전략을 다시 세워 규정(2종류)을 채울 수 있으면 그대로 받아 준다
    const wish = legalWish(race, car, asked) || (asked && want === 'dry' && planFromTyre(world, circuit, lapNo, asked, used, tm) ? asked : null);
    let tyre;
    if (wish) tyre = fitTyre(world, race, circuit, car, lapNo, want, wish);
    else if (next) tyre = fitTyre(world, race, circuit, car, lapNo, want, next.tyre);
    else tyre = emergencyTyre(world, race, circuit, car, lapNo, want);
    // 마른 노면에서 마른 타이어로 바꿨으면 남은 전략을 새 타이어에 맞게 다시 세운다 (5단계-9)
    // (젖은 노면이거나 마른 타이어로 돌아가는 경우는 switchForConditions가 이미 계획을 정했다)
    if (tyre && wasDry && want === 'dry' && tyreKind(world, tyre) === 'dry') {
      const plan = planFromTyre(world, circuit, lapNo, tyre, used, tm);
      if (plan) {
        car.plan = plan;
        race.replan = { lap: lapNo, tyre, stops: plan.map((s) => ({ ...s })) };
      }
    }
    return tyre;
  }

  if (car.pendingPit) {
    const { tyre, keepPlan } = car.pendingPit;
    car.pendingPit = null;
    // 플레이어가 직접 부른 피트는 다음 계획 피트 하나를 대신한다 (판단 칸에서 남은 계획을 새로 세웠으면 그대로)
    if (!keepPlan && car.plan.length) car.plan.shift();
    return tyre;
  }

  const auto = !car.isPlayer || race.playerAuto;
  const lapsLeft = race.totalLaps - lapNo;
  const want = conditionTyre(world, cond.wetness);
  // 비 대기: 곧 비가 와서 인터로 바꿔야 하면 마른 타이어 피트는 미룬다 (타이어가 아주 닳았으면 예외)
  const hold = want === 'dry' && car.wear < world.balance.weather.rainHold.maxWear ? rainHoldIn(world, race, car, lapNo) : null;

  if (auto) {
    // 날씨: 지금 타이어가 노면에 안 맞아 많이 느리면 바꾸러 들어온다
    if (tyreKind(world, car.tyre) !== want && lapsLeft >= 2) {
      const now = tyrePace(world, car.tyre, cond.wetness) + wearPenalty(world, car.wear);
      const better = tyrePace(world, want === 'dry' ? 'soft' : want, cond.wetness);
      // 예보로 남은 랩 동안 아끼는 시간이 피트 손실보다 클 때만 바꾼다
      // (인터 → 웨트처럼 랩당 조금 빠른 정도로는 피트에서 잃는 20초를 되찾지 못한다)
      if (now - better > car.weatherCall) {
        const fc = weatherRadar(world, race);
        if (switchValue(world, race, car, want === 'dry' ? 'soft' : want, fc, lapNo).gain > 0) return switchForConditions(world, race, circuit, car, lapNo, want);
      }
    }
    // 세이프티카: 곧 들어올 계획이었으면 지금 싸게 들어온다
    // (드라이버 모드에서 "밖에 남기"를 골랐으면 들어오지 않는다. 난수는 늘 같은 순서로 쓴다)
    if (!cond.underSC) car.stayOut = false;
    if (cond.underSC && lapsLeft > 3 && hold === null) {
      const next = car.plan[0];
      if (next && next.lap - lapNo <= (cond.vsc ? world.balance.incidents.aiVscPitWindow : world.balance.incidents.aiScPitWindow) && rng.chance(0.85) && !car.stayOut) {
        car.plan.shift();
        return fitTyre(world, race, circuit, car, lapNo, want, next.tyre);
      }
      if (!next && car.wear >= 45 && lapsLeft >= 6 && rng.chance(0.85) && !car.stayOut) {
        return emergencyTyre(world, race, circuit, car, lapNo, want);
      }
    }
    // 언더컷: 추월이 어려운 서킷에서 앞차에 몇 랩째 막혀 있고 계획 피트가 곧이면 먼저 들어가 새 타이어로 앞지른다
    const tp = world.balance.trackPosition;
    const nx = car.plan[0];
    if (tp && !cond.underSC && hold === null && circuit.overtakingDifficulty >= tp.undercutFrom && (car.stuck || 0) > tp.undercutStuck
      && nx && nx.lap > lapNo && nx.lap - lapNo <= tp.undercutWindow && lapsLeft > 8 && tyreKind(world, car.tyre) === want) {
      car.plan.shift();
      car.undercut = lapNo;
      return fitTyre(world, race, circuit, car, lapNo, want, nx.tyre);
    }
    // 밖에 남기: 세이프티카 중에 계획 피트 랩이 와도 세이프티카가 들어갈 때까지 미룬다 (타이어가 거의 다 닳았으면 들어온다)
    if (car.stayOut && cond.underSC && car.plan[0] && car.plan[0].lap <= lapNo && car.wear < 85 && tyreKind(world, car.tyre) === want) {
      car.plan[0].lap = lapNo + 1;
      return null;
    }
  }

  const next = car.plan[0];
  if (next && next.lap <= lapNo && hold !== null && tyreKind(world, next.tyre) === 'dry') {
    next.lap = lapNo + 1;
    if (car.rainHoldAt === undefined || lapNo - car.rainHoldAt > world.balance.weather.rainHold.lookahead + 2) {
      car.rainHoldAt = lapNo;
      race.events.push({ lap: lapNo, type: 'rainHold', driverId: car.driverId, inLaps: hold });
    }
    return null;
  }
  if (next && next.lap <= lapNo) {
    car.plan.shift();
    // 드라이버 모드: 타이어 희망이 있으면 팀이 계획 대신 그 타이어를 (노면에 맞으면) 끼워 준다
    let planned = next.tyre;
    if (car.isControlled && car.tyreWish) {
      planned = legalWish(race, car, car.tyreWish) || planned;
      car.tyreWish = null;
    }
    return auto ? fitTyre(world, race, circuit, car, lapNo, want, planned) : planned;
  }

  // AI 비상 피트: 타이어가 절벽을 한참 넘었는데 곧 들어올 계획이 없으면
  if (auto) {
    const plannedSoon = next && next.lap - lapNo <= 2;
    if (car.wear >= 88 && !plannedSoon && lapsLeft > 3) {
      // 남은 계획에 이 타이어로 바꾸는 계획이 있으면 대신 쓴 것으로 친다
      if (next) car.plan.shift();
      return emergencyTyre(world, race, circuit, car, lapNo, want);
    }
  }
  return null;
}

/** 타이어 희망이 규정(마른 레이스는 컴파운드 2종류)을 못 지키게 만들면 무시한다(null) */
function legalWish(race, car, tyre) {
  if (!tyre || race.weather.wetRace) return tyre;
  const used = new Set([...car.compoundsUsed, tyre, ...car.plan.map((s) => s.tyre)].filter((c) => DRY_COMPOUNDS.includes(c)));
  return used.size >= 2 ? tyre : null;
}

/** 노면에 맞는 종류로 바꾼다. 마른 타이어로 돌아가면 남은 계획을 다시 세운다 */
function switchForConditions(world, race, circuit, car, lapNo, want) {
  if (want !== 'dry') {
    car.plan = [];
    return want;
  }
  const plan = planDryFinish(world, circuit, lapNo, tyreManagementFactor(world, driverTm(world, car)));
  car.plan = plan.stops;
  return plan.startTyre;
}

/** 계획한 타이어가 지금 노면에 맞지 않으면 맞는 것으로 */
function fitTyre(world, race, circuit, car, lapNo, want, planned) {
  if (tyreKind(world, planned) === want) return planned;
  return switchForConditions(world, race, circuit, car, lapNo, want);
}

/** 비상(또는 세이프티카 때) 새 타이어 고르기 */
function emergencyTyre(world, race, circuit, car, lapNo, want) {
  if (want !== 'dry') return want;
  if (race.weather.wetRace) return switchForConditions(world, race, circuit, car, lapNo, want);
  return bestDryTyre(world, race, car, lapNo);
}

/** 남은 랩을 버틸 마른 타이어 (규정을 못 채웠으면 안 쓴 컴파운드 중에서). 상태를 바꾸지 않는다 */
function bestDryTyre(world, race, car, lapNo) {
  const lapsLeft = race.totalLaps - lapNo;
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

function driverTm(world, car) {
  const d = world.drivers.find((x) => x.id === car.driverId);
  return d ? perked(world, d).tyreManagement : 80; // 타이어 달인 특기는 전략 계산에도 들어간다
}

function resolveOvertakes(world, race, circuit, order, prevTimes, drivers, rng, lapNo, wetness = 0, incidents = []) {
  const o = world.balance.overtake;
  const rc = world.balance.racecraft;
  const slipBonus = rc.slipPassBonus * (circuit.powerWeight / 0.4);
  const ahead = []; // 이미 자리가 정해진 차들 (이전 순위가 앞이었던 차)
  for (const car of order) {
    // 앞에 있던 차 중 이번 랩에 이 차보다 기록이 늦어진 차 = 이 차가 넘으려는 차
    const targets = ahead.filter((a) => a.status === 'running' && a.totalTime > car.totalTime).sort((x, y) => y.totalTime - x.totalTime);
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
      // 거리 두기 중이면 추월하지 않고 뒤에 머문다 (출발 첫 랩은 빼고)
      if (car.followMode === 'back' && lapNo > 1) {
        car.totalTime = Math.max(car.totalTime, target.totalTime + rc.backOffGap);
        break;
      }
      const attacker = drivers.get(car.driverId);
      const defender = drivers.get(target.driverId);
      let p = o.base + fasterBy * o.perSecondFaster + (attacker.overtaking - defender.defending) * o.perSkillPoint;
      if (lapNo > 1) p += slipBonus;
      if (car.lapFx && car.lapFx.drs) p += rc.drsPassBonus * drsZoneFactor(world, circuit);
      p += rc.lateBrakeBonus[car.paceMode] ?? 0;
      p *= 1 - circuit.overtakingDifficulty * o.difficultyFactor;
      if (lapNo === 1) p *= rc.firstLapPassFactor;
      if (race.restartLap === lapNo) p *= rc.firstLapPassFactor; // 적색기 뒤 재출발
      if (race.yellowLap === lapNo) p *= world.balance.incidents.yellowPassFactor; // 황색기 구간은 추월 금지
      if (race.defendCall && race.defendCall.lap === lapNo && race.defendCall.driverId === target.driverId) p *= world.driverMode.radioCalls.defendPassFactor;
      p = Math.min(o.max, Math.max(o.min, p));
      // 바퀴를 맞대고 싸우다 부딪힘 (5단계-24)
      const cp = contactChance(world, race, car, attacker, target, wetness, lapNo);
      if (cp > 0 && rng.chance(cp)) {
        collide(world, race, car, target, rng, lapNo, incidents);
        if (car.status === 'running' && target.status === 'running') car.totalTime = Math.max(car.totalTime, target.totalTime + o.blockedGap);
        break;
      }
      if (rng.chance(p)) {
        // 추월 성공: 넘긴 차는 조금 손해를 본다
        target.totalTime = Math.max(target.totalTime, car.totalTime + o.passLoss);
        logOvertake(race, car, target);
      } else {
        // 추월 실패: 앞차 뒤에 막힌다. 브레이크를 너무 늦게 밟았으면 코너를 지나쳐 더 손해
        car.totalTime = target.totalTime + o.blockedGap;
        if (rng.chance(rc.lateBrakeFail[car.paceMode] ?? 0)) {
          const loss = rng.range(rc.lateBrakeLossMin, rc.lateBrakeLossMax);
          car.totalTime += loss;
          race.events.push({ lap: race.lap + 1, type: 'mistake', driverId: car.driverId, otherId: target.driverId, reason: 'lateBrake', loss: round3(loss) });
        }
        break;
      }
    }
    if (car.status === 'running') ahead.push(car);
  }
}

/** 추월 싸움 한 번에 두 차가 부딪힐 확률 (balance.incidents.contact) */
function contactChance(world, race, car, attacker, target, wetness, lapNo) {
  const ct = world.balance.incidents.contact;
  if (!ct) return 0;
  let p = ct.base * (0.5 + (100 - attacker.consistency) / 30);
  p *= attacker.contactFactor || 1; // 늦은 브레이킹 특기
  p *= ct.modeFactor[car.paceMode] ?? 1;
  p *= 1 + (wetness / 100) * ct.wetFactor;
  if (lapNo === 1 || race.restartLap === lapNo) p *= ct.firstLapFactor;
  if (race.defendCall && race.defendCall.lap === lapNo && race.defendCall.driverId === target.driverId) p *= ct.defendFactor;
  return p;
}

/**
 * 두 차 충돌 (5단계-24). 결과는 contact.outcome 비율: damage(둘 다 몇 초 손해) / oneOut(한 대 리타이어, 다른 차는 손해) / bothOut(둘 다 리타이어).
 * 뒤에서 들이받은 차(car)가 잘못이면 penaltyChance 확률로 penalty초 페널티 (기록에 바로 더함).
 * 리타이어가 나오면 사고처럼 깃발 판정(incidents). 이벤트: collision { driverId 뒤차, otherId 앞차, outcome, out: [id], losses: { id: 초 }, penalty }
 */
function collide(world, race, car, target, rng, lapNo, incidents) {
  const ct = world.balance.incidents.contact;
  const roll = rng.next();
  const outcome = roll < ct.outcome.damage ? 'damage' : roll < ct.outcome.damage + ct.outcome.oneOut ? 'oneOut' : 'bothOut';
  const out = [];
  const losses = {};
  const damage = {};
  // 남은 차는 무엇이 부서졌는지 뽑는다 (5단계-38): 스핀 / 앞날개 / 펑크 / 살짝 닿음
  const hurt = (c) => {
    const kind = pickShare(world.balance.incidents.damage.contact, rng.next());
    const l = round3(applyDamage(world, race, c, kind, rng, lapNo));
    c.totalTime += l; c.lastLap += l; losses[c.driverId] = l; damage[c.driverId] = kind;
  };
  if (outcome === 'damage') {
    hurt(car);
    hurt(target);
  } else if (outcome === 'oneOut') {
    const victim = rng.chance(ct.attackerOutShare) ? car : target;
    const other = victim === car ? target : car;
    out.push(victim.driverId);
    hurt(other);
  } else {
    out.push(car.driverId, target.driverId);
  }
  const fault = rng.chance(ct.penaltyChance);
  const penalty = fault && !out.includes(car.driverId) ? ct.penalty : 0;
  if (penalty) {
    car.totalTime += penalty;
    car.penalty = (car.penalty || 0) + penalty;
  }
  race.events.push({ lap: lapNo, type: 'collision', driverId: car.driverId, otherId: target.driverId, outcome, out, losses, penalty, fault, damage });
  for (const id of out) {
    const c = id === car.driverId ? car : target;
    retire(race, c, lapNo, 'collision');
    incidents.push({ kind: 'crash', driverId: id });
  }
}

/** 몫 표 { 이름: 비율 }에서 u(0~1)가 떨어지는 이름 (적힌 순서대로 쌓는다) */
function pickShare(shares, u) {
  let acc = 0;
  let last = null;
  for (const [k, v] of Object.entries(shares)) {
    if (k.startsWith('_')) continue;
    acc += v;
    last = k;
    if (u < acc) return k;
  }
  return last;
}

/**
 * 작은 사고의 손상을 차에 남긴다 (5단계-38, balance.incidents.damage). 돌려주는 값: 지금 잃는 시간(초)
 * - spin: 돌고 다시 출발 (spinLossMin~Max초, 타이어 한쪽이 깎여 마모 + spinWear)
 * - wing: 앞날개가 부서짐 (wingHitMin~Max초). 바꿀 때까지 랩마다 wingLapLossMin~Max초 느리다.
 *   팀 판단: 남은 랩 × 랩당 손해가 노즈 교체 시간 + (wingPlanWindow랩 안에 계획 피트가 없으면) 피트 손실보다 크면 바꾸러 들어온다.
 *   드라이버 모드 내 차는 무전으로 묻는다 (ask)
 * - puncture: 타이어 펑크. 지금은 touchLoss만, 기어 들어오는 손해(punctureLossMin~Max초)는 그 랩 기록에 더하고 피트인
 * - touch: 살짝 닿기만 (touchLossMin~Max초)
 */
function applyDamage(world, race, car, kind, rng, lapNo) {
  const d = world.balance.incidents.damage;
  if (kind === 'spin') {
    car.wear = Math.min(100, car.wear + d.spinWear);
    return rng.range(d.spinLossMin, d.spinLossMax);
  }
  if (kind === 'wing') {
    const perLap = round3(rng.range(d.wingLapLossMin, d.wingLapLossMax));
    const lapsLeft = race.totalLaps - lapNo;
    const circuit = findCircuit(world, race.circuitId);
    const next = car.plan[0];
    const planned = next && next.lap - lapNo <= d.wingPlanWindow;
    const cost = (d.noseChangeMin + d.noseChangeMax) / 2 + (planned ? 0 : circuit.pitLossTime);
    const box = lapsLeft >= d.wingBoxMinLaps && perLap * lapsLeft > cost;
    car.damage = { wing: perLap, box, ask: !!car.isControlled };
    return rng.range(d.wingHitMin, d.wingHitMax);
  }
  if (kind === 'puncture') {
    car.damage = { puncture: round3(rng.range(d.punctureLossMin, d.punctureLossMax)) };
    return rng.range(d.touchLossMin, d.touchLossMax);
  }
  return rng.range(d.touchLossMin, d.touchLossMax);
}

function logOvertake(race, car, target) {
  const e = { lap: race.lap + 1, type: 'overtake', driverId: car.driverId, otherId: target.driverId };
  if (car.lapFx && car.lapFx.drs) e.drs = true;
  race.events.push(e);
}

function finishRace(world, race) {
  race.finished = true;
  for (const car of race.cars) {
    if (car.status === 'dnf') continue;
    car.status = 'finished';
    // 비가 온 레이스는 타이어 2종류 규정이 없다
    if (race.weather.wetRace) continue;
    if (!usesTwoDryCompounds({ startTyre: car.compoundsUsed[0], stops: car.compoundsUsed.slice(1).map((t) => ({ tyre: t })) })) {
      car.status = 'dsq';
      race.events.push({ lap: race.lap, type: 'dsq', driverId: car.driverId, reason: 'tyreRule' });
    }
  }
  sortCars(race.cars).forEach((car, i) => {
    car.position = i + 1;
  });
}

/**
 * 레이스 결과.
 * rows: [{ position, driverId, teamId, gridPosition, status, totalTime, gap, pitStops, bestLap, compoundsUsed, retiredLap, retireReason }]
 * status: 'finished' 완주 / 'dnf' 리타이어 / 'dsq' 실격
 * weather: { chance, sky, wetRace, wetStart, rainLaps }, safetyCars: 세이프티카 나온 횟수
 */
export function getRaceResult(race) {
  const rows = getStandings(race);
  const winnerTime = rows[0]?.totalTime ?? 0;
  return {
    circuitId: race.circuitId,
    seed: race.seed,
    laps: race.totalLaps,
    fastestLap: race.fastestLap,
    weather: {
      chance: race.weather.chance,
      sky: race.weather.sky,
      wetRace: race.weather.wetRace,
      wetStart: race.weather.wetStart,
      rainLaps: race.weather.rainLaps,
    },
    safetyCars: race.safetyCar.count,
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
      penalty: car.penalty || 0,
      compoundsUsed: [...car.compoundsUsed],
      retiredLap: car.retiredLap,
      retireReason: car.retireReason,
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

/**
 * 진행 화면용 순위: 순위대로 정렬하고 1위와의 차이(gap), 바로 앞차와의 차이(interval)를 붙인다.
 * 돌려주는 값: [{ car, gap, interval }] (1위는 gap·interval이 0, 리타이어한 차는 null)
 */
export function getLiveStandings(race) {
  const order = getStandings(race);
  const leader = order[0] ? order[0].totalTime : 0;
  return order.map((car, i) => {
    if (car.status === 'dnf') return { car, gap: null, interval: null };
    return {
      car,
      gap: round3(car.totalTime - leader),
      interval: i === 0 ? 0 : round3(car.totalTime - order[i - 1].totalTime),
    };
  });
}

/**
 * 2D 진행 표시용: 한 바퀴를 0~1 막대로 보고 각 차가 어디쯤인지.
 * 선두가 1(오른쪽 끝)이고, 선두와 벌어진 시간만큼 왼쪽에 있다. 한 바퀴 넘게 뒤지면 다시 오른쪽에서 시작한다.
 * 돌려주는 값: [{ driverId, teamId, position, isPlayer, fraction, lapsDown, inPit }] (달리는 차만)
 */
export function getTrackMap(world, race) {
  const circuit = findCircuit(world, race.circuitId);
  const sc = race.safetyCar.lapsLeft > 0 && !race.finished;
  const lapTime = circuit.baseLapTime * (sc ? world.balance.incidents.scLapFactor : 1);
  const order = getStandings(race).filter((c) => c.status !== 'dnf');
  const leader = order[0] ? order[0].totalTime : 0;
  return order.map((car) => {
    const gap = Math.max(0, car.totalTime - leader);
    const lapsDown = Math.floor(gap / lapTime);
    return {
      driverId: car.driverId,
      teamId: car.teamId,
      position: car.position,
      isPlayer: car.isPlayer,
      fraction: 1 - (gap - lapsDown * lapTime) / lapTime,
      lapsDown,
      inPit: car.pittedThisLap,
    };
  });
}

/**
 * 타이어 규정(마른 노면 두 종류) 상태.
 * met: 이미 지켰는지 / planned: 남은 계획(부른 피트 포함)대로 가면 지키는지 / waived: 비가 와서 규정이 없어졌는지
 */
export function tyreRuleStatus(race, driverId) {
  const car = findCar(race, driverId);
  if (!car) return { met: false, planned: false, waived: false };
  if (race.weather && race.weather.wetRace) return { met: true, planned: true, waived: true };
  const used = car.compoundsUsed;
  const asStrategy = (extra) => ({ startTyre: used[0], stops: [...used.slice(1), ...extra].map((t) => ({ tyre: t })) });
  const upcoming = [...(car.pendingPit && car.pendingPit.tyre ? [car.pendingPit.tyre] : []), ...car.plan.slice(car.pendingPit ? 1 : 0).map((s) => s.tyre)];
  return {
    met: usesTwoDryCompounds(asStrategy([])),
    planned: usesTwoDryCompounds(asStrategy(upcoming)),
    waived: false,
  };
}

/**
 * 레이스 중 "피트 추가" 기본값: 마지막 계획 피트(없으면 지금 랩)와 결승선 사이 가운데,
 * 타이어는 노면이 젖었으면 노면에 맞는 타이어, 아니면 아직 안 쓴 마른 타이어(다 썼으면 하드). 넣을 자리가 없으면 null.
 */
export function suggestExtraStop(race, driverId, world) {
  const car = findCar(race, driverId);
  if (!car || race.finished || car.status !== 'running') return null;
  const from = car.plan.length ? car.plan[car.plan.length - 1].lap : race.lap;
  const lap = Math.floor((from + race.totalLaps) / 2);
  if (lap <= from || lap >= race.totalLaps || lap <= race.lap) return null;
  if (world && race.weather) {
    const want = conditionTyre(world, race.weather.wetness);
    if (want !== 'dry') return { lap, tyre: want };
  }
  const used = [...car.compoundsUsed, ...car.plan.map((s) => s.tyre)];
  const tyre = DRY_COMPOUNDS.find((c) => !used.includes(c)) || 'hard';
  return { lap, tyre };
}

/**
 * 진행 화면 알림거리 (내 드라이버 기준). 문구는 화면이 만든다.
 * [{ type: 'wetStart' }] 출발 전 노면이 젖어 있음
 * [{ type: 'safetyCar', lapsLeft, pitLoss, normalPitLoss }] 세이프티카 중
 * [{ type: 'wrongTyre', driverId, want: 'dry'|'intermediate'|'wet', loss }] 내 차 타이어가 노면에 안 맞음 (랩당 loss초 손해)
 */
export function raceAlerts(world, race, driverIds) {
  if (race.finished) return [];
  const alerts = [];
  const wetness = race.weather.wetness;
  if (race.lap === 0 && wetness > 0) alerts.push({ type: 'wetStart', wetness: Math.round(wetness) });
  if (race.safetyCar.lapsLeft > 0) {
    const circuit = findCircuit(world, race.circuitId);
    alerts.push({
      type: 'safetyCar',
      lapsLeft: race.safetyCar.lapsLeft,
      pitLoss: Math.round(circuit.pitLossTime * world.balance.incidents.scPitLossFactor),
      normalPitLoss: circuit.pitLossTime,
    });
  } else if (race.vsc && race.vsc.lapsLeft > 0) {
    const circuit = findCircuit(world, race.circuitId);
    alerts.push({
      type: 'vsc',
      lapsLeft: race.vsc.lapsLeft,
      pitLoss: Math.round(circuit.pitLossTime * world.balance.incidents.vscPitLossFactor),
      normalPitLoss: circuit.pitLossTime,
    });
  }
  if (race.redFlag) alerts.push({ type: 'redFlag', reason: race.redFlag.reason });
  const want = conditionTyre(world, wetness);
  for (const id of driverIds) {
    const car = findCar(race, id);
    if (!car || car.status !== 'running') continue;
    // 드라이버 모드 피트 요청은 타이어를 팀이 정해서 tyre가 null일 수 있다 → 지금 타이어로 본다
    const tyre = (car.pendingPit && car.pendingPit.tyre) || car.tyre;
    if (tyreKind(world, tyre) === want) continue;
    const loss = tyrePace(world, tyre, wetness) - tyrePace(world, want === 'dry' ? 'soft' : want, wetness);
    if (loss >= 1) alerts.push({ type: 'wrongTyre', driverId: id, want, loss: Math.round(loss * 10) / 10 });
  }
  return alerts;
}

// 레이스 중 판단이 필요한 순간 (세이프티카 출동, 다음 랩에 노면이 바뀜). 화면은 이때 자동으로 멈추고 피트인 여부를 묻는다.
// 노면 변화는 한 랩 먼저 알려 준다 (팀 무전). 지금 피트인을 부르면 다음 랩 끝에 들어가서, 노면이 바뀐 랩에 바로 타이어를 바꾼다
// (AI도 노면이 바뀐 그 랩 끝에 들어온다). 바로 다음 랩 노면은 비 계획으로 정확히 안다.
// 타이어를 바꿀지는 기상 레이더 예보(조금 틀릴 수 있음)로 앞으로 몇 랩을 계산해서, 아끼는 시간이 피트 손실보다 클 때만 추천한다.
const DECISION_EVENTS = ['safetyCar', 'vsc', 'redFlag'];

/** 기상 레이더: 지금 랩 기준 앞으로의 비·노면 예보 (weather.js radarForecast 참고) */
export function weatherRadar(world, race) {
  return radarForecast(world, race.weather, race.lap, race.seed);
}

/**
 * 비 대기 (5단계-27): 마른 노면에서 마른 타이어로 달리는데, 레이더에 balance.weather.rainHold.lookahead랩 안에
 * 노면이 젖어(인터·웨트가 필요해) 보이면 그 랩 수, 아니면 null. 그때 마른 타이어로 피트하면 곧 또 들어와야 해서 손해다.
 * fc: weatherRadar 결과 (없으면 새로 계산). 상태를 바꾸지 않는다.
 */
export function rainHoldIn(world, race, car, lapNo, fc = null) {
  const h = world.balance.weather.rainHold;
  if (!h || !car || tyreKind(world, car.tyre) !== 'dry' || !race.weather.rainByLap.some((r) => r > 0)) return null;
  if (conditionTyre(world, race.weather.wetness) !== 'dry') return null;
  const radar = fc || weatherRadar(world, race);
  const wet = radar.laps.find((l) => l.kind !== 'dry');
  if (!wet || wet.lap - lapNo > h.lookahead || race.totalLaps - wet.lap < 2) return null;
  return Math.max(0, wet.lap - lapNo);
}

/** 이 차가 지금 피트인하면 피트에서 잃는 시간(초, 정비 시간 포함 평균) */
function pitCostNow(world, race, car) {
  const b = world.balance;
  const service = Math.max(1.5, (b.pitServiceMin + b.pitServiceMax) / 2 - ((race.pitCrew && race.pitCrew[car.teamId]) || 0));
  return pitLossNow(world, race) + service;
}

/**
 * 노면에 안 맞게 될 타이어를 바꿀 가치 계산 (예보 기준). 상태를 바꾸지 않는다.
 * 지금 타이어 종류가 다시 맞게 되는 랩(back)까지 버티는 손해와, 바꿨다가 다시 바꾸는 피트 손실을 비교한다.
 * 돌려주는 값: { gain: 바꾸면 아끼는 시간(초, 음수면 손해), back: 다시 맞게 되는 랩 또는 null, within: 그 예보 오차 랩 수 }
 */
function switchValue(world, race, car, newTyre, fc, lapNo) {
  const curKind = tyreKind(world, car.tyre);
  const win = fc.laps.filter((l) => l.lap > lapNo);
  const backAt = win.find((l) => l.kind === curKind);
  const until = backAt ? win.filter((l) => l.lap < backAt.lap) : win;
  let stay = 0;
  let change = 0;
  const inc = world.balance.incidents;
  const crashCost = world.balance.weather.adviceCrashCost;
  for (const l of until) {
    stay += tyrePace(world, car.tyre, l.wetness);
    change += tyrePace(world, newTyre, l.wetness);
    // 젖은 노면에서 마른 타이어로 버티면 사고 위험이 커진다 (늘어난 사고 확률 × 리타이어 손해)
    if (isDryTyre(world, car.tyre) && l.wetness > 20) {
      const base = inc.crashBase * (1 + (l.wetness / 100) * inc.wetCrashFactor);
      stay += base * (l.wetness - 20) * inc.slickOnWetPerPoint * crashCost;
    }
  }
  // 지금 타이어가 많이 닳았으면 새 타이어가 그만큼 유리
  stay += wearPenalty(world, car.wear) * until.length;
  const pit = pitCostNow(world, race, car);
  const gain = stay - change - pit * (backAt ? 2 : 1);
  return { gain, back: backAt ? backAt.lap : null, within: backAt ? backAt.within : 0 };
}

/** 내 드라이버마다 추천 (raceDecision과 같은 계산). 상태를 바꾸지 않는다 */
function adviceFor(world, race, driverIds) {
  const lapNo = race.lap + 1; // 지금 피트인을 부르면 들어오는 랩
  const lapsLeft = race.totalLaps - lapNo;
  const wx = race.weather;
  const nextRain = wx.rainByLap[race.lap] || 0;
  const want = conditionTyre(world, Math.round(nextWetness(world, wx.wetness, nextRain) * 10) / 10);
  const circuit = findCircuit(world, race.circuitId);
  const underSC = !!neutralState(race);
  const fc = weatherRadar(world, race);
  const drivers = [];
  for (const id of driverIds) {
    const car = findCar(race, id);
    if (!car || car.status !== 'running') continue;
    let suggest;
    if (want !== 'dry') suggest = want;
    else if (race.weather.wetRace) suggest = planDryFinish(world, circuit, lapNo, tyreManagementFactor(world, driverTm(world, car))).startTyre;
    else suggest = bestDryTyre(world, race, car, lapNo);
    let pit = false;
    let why = 'ok';
    let gain = null;
    let back = null;
    let within = 0;
    const wrong = tyreKind(world, car.tyre) !== want;
    const next = car.plan[0];
    const rainIn = wrong ? null : rainHoldIn(world, race, car, lapNo, fc);
    if (lapsLeft < 2) why = 'late';
    else if (rainIn !== null) {
      why = 'rainSoon';
      back = lapNo + rainIn;
    }
    else if (wrong) {
      const v = switchValue(world, race, car, suggest, fc, lapNo);
      gain = Math.round(v.gain);
      back = v.back;
      within = v.within;
      if (v.gain > 0) {
        pit = true;
        why = 'wrongTyre';
      } else {
        why = v.back ? 'shortChange' : 'notWorth';
      }
    } else if (underSC && lapsLeft > 3 && next && next.lap - lapNo <= scPitWindow(world, race)) {
      pit = true;
      why = 'scPlanned';
      if (tyreKind(world, next.tyre) === want) suggest = next.tyre;
    } else if (underSC && lapsLeft >= 3 && ((car.wear >= 45 && lapsLeft >= 6) || car.wear >= 70)) {
      pit = true;
      why = 'scWorn';
    } else if (car.wear >= 70) {
      why = 'worn';
    }
    drivers.push({ driverId: id, tyre: car.tyre, wear: Math.round(car.wear), suggest, pit, why, wrong, gain, back, within,
      pending: car.pendingPit ? car.pendingPit.tyre : null });
  }
  return { want, drivers };
}

/**
 * 이번 랩 타이어 추천 요약 { [driverId]: 피트 추천 여부 } (노면에 안 맞게 될 차만). 다음 raceDecision에 prevAdvice로 넘긴다.
 */
export function tyreAdvice(world, race, driverIds) {
  const out = {};
  if (race.finished) return out;
  for (const d of adviceFor(world, race, driverIds).drivers) if (d.wrong) out[d.driverId] = d.pit;
  return out;
}

/**
 * sinceLap 다음 랩부터 지금 랩까지 판단이 필요한 사건이 있었으면 내 드라이버별 추천을 돌려준다. 없으면 null.
 * prevAdvice: 지난 랩 tyreAdvice 결과 (있으면, "버티기" 추천이 예보가 바뀌어 "피트인"으로 바뀐 것도 알린다)
 * 상태를 바꾸지 않는다.
 * 돌려주는 값: { lap, reasons: [사건], drivers: [{ driverId, tyre, wear, suggest: 타이어, pit: 추천 여부, why, gain, back, within }] }
 *   reasons: 사건 목록 (세이프티카 사건, { type: 'trackSoon', kind, rainNow, rainNext }, { type: 'radarChange' } 예보가 바뀜)
 *   why: 'wrongTyre' (다음 랩) 노면에 안 맞아서 바꾸는 게 이득 / 'shortChange' 곧(back 랩) 다시 맞게 돼서 버팀
 *        / 'notWorth' 바꿔도 아낄 시간이 피트 손실보다 적음 / 'scPlanned' 곧 계획 피트 / 'scWorn' 세이프티카 + 타이어가 닳음
 *        / 'worn' 닳았지만 계획대로 / 'ok' 그대로 가도 됨 / 'late' 남은 랩이 적음
 *   gain: 타이어를 바꾸면 아끼는 시간(초, 예보 기준, 노면에 안 맞을 때만)
 */
/**
 * 드라이버 모드 자동 멈춤 (5단계-8): sinceLap 뒤에 세이프티카가 나왔고, 내 차가 달리는 중이며, 아직 피트 요청을 할 수 있으면
 * { lap, reasons: [세이프티카 사건], driverMode: true }, 아니면 null. (피트는 팀이 정하므로 추천 없이 멈추기만 한다)
 */
export function driverPauseReason(race, sinceLap) {
  if (race.finished) return null;
  const car = controlledCar(race);
  if (!car || car.status !== 'running') return null;
  if (race.lap + 1 >= race.totalLaps) return null;
  const reasons = race.events.filter((e) => e.lap > sinceLap && e.lap <= race.lap && DECISION_EVENTS.includes(e.type));
  if (race.radioCall && race.radioCall.lap > sinceLap && !reasons.length) reasons.push({ lap: race.lap, type: 'radioCall', kind: race.radioCall.kind });
  return reasons.length ? { lap: race.lap, reasons, driverMode: true } : null;
}

export function raceDecision(world, race, driverIds, sinceLap, prevAdvice = null) {
  if (race.finished) return null;
  const reasons = race.events.filter((e) => e.lap > sinceLap && e.lap <= race.lap && DECISION_EVENTS.includes(e.type));
  if (race.totalLaps - (race.lap + 1) < 1) return null;
  const wx = race.weather;
  const nowKind = conditionTyre(world, wx.wetness);
  const nextRain = wx.rainByLap[race.lap] || 0;
  const { want, drivers } = adviceFor(world, race, driverIds);
  const live = drivers.length > 0;
  // 노면이 바뀌는데 내 차 타이어가 안 맞게 될 때만 멈춘다
  if (want !== nowKind && race.lap > sinceLap && drivers.some((d) => d.wrong)) {
    reasons.unshift({ lap: race.lap, type: 'trackSoon', kind: want, rainNow: wx.rain, rainNext: nextRain });
  }
  // 예보가 바뀌어 "버티기"가 "피트인"이 됨
  if (prevAdvice && !reasons.some((r) => r.type === 'trackSoon')
    && drivers.some((d) => d.pit && d.why === 'wrongTyre' && !d.pending && prevAdvice[d.driverId] === false)) {
    reasons.push({ lap: race.lap, type: 'radarChange', kind: want });
  }
  if (!reasons.length || !live) return null;
  return { lap: race.lap, reasons, drivers };
}
