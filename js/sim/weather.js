// 날씨: 레이스 전 예보, 레이스 중 비(랩별), 노면 젖음, 젖은 노면에서의 타이어 속도·마모.
// 화면(DOM)을 건드리지 않는다. 난수는 시드 기반(random.js)만 쓴다.
//
// 노면 젖음(wetness)은 0(완전히 마름) ~ 100(물이 고임).
// 마른 타이어(소프트·미디엄·하드)는 젖을수록 느려지고, 인터미디어트는 중간쯤, 웨트는 아주 젖었을 때 가장 빠르다.

import { createRng } from './random.js';

/** 비 세기: 0 없음, 1 약한 비, 2 강한 비 */
export const RAIN_NONE = 0;
export const RAIN_LIGHT = 1;
export const RAIN_HEAVY = 2;

function findCircuit(world, circuitId) {
  const circuit = world.circuits.find((c) => c.id === circuitId);
  if (!circuit) throw new Error(`없는 서킷: ${circuitId}`);
  return circuit;
}

/**
 * 레이스 날씨 계획: 예보와 랩별 비. 같은 시드·서킷이면 언제나 같다 (다른 계산의 난수와 섞이지 않게 따로 뽑는다).
 * 돌려주는 값: { chance, sky, rainByLap: [랩 1부터 0/1/2], startWetness }
 * sky: 'sunny' 맑음 / 'cloudy' 흐림 / 'rain' 비 예상
 */
export function weatherPlan(world, circuitId, seed) {
  const circuit = findCircuit(world, circuitId);
  const w = world.balance.weather;
  const laps = circuit.laps;
  const rng = createRng(`weather:${seed}:${circuitId}`);

  // 난수는 비가 오든 안 오든 같은 개수를 뽑는다
  const factor = rng.range(w.forecastMin, w.forecastMax);
  const chance = Math.min(w.maxChance, Math.round((circuit.rainChance || 0) * factor * 20) / 20);
  const rains = rng.next() < chance;
  const wetStart = rng.next() < w.wetStartShare;
  const startLap = rng.int(3, Math.max(3, laps - 8));
  const duration = rng.int(w.durationMin, Math.max(w.durationMin, Math.round(laps * w.durationMaxShare)));
  const heavy = rng.next() < w.heavyShare;
  const heavyLen = rng.int(2, Math.max(2, Math.floor(duration / 2)));
  const heavyOffset = rng.int(0, Math.max(0, duration - heavyLen));

  const rainByLap = new Array(laps).fill(RAIN_NONE);
  if (rains) {
    const first = wetStart ? 1 : startLap;
    for (let lap = first; lap < first + duration && lap <= laps; lap++) {
      const inHeavy = heavy && lap >= first + heavyOffset && lap < first + heavyOffset + heavyLen;
      rainByLap[lap - 1] = inHeavy ? RAIN_HEAVY : RAIN_LIGHT;
    }
  }
  const startWetness = rains && wetStart ? Math.round(rainTarget(world, rainByLap[0]) * w.wetStartFactor) : 0;
  return { chance, sky: skyFor(chance), rainByLap, startWetness };
}

/** 레이스 전 예보: { chance(0~1), sky } */
export function weatherForecast(world, circuitId, seed) {
  const plan = weatherPlan(world, circuitId, seed);
  return { chance: plan.chance, sky: plan.sky };
}

function skyFor(chance) {
  if (chance < 0.1) return 'sunny';
  if (chance < 0.35) return 'cloudy';
  return 'rain';
}

/** 비 세기별로 노면이 다가가는 젖음 정도 */
function rainTarget(world, rain) {
  const w = world.balance.weather;
  if (rain === RAIN_HEAVY) return w.heavyTarget;
  if (rain === RAIN_LIGHT) return w.lightTarget;
  return 0;
}

/** 한 랩이 지난 뒤 노면 젖음 */
export function nextWetness(world, wetness, rain) {
  const w = world.balance.weather;
  if (rain > 0) {
    const target = rainTarget(world, rain);
    // 목표보다 더 젖어 있으면(강한 비 → 약한 비) 천천히 마른다
    if (wetness > target) return Math.max(target, wetness - w.dryPerLap);
    return wetness + (target - wetness) * w.wetApproach;
  }
  return Math.max(0, wetness - w.dryPerLap);
}

/** 마른 노면용 타이어인지 */
export function isDryTyre(world, id) {
  const t = world.tyres.compounds[id];
  return !!(t && t.dry);
}

/** 이 노면에서 타이어의 랩타임 손해(초). 마른 노면 소프트 = 0 */
export function tyrePace(world, id, wetness) {
  const t = world.tyres.compounds[id];
  if (t.dry) return t.pace + wetness * world.balance.weather.dryTyreWetPenalty;
  const off = wetness < t.wetMin ? t.wetMin - wetness : wetness > t.wetMax ? wetness - t.wetMax : 0;
  return t.pace + off * t.offPacePerPoint;
}

/** 이 노면에서 타이어가 한 랩에 닳는 양(%) — 페이스 모드·드라이버 배율 적용 전 */
export function tyreWearRate(world, id, wetness) {
  const t = world.tyres.compounds[id];
  if (t.dry) return t.wearPerLap;
  // 젖은 노면용 타이어를 마른 노면에서 쓰면 빨리 닳는다
  const dryness = Math.max(0, t.wetMin - wetness);
  return t.wearPerLap * (1 + dryness * t.dryWearPerPoint);
}

/**
 * 이 노면에 맞는 타이어 종류: 'dry'(마른 타이어) / 'intermediate' / 'wet'.
 * 마른 타이어는 가장 빠른 소프트로 비교한다.
 */
export function conditionTyre(world, wetness) {
  const options = [
    ['dry', tyrePace(world, 'soft', wetness)],
    ['intermediate', tyrePace(world, 'intermediate', wetness)],
    ['wet', tyrePace(world, 'wet', wetness)],
  ];
  options.sort((a, b) => a[1] - b[1]);
  return options[0][0];
}

/** 타이어가 어느 종류인지 ('dry' / 'intermediate' / 'wet') */
export function tyreKind(world, id) {
  return isDryTyre(world, id) ? 'dry' : id;
}

/**
 * 기상 레이더 예보 (레이스 중). 비 계획(rainByLap)은 레이스 시작 때 정해져 있지만, 예보는 실제처럼 조금 틀린다:
 * 비가 시작·그치거나 세기가 바뀌는 시점마다 오차(±radarError랩)를 시드로 정해 두고, 그 시점이 가까워질수록 오차가 줄어든다
 * (radarExactLaps랩 앞부터는 정확). radarRange랩 앞까지만 보인다. 같은 레이스·같은 랩이면 언제나 같은 예보.
 * wx: race.weather, atLap: 지금까지 끝난 랩, seed: 레이스 시드
 * 돌려주는 값: {
 *   laps: [{ lap, rain, wetness, kind, within: 이 랩 예보가 틀릴 수 있는 랩 수 }] (atLap+1부터),
 *   rainChanges: [{ lap, from, to, within }] 비 변화 예보,
 *   trackChanges: [{ lap, kind, within }] 맞는 타이어 종류가 바뀌는 랩 예보 }
 */
export function radarForecast(world, wx, atLap, seed) {
  const w = world.balance.weather;
  const total = wx.rainByLap.length;
  // 비 변화 시점 (레이스 전체, 오차 난수는 시점 순서대로 늘 같은 개수)
  const edges = [];
  let prev = wx.wetStart ? wx.rainByLap[0] : RAIN_NONE;
  for (let lap = 1; lap <= total; lap++) {
    const r = wx.rainByLap[lap - 1] || RAIN_NONE;
    if (r !== prev) edges.push({ lap, from: prev, to: r });
    prev = r;
  }
  const rng = createRng(`radar:${seed}`);
  for (const e of edges) e.err = rng.int(-w.radarError, w.radarError);

  const spread = (d) => Math.max(0, Math.min(1, (d - w.radarExactLaps) / Math.max(1, w.radarFullErrorLaps - w.radarExactLaps)));
  const last = Math.min(total, atLap + w.radarRange);
  const seen = edges
    .filter((e) => e.lap > atLap)
    .map((e) => {
      const s = spread(e.lap - atLap);
      return { lap: Math.max(atLap + 1, e.lap + Math.round(e.err * s)), from: e.from, to: e.to, within: Math.round(w.radarError * s) };
    })
    .filter((e) => e.lap <= last);

  const laps = [];
  let wetness = wx.wetness;
  let kind = conditionTyre(world, wetness);
  const trackChanges = [];
  for (let lap = atLap + 1; lap <= last; lap++) {
    let rain = wx.rain;
    let within = 0;
    for (const e of seen) {
      if (e.lap <= lap) {
        rain = e.to;
        within = e.within;
      }
    }
    wetness = Math.round(nextWetness(world, wetness, rain) * 10) / 10;
    const k = conditionTyre(world, wetness);
    if (k !== kind) trackChanges.push({ lap, kind: k, within });
    kind = k;
    laps.push({ lap, rain, wetness, kind: k, within });
  }
  return { laps, rainChanges: seen, trackChanges };
}

/** 레이스 중 지금 날씨 (화면용): { rain, wetness, kind } */
export function weatherNow(world, race) {
  const wx = race.weather;
  return { rain: wx.rain, wetness: Math.round(wx.wetness), kind: conditionTyre(world, wx.wetness), wetRace: wx.wetRace };
}
