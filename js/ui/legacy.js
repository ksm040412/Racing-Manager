// 코인 강화 (5단계-7): 영구 강화 화면, 드라이버 만들기의 "이번만 강화" 칸, 커리어 요약의 코인 칸.
// 계산(코인, 값, 강화 효과)은 sim/legacy.js가 한다. 이 파일은 그리기와 입력만.
import { el, box, button, confirmDialog } from './dom.js';
import { loadLegacy } from '../state.js';
import { legacyBalance, legacyShop, legacyBonus, boostCost, LEGACY_INFO, LEGACY_KEYS } from '../sim/legacy.js';

/** 효과 글: "+5 포인트" */
export function effectText(key, amount) {
  const unit = LEGACY_INFO[key].unit;
  return `+${amount}${unit ? ` ${unit}` : ''}`;
}

/** 단계 점 (●●○○○) */
function levelDots(level, max) {
  const dots = el('span', 'legacy-dots', '●'.repeat(level) + '○'.repeat(Math.max(0, max - level)));
  dots.setAttribute('aria-label', `${max}단계 중 ${level}단계`);
  return dots;
}

/** 남은 코인 큰 숫자 */
export function coinBadge(amount, cls = '') {
  return box(`coin-badge ${cls}`.trim(), el('span', 'coin-icon'), el('span', 'coin-num', String(amount)), el('span', 'coin-unit', '코인'));
}

export function renderAcademy(ctx) {
  const world = ctx.baseWorld;
  const legacy = loadLegacy(world);
  const money = legacyBalance(world, legacy);
  const root = el('div', 'screen academy');
  root.append(
    box('screen-header', button('← 뒤로', () => ctx.go(ctx.academyBack || 'title'), 'ghost'), el('h1', 'screen-title', '코인 강화')),
    el('p', 'hint', '드라이버가 은퇴하면 점수와 업적만큼 코인을 받아요. 영구 강화는 한 번 사면 앞으로 만드는 모든 드라이버에게 들어가요. 드라이버 한 명에게만 쓰는 "이번만 강화"는 드라이버 만들기 화면에서 골라요.'),
  );

  const wallet = box('panel legacy-wallet',
    coinBadge(money.balance, 'coin-badge-big'),
    el('p', 'hint', `지금까지 받은 코인 ${money.earned} (은퇴한 드라이버 ${money.careers}명) · 쓴 코인 ${money.spent}`),
    el('p', 'hint', `받는 코인 = 총점 + 챔피언 1번에 ${world.driverMode.legacy.coins.champion} + 우승 1번에 ${world.driverMode.legacy.coins.win} + 포디움 1번에 ${world.driverMode.legacy.coins.podium} + 수집품 1개에 ${world.driverMode.legacy.coins.item || 0} + 완성 세트 1개에 ${world.driverMode.legacy.coins.set || 0}`));
  root.appendChild(wallet);

  const list = box('panel');
  list.appendChild(el('h2', 'panel-title', '영구 강화'));
  for (const item of legacyShop(world, legacy)) {
    const now = item.level * item.step;
    const done = item.nextCost === null;
    const buy = button(done ? '끝까지 강화함' : `강화 · ${item.nextCost}코인`, async () => {
      const ok = await confirmDialog({
        title: `${item.label} 강화`,
        message: `${item.nextCost}코인을 써서 ${item.label}을(를) ${effectText(item.key, now + item.step)}로 올릴까요?\n앞으로 만드는 모든 드라이버에게 들어가요. 되돌릴 수 없어요.`,
        confirmLabel: '강화하기',
      });
      if (ok && ctx.buyUpgrade(item.key)) ctx.go('academy');
    }, done ? 'ghost' : 'primary');
    if (done || money.balance < item.nextCost) buy.disabled = true;
    list.appendChild(box('legacy-row',
      box('legacy-info',
        box('legacy-name-row', el('strong', null, item.label), levelDots(item.level, item.max)),
        el('span', 'hint', `${item.what} · 지금 ${effectText(item.key, now)} · 한 단계 ${effectText(item.key, item.step)}`)),
      buy));
  }
  root.appendChild(list);
  if (money.balance <= 0 && !money.careers) {
    root.appendChild(el('p', 'hint center', '아직 코인이 없어요. 드라이버 모드에서 선수를 키워 은퇴하면 코인을 받아요.'));
  }
  return root;
}

/**
 * 드라이버 만들기 화면의 "코인 강화" 칸. 영구 강화(보기만)와 이번만 강화(− / + 로 고른다).
 * draft.boost를 바꾸고 onChange()를 부른다.
 */
export function boostPanel(ctx, draft, onChange) {
  const world = ctx.baseWorld;
  const legacy = loadLegacy(world);
  const money = legacyBalance(world, legacy);
  const shop = legacyShop(world, legacy);
  const cost = boostCost(world, draft.boost);
  const panel = box('panel legacy-boost');
  panel.append(
    box('legacy-boost-head', el('h2', 'panel-title', '코인 강화'), coinBadge(money.balance - cost)),
    el('p', 'hint', `영구 강화는 자동으로 들어가요. "이번만"은 이 드라이버에게만 쓰는 코인이에요 (팀과 계약할 때 내요).${cost ? ` 이번만 ${cost}코인` : ''}`),
  );
  const permBonus = legacyBonus(world, legacy.p, null);
  for (const item of shop) {
    const lv = draft.boost[item.key];
    const value = el('span', 'legacy-boost-value', lv ? effectText(item.key, lv * item.step) : '0');
    const minus = button('−', () => { draft.boost = { ...draft.boost, [item.key]: lv - 1 }; onChange(); }, 'ghost');
    const plus = button('+', () => { draft.boost = { ...draft.boost, [item.key]: lv + 1 }; onChange(); }, 'ghost');
    minus.setAttribute('aria-label', `${item.label} 이번만 강화 내리기`);
    plus.setAttribute('aria-label', `${item.label} 이번만 강화 올리기 (${item.once.cost}코인)`);
    minus.disabled = lv <= 0;
    plus.disabled = lv >= item.once.max || money.balance - cost < item.once.cost;
    panel.appendChild(box('legacy-boost-row',
      box('legacy-info',
        el('strong', null, item.label),
        el('span', 'hint', `영구 ${permBonus[item.key] ? effectText(item.key, permBonus[item.key]) : '없음'} · 이번만 한 단계 ${effectText(item.key, item.step)} ${item.once.cost}코인 (${item.once.max}단계까지)`)),
      box('legacy-boost-controls', minus, value, plus)));
  }
  panel.appendChild(button('영구 강화 하러 가기', () => ctx.openAcademy('driverCreate'), 'ghost'));
  return panel;
}

/** 이번 드라이버가 받은 강화 글 (없으면 null): "처음 능력치 포인트 +10 · 잠재력 +2" */
export function bonusText(world, bonus) {
  if (!bonus) return null;
  const b = legacyBonus(world, bonus.p, bonus.b);
  const parts = LEGACY_KEYS.filter((k) => b[k]).map((k) => `${LEGACY_INFO[k].label} ${effectText(k, b[k])}`);
  return parts.length ? parts.join(' · ') : null;
}
