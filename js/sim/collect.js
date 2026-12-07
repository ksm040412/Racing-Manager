// 수집품 (5단계-10): 드라이버가 연봉으로 수집품을 산다. 레이스 성적에는 영향이 없고, 모은 개수·완성한 세트가
// 은퇴 코인과 명예의 전당에 들어간다. 화면(DOM)은 건드리지 않는다. 목록·값은 world.json driverMode.collect
//
// 세이브 (버전 12): playerDriver.money 지갑(M, 레이스마다 연봉 ÷ 레이스 수), playerDriver.items 산 수집품 id 목록

const NEED_LABEL = { wins: '우승', podiums: '포디움', championships: '드라이버 챔피언' };
const round3 = (x) => Math.round(x * 1000) / 1000;

/** 모든 수집품 [{ ...item, set: 세트 id }] */
export function allItems(world) {
  return world.driverMode.collect.sets.flatMap((s) => s.items.map((it) => ({ ...it, set: s.id })));
}

/** 지금까지 이룬 것 (지난 시즌 기록 + 이번 시즌 레이스): { wins, podiums, championships } */
export function careerTally(pd) {
  const h = pd.history || [];
  const sum = (k) => h.reduce((t, x) => t + (x[k] || 0), 0);
  const recs = pd.records || [];
  return {
    wins: sum('w') + recs.filter((r) => r.p === 1).length,
    podiums: sum('pd') + recs.filter((r) => r.p !== null && r.p <= 3).length,
    championships: sum('ch'),
  };
}

/** 살 조건 글 ("우승 1번 필요"), 조건이 없으면 null */
export function needText(item) {
  if (!item.need) return null;
  return Object.entries(item.need).map(([k, n]) => `${NEED_LABEL[k] || k} ${n}번`).join(' · ');
}

function needMet(item, tally) {
  return !item.need || Object.entries(item.need).every(([k, n]) => (tally[k] || 0) >= n);
}

/**
 * 수집 화면용: { money, sets: [{ id, name, icon, done, items: [{ id, name, icon, price, owned, locked, need, canBuy }] }],
 *   count 모은 수, total 전체 수, setsDone 완성한 세트 수 }
 */
export function collectView(world, pd) {
  const owned = new Set(pd.items || []);
  const tally = careerTally(pd);
  const money = pd.money || 0;
  const sets = world.driverMode.collect.sets.map((s) => {
    const items = s.items.map((it) => {
      const has = owned.has(it.id);
      const locked = !has && !needMet(it, tally);
      return { ...it, owned: has, locked, need: needText(it), canBuy: !has && !locked && money >= it.price - 1e-9 && !pd.retired };
    });
    return { id: s.id, name: s.name, icon: s.icon, items, done: items.every((x) => x.owned) };
  });
  const all = sets.flatMap((s) => s.items);
  return { money, sets, count: all.filter((x) => x.owned).length, total: all.length, setsDone: sets.filter((s) => s.done).length };
}

/** 모은 개수와 완성한 세트 (명예의 전당·코인용): { count, total, setsDone, setNames } */
export function collectStats(world, pd) {
  const v = collectView(world, pd);
  return { count: v.count, total: v.total, setsDone: v.setsDone, setNames: v.sets.filter((s) => s.done).map((s) => s.name) };
}

/** 수집품 하나 사기. pd를 바꾼다. 못 사면 쉬운 말 오류 */
export function buyItem(world, pd, id) {
  if (pd.retired) throw new Error('은퇴한 드라이버예요');
  const item = allItems(world).find((x) => x.id === id);
  if (!item) throw new Error('없는 수집품이에요');
  if ((pd.items || []).includes(id)) throw new Error('이미 가진 수집품이에요');
  if (!needMet(item, careerTally(pd))) throw new Error(`아직 살 수 없어요 (${needText(item)} 필요)`);
  if ((pd.money || 0) < item.price - 1e-9) throw new Error('돈이 모자라요');
  pd.money = Math.max(0, round3(pd.money - item.price));
  pd.items = [...(pd.items || []), id];
  return item;
}

/** 세이브 검사: 수집품 id 목록이 올바른지 */
export function validItems(world, items) {
  if (!Array.isArray(items)) return false;
  const ids = new Set(allItems(world).map((x) => x.id));
  return items.every((x) => ids.has(x)) && new Set(items).size === items.length;
}
