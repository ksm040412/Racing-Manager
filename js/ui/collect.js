// 드라이버 모드 수집 탭 (5단계-10): 연봉(지갑)으로 수집품을 산다. 계산·조건은 sim/collect.js
// 레이스 성적에는 영향이 없고, 모은 개수·완성한 세트가 은퇴 코인과 명예의 전당에 들어간다.
import { el, box, button, confirmDialog, toast } from './dom.js';
import { formatWallet } from './format.js';
import { collectView } from '../sim/collect.js';

/** 수집품 칸 하나 */
function itemCard(ctx, it) {
  const card = box(`collect-item${it.owned ? ' collect-owned' : ''}${it.locked ? ' collect-locked' : ''}`,
    el('span', 'collect-icon', it.locked ? '🔒' : it.icon),
    el('span', 'collect-name', it.name),
    el('span', 'collect-price', formatWallet(it.price)));
  if (it.owned) card.appendChild(el('span', 'collect-state ok-text', '✓ 가짐'));
  else if (it.locked) card.appendChild(el('span', 'collect-state hint', `${it.need} 필요`));
  else {
    const buy = button('사기', async () => {
      const ok = await confirmDialog({
        title: `${it.icon} ${it.name}`,
        message: `${formatWallet(it.price)}를 써서 살까요? 되돌릴 수 없어요.`,
        confirmLabel: '사기',
      });
      if (ok && ctx.buyCollect(it.id)) {
        toast(`${it.icon} ${it.name}을(를) 샀어요!`);
        const y = window.scrollY;
        ctx.go(ctx.current);
        window.scrollTo(0, y);
      }
    }, it.canBuy ? 'primary' : 'ghost');
    buy.disabled = !it.canBuy;
    buy.classList.add('collect-buy');
    card.appendChild(buy);
  }
  return card;
}

/** 수집 요약 한 줄 (커리어 요약·명예의 전당용): "수집품 12 / 24 · 완성 세트 2 (자동차, 시계)" */
export function collectLine(world, pd) {
  const v = collectView(world, pd);
  const done = v.sets.filter((s) => s.done).map((s) => s.name);
  return `수집품 ${v.count} / ${v.total} · 완성 세트 ${done.length}${done.length ? ` (${done.join(', ')})` : ''}`;
}

/** 가진 수집품 그림 줄 (커리어 요약용) */
export function collectShelf(world, pd) {
  const v = collectView(world, pd);
  const owned = v.sets.flatMap((s) => s.items.filter((x) => x.owned));
  return box('collect-shelf', ...owned.map((x) => {
    const s = el('span', 'collect-shelf-item', x.icon);
    s.title = x.name;
    s.setAttribute('aria-label', x.name);
    return s;
  }));
}

export function renderCollect(ctx) {
  const world = ctx.baseWorld;
  const pd = ctx.save.playerDriver;
  const v = collectView(world, pd);
  const k = world.driverMode.legacy.coins;
  const root = el('div', 'screen collect');
  root.append(
    box('screen-header', el('h1', 'screen-title', '수집')),
    box('panel collect-wallet',
      box('collect-wallet-row',
        box('collect-wallet-num', el('span', 'meta-label', '지갑'), el('span', 'drv-big', formatWallet(v.money))),
        box('collect-wallet-num', el('span', 'meta-label', '모은 수집품'), el('span', 'drv-big', `${v.count} / ${v.total}`)),
        box('collect-wallet-num', el('span', 'meta-label', '완성 세트'), el('span', 'drv-big', `${v.setsDone} / ${v.sets.length}`))),
      el('p', 'hint', `레이스마다 연봉(연 ${formatWallet(pd.contract.salary)})을 나눠 받아요. 수집품은 레이스 성적에 영향이 없어요. 은퇴하면 수집품 1개에 ${k.item}코인, 세트를 완성하면 세트마다 ${k.set}코인을 더 받고, 명예의 전당에도 남아요.`)),
  );
  for (const s of v.sets) {
    const owned = s.items.filter((x) => x.owned).length;
    root.appendChild(box(`panel collect-set${s.done ? ' collect-set-done' : ''}`,
      box('collect-set-head', el('h2', 'panel-title', `${s.icon} ${s.name}`), el('span', s.done ? 'ok-text' : 'hint', s.done ? '✓ 세트 완성' : `${owned} / ${s.items.length}`)),
      box('collect-grid', ...s.items.map((it) => itemCard(ctx, it)))));
  }
  return root;
}
