// 코인 강화 (5단계-7): 은퇴한 드라이버가 코인을 남기고, 코인으로 다음 드라이버를 강화한다.
// 화면(DOM)·브라우저 저장은 건드리지 않는다 (저장은 state.js loadLegacy·storeLegacy).
// 규칙 숫자는 world.json driverMode.legacy.
//
// 코인 기록 legacy = {
//   e: { 커리어 열쇠(명예의 전당 k): 받은 코인 },   같은 커리어는 한 번만 받는다
//   b: { 드라이버 시드: 이번만 강화에 쓴 코인 },     시작할 때 낸다
//   p: { points, maxStat, potential, reputation }  영구 강화 단계
// }
// 남은 코인 = 받은 코인 합 − 이번만 강화에 쓴 코인 합 − 영구 강화 값 합.
// 이렇게 "기록"으로 두면 세이브 코드로 다른 기기와 합쳐도 같은 코인을 두 번 받지 않는다.

export const LEGACY_KEYS = ['points', 'maxStat', 'potential', 'reputation'];

/** 강화 이름과 한 단계 효과 설명 */
export const LEGACY_INFO = {
  points: { label: '처음 능력치 포인트', unit: '포인트', what: '만들 때 나눌 포인트가 늘어나요' },
  maxStat: { label: '능력치 최댓값', unit: '', what: '만들 때 한 능력치에 줄 수 있는 최대가 올라가요' },
  potential: { label: '잠재력', unit: '', what: '능력치마다 성장 한도가 올라가요 (숨은 잠재력)' },
  reputation: { label: '처음 평판', unit: '', what: '시작 평판이 높아져 첫 팀 제안이 좋아져요' },
};

const rules = (world) => world.driverMode.legacy;
const zeroLevels = () => Object.fromEntries(LEGACY_KEYS.map((k) => [k, 0]));
const sumValues = (obj) => Object.values(obj).reduce((s, v) => s + v, 0);

/** 빈 코인 기록 */
export function emptyLegacy() {
  return { e: {}, b: {}, p: zeroLevels() };
}

/** 코인 기록이 올바른지 검사한다. 올바른 기록을 돌려주고, 망가졌으면 쉬운 말 오류 */
export function checkLegacy(world, raw) {
  const BAD = '코인 기록이 망가졌어요';
  const r = rules(world);
  if (!raw || typeof raw !== 'object') throw new Error(BAD);
  const map = (obj) => {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error(BAD);
    const keys = Object.keys(obj);
    if (keys.length > 5000) throw new Error(BAD);
    for (const k of keys) if (!k || k.length > 120 || !Number.isInteger(obj[k]) || obj[k] < 0 || obj[k] > 100000) throw new Error(BAD);
    return { ...obj };
  };
  const p = raw.p || {};
  if (!LEGACY_KEYS.every((k) => p[k] === undefined || (Number.isInteger(p[k]) && p[k] >= 0 && p[k] <= r.upgrades[k].perm.max))) throw new Error(BAD);
  return { e: map(raw.e || {}), b: map(raw.b || {}), p: Object.fromEntries(LEGACY_KEYS.map((k) => [k, p[k] || 0])) };
}

/** 아무것도 없는 기록인지 (세이브 코드에 넣을지 정할 때) */
export function isEmptyLegacy(legacy) {
  return !Object.keys(legacy.e).length && !Object.keys(legacy.b).length && LEGACY_KEYS.every((k) => !legacy.p[k]);
}

/** 커리어 하나가 남기는 코인. c: { s 총점, ch 챔피언, w 우승, p 포디움, cl 수집품 수, cs 완성 세트 수 (없으면 0) } */
export function careerCoins(world, c) {
  const k = rules(world).coins;
  return Math.floor(c.s * k.perScore + (c.ch || 0) * k.champion + (c.w || 0) * k.win + (c.p || 0) * k.podium +
    (c.cl || 0) * (k.item || 0) + (c.cs || 0) * (k.set || 0) + 1e-9);
}

/** 영구 강화 다음 단계 값 (이미 끝 단계면 null). level: 지금 단계 */
export function permNextCost(world, key, level) {
  const u = rules(world).upgrades[key].perm;
  if (level >= u.max) return null;
  return u.cost + u.costStep * level;
}

/** 영구 강화에 쓴 코인 합 */
export function permSpent(world, p) {
  let total = 0;
  for (const k of LEGACY_KEYS) {
    const u = rules(world).upgrades[k].perm;
    for (let n = 0; n < (p[k] || 0); n += 1) total += u.cost + u.costStep * n;
  }
  return total;
}

/** 이번만 강화 값 합. boost: { 강화: 단계 } */
export function boostCost(world, boost) {
  return LEGACY_KEYS.reduce((s, k) => s + (boost && boost[k] ? boost[k] * rules(world).upgrades[k].once.cost : 0), 0);
}

/** 이번만 강화 단계가 올바른 범위인지 */
export function validBoost(world, boost) {
  return !!boost && LEGACY_KEYS.every((k) => Number.isInteger(boost[k]) && boost[k] >= 0 && boost[k] <= rules(world).upgrades[k].once.max);
}

/** 코인 요약: { earned 받은 코인, spent 쓴 코인, balance 남은 코인, careers 코인을 받은 커리어 수 } */
export function legacyBalance(world, legacy) {
  const earned = sumValues(legacy.e);
  const spent = sumValues(legacy.b) + permSpent(world, legacy.p);
  return { earned, spent, balance: earned - spent, careers: Object.keys(legacy.e).length };
}

/** 영구 강화 한 단계 사기. 새 기록을 돌려준다 (코인이 모자라거나 끝 단계면 쉬운 말 오류) */
export function buyPerm(world, legacy, key) {
  if (!LEGACY_KEYS.includes(key)) throw new Error('없는 강화예요');
  const cost = permNextCost(world, key, legacy.p[key]);
  if (cost === null) throw new Error('이미 끝까지 강화했어요');
  if (legacyBalance(world, legacy).balance < cost) throw new Error(`코인이 모자라요 (${cost}코인 필요)`);
  return { ...legacy, p: { ...legacy.p, [key]: legacy.p[key] + 1 } };
}

/** 이번만 강화를 내고 새 기록을 돌려준다. seed: 새 드라이버 시드 (코인이 모자라면 쉬운 말 오류) */
export function payBoost(world, legacy, seed, boost) {
  if (!validBoost(world, boost)) throw new Error('이번만 강화 단계가 잘못됐어요');
  const cost = boostCost(world, boost);
  if (!cost) return legacy;
  if (legacyBalance(world, legacy).balance < cost) throw new Error(`코인이 모자라요 (${cost}코인 필요)`);
  return { ...legacy, b: { ...legacy.b, [seed]: (legacy.b[seed] || 0) + cost } };
}

/** 은퇴한 커리어들의 코인을 받는다 (이미 받은 커리어는 건너뛴다). items: [{ k, s, ch, w, p }]. 돌려주는 값: { legacy, added 새로 받은 코인 } */
export function awardCoins(world, legacy, items) {
  const e = { ...legacy.e };
  let added = 0;
  for (const it of items || []) {
    if (!it || !it.k || e[it.k] !== undefined) continue;
    e[it.k] = careerCoins(world, it);
    added += e[it.k];
  }
  return { legacy: added || Object.keys(e).length !== Object.keys(legacy.e).length ? { ...legacy, e } : legacy, added };
}

/** 두 기기의 기록을 합친다 (받은·쓴 기록은 모두, 영구 강화는 높은 단계) */
export function mergeLegacy(a, b) {
  const pick = (x, y) => {
    const out = { ...x };
    for (const [k, v] of Object.entries(y)) out[k] = Math.max(out[k] || 0, v);
    return out;
  };
  return { e: pick(a.e, b.e), b: pick(a.b, b.b), p: Object.fromEntries(LEGACY_KEYS.map((k) => [k, Math.max(a.p[k] || 0, b.p[k] || 0)])) };
}

/** 강화 효과 합: { points, maxStat, potential, reputation } (영구 + 이번만) */
export function legacyBonus(world, perm, boost) {
  const u = rules(world).upgrades;
  return Object.fromEntries(LEGACY_KEYS.map((k) => [k, ((perm && perm[k]) || 0) * u[k].step + ((boost && boost[k]) || 0) * u[k].step]));
}

/**
 * 강화를 넣은 세계: 드라이버 만들기 규칙(create·potential·start)만 바꾼 복사본.
 * 이 세계로 career.js의 만들기 함수(creationRules, rollTalent, createDriver …)를 부르면 강화가 들어간다.
 */
export function legacyWorld(world, perm, boost) {
  const b = legacyBonus(world, perm, boost);
  if (LEGACY_KEYS.every((k) => !b[k])) return world;
  const dm = world.driverMode;
  const max = Math.min(100, dm.create.max + b.maxStat);
  return {
    ...world,
    driverMode: {
      ...dm,
      create: { ...dm.create, max, total: Math.min(max * 5, dm.create.total + b.points) },
      potential: { ...dm.potential, headroomMin: dm.potential.headroomMin + b.potential, headroomMax: dm.potential.headroomMax + b.potential },
      start: { ...dm.start, reputation: Math.min(100, dm.start.reputation + b.reputation) },
    },
  };
}

/** 강화 화면용 목록: [{ key, label, what, step, level, max, nextCost, once: { max, cost } }] */
export function legacyShop(world, legacy) {
  const u = rules(world).upgrades;
  return LEGACY_KEYS.map((key) => ({
    key,
    ...LEGACY_INFO[key],
    step: u[key].step,
    level: legacy.p[key],
    max: u[key].perm.max,
    nextCost: permNextCost(world, key, legacy.p[key]),
    once: { max: u[key].once.max, cost: u[key].once.cost },
  }));
}

/** 이번만 강화 처음 값 (모두 0) */
export function emptyBoost() {
  return zeroLevels();
}
