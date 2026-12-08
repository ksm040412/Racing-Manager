// 타이어 전략 계산: 무난한 전략 추천, AI 팀 전략 고르기, 규정 검사.
// 화면(DOM)을 건드리지 않는다.

export const DRY_COMPOUNDS = ['soft', 'medium', 'hard'];

/** 마모(%)에 따른 랩타임 손해(초). 절벽 이후 급격히 커진다. */
export function wearPenalty(world, wear) {
  const m = world.tyres.model;
  let pen = (wear / 100) * m.wearPenaltyPer100;
  if (wear > m.cliffStart) pen += (wear - m.cliffStart) ** 2 * m.cliffFactor;
  return pen;
}

/** 드라이버 타이어 관리 능력에 따른 마모 배율 */
export function tyreManagementFactor(world, tyreManagement) {
  const t = world.balance.tyreManagement;
  return t.base - tyreManagement * t.perPoint;
}

/** 전략이 마른 노면 두 종류 컴파운드 규정을 지키는지 */
export function usesTwoDryCompounds(strategy) {
  const used = new Set([strategy.startTyre, ...strategy.stops.map((s) => s.tyre)]);
  return DRY_COMPOUNDS.filter((c) => used.has(c)).length >= 2;
}

/**
 * 전략 검사. 문제가 있으면 쉬운 말 문구 목록을 돌려준다 (없으면 빈 목록).
 * strategy: { startTyre, stops: [{ lap, tyre }] }
 */
export function checkStrategy(world, circuit, strategy) {
  const problems = [];
  const compounds = world.tyres.compounds;
  if (!compounds[strategy.startTyre]) problems.push('출발 타이어를 골라 주세요');
  let prev = 0;
  for (const stop of strategy.stops) {
    if (!compounds[stop.tyre]) problems.push(`${stop.lap}랩: 바꿀 타이어를 골라 주세요`);
    if (!Number.isInteger(stop.lap) || stop.lap < 1 || stop.lap >= circuit.laps) {
      problems.push(`피트 랩은 1~${circuit.laps - 1}랩 사이여야 해요 (${stop.lap})`);
    } else if (stop.lap <= prev) {
      problems.push('피트 랩은 앞 피트보다 뒤여야 해요');
    }
    prev = stop.lap;
  }
  if (!usesTwoDryCompounds(strategy)) {
    problems.push('마른 노면에서는 서로 다른 타이어(소프트/미디엄/하드)를 2종류 이상 써야 해요');
  }
  return problems;
}

/**
 * 전략을 고를 때 피트 한 번의 손해(초): 피트 손실 + 평균 정비 시간 + 자리 손해
 * (추월이 어려운 서킷일수록 피트에서 잃은 자리를 되찾기 어려워 피트를 적게 한다)
 */
export function stopCost(world, circuit) {
  const b = world.balance;
  return circuit.pitLossTime + (b.pitServiceMin + b.pitServiceMax) / 2 + trackPositionCost(world, circuit);
}
/** 추월이 어려운 서킷에서 피트 한 번에 더하는 자리 손해(초) */
export function trackPositionCost(world, circuit) {
  const tp = world.balance.trackPosition;
  return tp ? Math.max(0, circuit.overtakingDifficulty - tp.fromDifficulty) * tp.perPoint : 0;
}

/** 길이 n인 스틴트의 누적 손해 표: cost[n] = 그 타이어로 n랩 달렸을 때 손해 합 */
function stintCostTable(world, compound, laps, wearFactor, startWear = 0) {
  const c = world.tyres.compounds[compound];
  const cost = [0];
  let wear = startWear;
  for (let n = 1; n <= laps; n++) {
    cost[n] = cost[n - 1] + c.pace + wearPenalty(world, wear);
    wear += c.wearPerLap * wearFactor;
  }
  return cost;
}

function sequences() {
  const list = [];
  for (const a of DRY_COMPOUNDS) {
    for (const b of DRY_COMPOUNDS) {
      if (a !== b) list.push([a, b]);
      for (const c of DRY_COMPOUNDS) {
        if (new Set([a, b, c]).size >= 2) list.push([a, b, c]);
      }
    }
  }
  return list;
}

/**
 * 가능한 전략을 예상 손해가 적은 순서로 돌려준다 (앞에서 막히는 것 없이 혼자 달린다고 가정).
 * 1스톱과 2스톱만 계산한다.
 */
export function rankStrategies(world, circuit, wearFactor = 1) {
  const laps = circuit.laps;
  const pitCost = stopCost(world, circuit);
  const tables = {};
  for (const c of DRY_COMPOUNDS) tables[c] = stintCostTable(world, c, laps, wearFactor);
  const minStint = 5;

  const results = [];
  for (const seq of sequences()) {
    if (seq.length === 2) {
      let best = null;
      for (let p = minStint; p <= laps - minStint; p++) {
        const cost = tables[seq[0]][p] + tables[seq[1]][laps - p] + pitCost;
        if (!best || cost < best.cost) best = { cost, stops: [p] };
      }
      results.push({ seq, ...best });
    } else {
      let best = null;
      for (let p1 = minStint; p1 <= laps - 2 * minStint; p1++) {
        for (let p2 = p1 + minStint; p2 <= laps - minStint; p2++) {
          const cost =
            tables[seq[0]][p1] + tables[seq[1]][p2 - p1] + tables[seq[2]][laps - p2] + 2 * pitCost;
          if (!best || cost < best.cost) best = { cost, stops: [p1, p2] };
        }
      }
      results.push({ seq, ...best });
    }
  }
  results.sort((a, b) => a.cost - b.cost);
  return results.map((r) => ({
    cost: r.cost,
    strategy: {
      startTyre: r.seq[0],
      stops: r.stops.map((lap, i) => ({ lap, tyre: r.seq[i + 1] })),
    },
  }));
}

/**
 * 전략의 예상 손해(초, 혼자 달린다고 가정): 구간마다 타이어 속도·마모 손해 합 + 피트마다 stopCost. 작을수록 빠르다 (5단계-34 전략 제안)
 * strategy: { startTyre, stops: [{ lap, tyre }] } (랩 순서가 맞아야 한다)
 */
export function strategyCost(world, circuit, strategy, wearFactor = 1) {
  const laps = circuit.laps;
  const seq = [strategy.startTyre, ...strategy.stops.map((s) => s.tyre)];
  const ends = [...strategy.stops.map((s) => s.lap), laps];
  let cost = strategy.stops.length * stopCost(world, circuit);
  let from = 0;
  seq.forEach((tyre, i) => {
    const n = ends[i] - from;
    cost += stintCostTable(world, tyre, Math.max(0, n), wearFactor)[Math.max(0, n)];
    from = ends[i];
  });
  return cost;
}

/**
 * 타이어 순서(seq: 출발 타이어, 피트마다 끼울 타이어)가 정해졌을 때 가장 빠른 피트 랩들 (구간마다 minStint랩 이상).
 * 돌려주는 값: [피트 랩] (seq.length - 1개) 또는 랩이 모자라면 null
 */
export function bestStopLaps(world, circuit, seq, wearFactor = 1, minStint = 5) {
  const laps = circuit.laps;
  const k = seq.length;
  if (k * minStint > laps) return null;
  const tables = seq.map((c) => stintCostTable(world, c, laps, wearFactor));
  // best[i][e]: 앞 i+1개 구간을 e랩에서 끝낼 때 가장 적은 손해, from[i][e]: 그때 i번째 구간 시작 랩
  const best = [];
  const from = [];
  for (let i = 0; i < k; i++) {
    best.push(new Array(laps + 1).fill(Infinity));
    from.push(new Array(laps + 1).fill(-1));
    for (let e = (i + 1) * minStint; e <= laps - (k - 1 - i) * minStint; e++) {
      if (i === 0) { best[0][e] = tables[0][e]; from[0][e] = 0; continue; }
      for (let st = i * minStint; st <= e - minStint; st++) {
        const c = best[i - 1][st] + tables[i][e - st];
        if (c < best[i][e]) { best[i][e] = c; from[i][e] = st; }
      }
    }
  }
  const stops = [];
  let e = laps;
  for (let i = k - 1; i > 0; i--) {
    e = from[i][e];
    stops.unshift(e);
  }
  return stops;
}

/** 플레이어용 추천 전략: 이 드라이버에게 가장 무난한 계획 */
export function recommendStrategy(world, circuit, driver) {
  const factor = tyreManagementFactor(world, driver?.tyreManagement ?? 80);
  return rankStrategies(world, circuit, factor)[0].strategy;
}

/**
 * AI 전략 고르기: 상위 몇 개 중에서 무작위로 고르고, 피트 랩을 조금 흔든다.
 * ranked는 rankStrategies 결과 (레이스마다 한 번만 계산해서 같이 쓴다).
 */
export function pickAiStrategy(ranked, circuit, rng) {
  const top = ranked.slice(0, 4);
  const best = top[0].cost;
  // 예상 손해가 클수록 덜 고른다
  const weights = top.map((r) => Math.exp(-(r.cost - best) / 4));
  const chosen = rng.weightedPick(top, weights).strategy;
  const stops = [];
  let prev = 0;
  for (const s of chosen.stops) {
    let lap = s.lap + rng.int(-2, 2);
    lap = Math.max(prev + 3, Math.min(circuit.laps - 3, lap));
    stops.push({ lap, tyre: s.tyre });
    prev = lap;
  }
  return { startTyre: chosen.startTyre, stops };
}

/**
 * 마모(%) 단계: 'ok' 괜찮음 / 'worn' 절벽을 넘어 조금씩 느려짐 / 'over' 절벽 때문에 랩당 2초 넘게 느려짐 (약 88% 이상)
 */
export function wearLevel(world, wear) {
  const m = world.tyres.model;
  const cliffLoss = wear > m.cliffStart ? (wear - m.cliffStart) ** 2 * m.cliffFactor : 0;
  if (cliffLoss >= 2) return 'over';
  return wear > m.cliffStart ? 'worn' : 'ok';
}

/**
 * 전략을 구간(스틴트)별로 나눠 타이어 마모를 예상한다 (보통 페이스로 달린다고 가정).
 * level: 'ok' 괜찮음 / 'worn' 절벽을 넘어 끝 무렵 조금 느려짐 / 'over' 절벽 때문에 랩당 2초 넘게 느려짐 (마모 약 88% 이상)
 * 돌려주는 값: [{ tyre, fromLap, toLap, laps, endWear, level }]
 */
export function stintInfo(world, circuit, strategy, driver) {
  const factor = tyreManagementFactor(world, driver?.tyreManagement ?? 80);
  const marks = [0, ...strategy.stops.map((s) => s.lap), circuit.laps];
  const tyres = [strategy.startTyre, ...strategy.stops.map((s) => s.tyre)];
  return tyres.map((tyre, i) => {
    const laps = Math.max(0, marks[i + 1] - marks[i]);
    const per = world.tyres.compounds[tyre] ? world.tyres.compounds[tyre].wearPerLap : 0;
    const endWear = Math.round(per * factor * laps);
    return { tyre, fromLap: marks[i] + 1, toLap: marks[i + 1], laps, endWear, level: wearLevel(world, endWear) };
  });
}

/**
 * 피트를 하나 더 넣은 새 전략: 가장 긴 구간을 반으로 나누고, 그 구간과 다른 타이어를 고른다.
 * 피트가 이미 maxStops개면 그대로 돌려준다.
 */
export function withExtraStop(world, circuit, strategy, maxStops = 3) {
  if (strategy.stops.length >= maxStops) return strategy;
  const stints = stintInfo(world, circuit, strategy, null);
  let longest = 0;
  stints.forEach((s, i) => { if (s.laps > stints[longest].laps) longest = i; });
  const target = stints[longest];
  if (target.laps < 2) return strategy;
  const lap = target.fromLap - 1 + Math.floor(target.laps / 2);
  const tyre = target.tyre === 'hard' ? 'medium' : 'hard';
  const stops = strategy.stops.map((s) => ({ lap: s.lap, tyre: s.tyre }));
  stops.splice(longest, 0, { lap, tyre });
  return { startTyre: strategy.startTyre, stops };
}

/**
 * 레이스 도중 마른 타이어로 남은 랩을 달릴 계획 (비가 그쳐 마른 타이어로 돌아갈 때, AI용).
 * 노 스톱(한 타이어로 끝까지) 또는 1스톱 중 예상 손해가 가장 적은 것. 비 온 레이스라 타이어 2종류 규정은 따지지 않는다.
 * fromLap: 지금 끝나는 랩. 돌려주는 값: { startTyre, stops: [{ lap, tyre }] } (lap은 레이스 랩 번호)
 */
export function planDryFinish(world, circuit, fromLap, wearFactor = 1) {
  const n = circuit.laps - fromLap;
  const pitCost = stopCost(world, circuit);
  const tables = {};
  for (const c of DRY_COMPOUNDS) tables[c] = stintCostTable(world, c, Math.max(1, n), wearFactor);
  let best = null;
  for (const c of DRY_COMPOUNDS) {
    const cost = tables[c][Math.max(1, n)];
    if (!best || cost < best.cost) best = { cost, startTyre: c, stops: [] };
  }
  const minStint = 3;
  for (const a of DRY_COMPOUNDS) {
    for (const b of DRY_COMPOUNDS) {
      for (let p = minStint; p <= n - minStint; p++) {
        const cost = tables[a][p] + tables[b][n - p] + pitCost;
        if (cost < best.cost) best = { cost, startTyre: a, stops: [{ lap: fromLap + p, tyre: b }] };
      }
    }
  }
  return { startTyre: best.startTyre, stops: best.stops };
}

/** planFromTyre가 피하는 한 구간 예상 마모 (%). AI 비상 피트(88%)보다 낮게 */
const REPLAN_WEAR_LIMIT = 80;

/**
 * 레이스 도중 피트인하면서 끼운 타이어로 남은 랩을 달릴 계획 (드라이버 모드 피트 요청이 받아들여졌을 때, 5단계-9).
 * 노 스톱, 1스톱, 2스톱 중 예상 손해가 가장 적은 것. usedDry: 이번 피트까지 쓴 마른 타이어 목록
 * (서로 다른 마른 타이어 2종류 규정을 아직 못 채웠으면 남은 계획에서 채운다. null이면 규정 없음 = 비 온 레이스).
 * fromLap: 피트인한 랩. firstStop: { min, max } 첫 피트 랩 범위 (없으면 제한 없음).
 * 돌려주는 값: [{ lap, tyre }] (lap은 레이스 랩 번호). 남은 랩이 모자라 규정을 채울 수 없으면 null
 */
export function planFromTyre(world, circuit, fromLap, tyre, usedDry = null, wearFactor = 1, firstStop = null) {
  const best = bestFromTyre(world, circuit, fromLap, tyre, usedDry, wearFactor, 0, firstStop);
  return best ? best.stops : null;
}

/**
 * planFromTyre의 계산. startWear: 끼운 타이어의 지금 마모 (새 타이어면 0). 돌려주는 값: { cost 예상 손해(초), stops } 또는 null
 * 이미 쓰던 타이어(startWear > 0)면 첫 구간이 짧아도 된다 (곧 들어오는 계획).
 */
function bestFromTyre(world, circuit, fromLap, tyre, usedDry = null, wearFactor = 1, startWear = 0, firstStop = null) {
  const n = circuit.laps - fromLap;
  const legal = (...more) => !usedDry || new Set([...usedDry, tyre, ...more].filter((c) => DRY_COMPOUNDS.includes(c))).size >= 2;
  if (n <= 0) return legal() ? { cost: 0, stops: [] } : null;
  const pitCost = stopCost(world, circuit);
  const tables = {};
  for (const c of DRY_COMPOUNDS) tables[c] = stintCostTable(world, c, n, wearFactor);
  const first = startWear ? stintCostTable(world, tyre, n, wearFactor, startWear) : tables[tyre];
  // 레이스에서는 공격 페이스·더티에어로 계획보다 빨리 닳는다. 한 구간 예상 마모가 이 값을 넘지 않는 계획을 먼저 찾는다
  // (넘으면 팀이 비상 피트를 한 번 더 하게 된다). 그런 계획이 없으면 넘더라도 가장 나은 계획
  const fits = (c, laps, from = 0) => from + world.tyres.compounds[c].wearPerLap * wearFactor * laps <= REPLAN_WEAR_LIMIT;
  const minStint = 3;
  const minFirst = startWear ? 1 : minStint;
  const search = (strict) => {
    const inRange = (laps) => !firstStop || ((firstStop.min == null || fromLap + laps >= firstStop.min) && (firstStop.max == null || fromLap + laps <= firstStop.max));
    const okFirst = (laps) => inRange(laps) && (!strict || fits(tyre, laps, startWear));
    const ok = (c, laps) => !strict || fits(c, laps);
    let best = legal() && (!strict || fits(tyre, n, startWear)) ? { cost: first[n], stops: [] } : null;
    const better = (cost) => !best || cost < best.cost;
    for (const b of DRY_COMPOUNDS) {
      if (!legal(b)) continue;
      for (let p = minFirst; p <= n - minStint; p++) {
        if (!okFirst(p) || !ok(b, n - p)) continue;
        const cost = first[p] + tables[b][n - p] + pitCost;
        if (better(cost)) best = { cost, stops: [{ lap: fromLap + p, tyre: b }] };
      }
    }
    for (const b of DRY_COMPOUNDS) {
      for (const c of DRY_COMPOUNDS) {
        if (!legal(b, c)) continue;
        for (let p1 = minFirst; p1 <= n - 2 * minStint; p1++) {
          if (!okFirst(p1)) continue;
          for (let p2 = p1 + minStint; p2 <= n - minStint; p2++) {
            if (!ok(b, p2 - p1) || !ok(c, n - p2)) continue;
            const cost = first[p1] + tables[b][p2 - p1] + tables[c][n - p2] + 2 * pitCost;
            if (better(cost)) best = { cost, stops: [{ lap: fromLap + p1, tyre: b }, { lap: fromLap + p2, tyre: c }] };
          }
        }
      }
    }
    return best;
  };
  return search(true) || search(false);
}

/**
 * 마른 노면에서 지금(fromLap 끝에) 피트인하면 남은 레이스에서 아끼는 예상 시간 (초, 음수면 손해). 5단계-11 피트 요청 판단.
 * 그대로 달릴 때: 지금 타이어(마모 curWear)로 시작하는 가장 나은 남은 계획.
 * 지금 들어갈 때: pitNow(지금 피트 손실, 세이프티카면 싸다) + 새 타이어 newTyre로 시작하는 가장 나은 남은 계획.
 * usedDry: 지금까지 쓴 마른 타이어 (null이면 규정 없음). 계산할 수 없으면 null
 */
export function pitNowGain(world, circuit, fromLap, curTyre, curWear, newTyre, usedDry, wearFactor, pitNow) {
  const stay = bestFromTyre(world, circuit, fromLap, curTyre, usedDry, wearFactor, curWear);
  const go = bestFromTyre(world, circuit, fromLap, newTyre, usedDry, wearFactor);
  if (!stay || !go) return null;
  return stay.cost - (go.cost + pitNow);
}
