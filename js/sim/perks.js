// 드라이버 특기 (5단계-40, 개발자 요청 2026-12)
// 드라이버마다 특기 0~2개. 그 상황(비, 예선, 출발 등)에서만 레이스 계산용 능력치를 조금 더한다. 능력치 자체는 바꾸지 않는다.
// 수치와 이름은 world.json의 perks에 있다. 화면(DOM)을 건드리지 않는다.

export const PERK_IDS = ['rain', 'tyre', 'quali', 'start', 'defend', 'late'];
export const MAX_PERKS = 2;

/** 특기 정의 { id: { name, desc, ... } } (world.json perks.list). 없으면 빈 것 */
export function perkDefs(world) {
  return (world.perks && world.perks.list) || {};
}

/** 특기 목록이 올바른지: 배열, 아는 특기만, 겹치지 않게, 최대 2개 */
export function validPerks(list) {
  return Array.isArray(list) && list.length <= MAX_PERKS && list.every((p) => PERK_IDS.includes(p)) && new Set(list).size === list.length;
}

/** 드라이버 특기 이름 목록 (화면용) */
export function perkNames(world, driver) {
  const defs = perkDefs(world);
  return ((driver && driver.perks) || []).filter((p) => defs[p]).map((p) => defs[p].name);
}

/**
 * 레이스·예선 계산용 드라이버: 특기가 그 상황에 맞으면 능력치를 더한 복사본 (특기가 없으면 그대로).
 * ctx: { wetness 노면 젖음 0~100, quali 예선이면 true }
 * 더하는 칸: speed, consistency, overtaking, defending, tyreManagement, startSkill(출발 실력), contactFactor(추월 충돌 배수)
 */
export function perked(world, driver, ctx = {}) {
  const list = driver && driver.perks;
  if (!list || !list.length) return driver;
  const defs = perkDefs(world);
  const out = { ...driver, startSkill: 0, contactFactor: 1 };
  const wetOn = (ctx.wetness || 0) >= ((world.perks && world.perks.wetFrom) ?? 30);
  for (const id of list) {
    const p = defs[id];
    if (!p) continue;
    if (id === 'rain' && wetOn) {
      out.speed += p.wetSpeed || 0;
      out.consistency += p.wetConsistency || 0;
    }
    if (id === 'tyre') out.tyreManagement += p.tyreManagement || 0;
    if (id === 'quali' && ctx.quali) out.speed += p.qualiSpeed || 0;
    if (id === 'start') out.startSkill += p.startSkill || 0;
    if (id === 'defend') out.defending += p.defending || 0;
    if (id === 'late') {
      out.overtaking += p.overtaking || 0;
      out.contactFactor *= p.contactFactor || 1;
    }
  }
  return out;
}

/** 특기를 넣은 드라이버 목록 (id → 드라이버) */
export function perkedMap(world, drivers, ctx) {
  const out = new Map();
  for (const [id, d] of drivers) out.set(id, perked(world, d, ctx));
  return out;
}
