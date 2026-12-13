// 감독 모드 점검 중 화면 (개발자 요청 2026-12): 감독 모드를 잠시 막는다. 저장된 감독 모드 게임은 지우지 않고 그대로 둔다
import { el, box, button } from './dom.js';

export function renderMaintenance(ctx) {
  const root = el('div', 'screen maintenance-screen');
  const hasManagerSave = !!(ctx.save && ctx.save.mode !== 'driver');
  const card = box('panel maintenance-card',
    el('h1', 'screen-title', '🔧 감독 모드 점검 중'),
    el('p', null, '감독 모드는 지금 손보는 중이라 잠시 플레이할 수 없어요.'),
    el('p', null, hasManagerSave
      ? '저장된 감독 모드 게임은 지우지 않고 그대로 남아 있어요. 점검이 끝나면 이어서 할 수 있어요.'
      : '드라이버 모드는 지금도 할 수 있어요.'),
  );
  const actions = box('drv-detail-actions', button('← 처음 화면', () => ctx.go('title'), hasManagerSave ? 'ghost' : 'primary'));
  if (hasManagerSave) actions.appendChild(button('세이브 코드 백업 (설정)', () => ctx.go('settings'), 'ghost'));
  card.appendChild(actions);
  root.appendChild(card);
  return root;
}
