// 새 게임 모드 고르기 화면 (감독 모드 / 드라이버 모드)
import { el, box, button } from './dom.js';

function modeCard(title, badge, lines, color, onPick) {
  const card = el('button', 'team-card mode-card');
  card.type = 'button';
  card.style.setProperty('--team', color);
  const head = box('team-card-head', el('span', 'team-card-name', title));
  if (badge) head.appendChild(el('span', 'tier-badge', badge));
  card.append(head, ...lines.map((t) => el('p', 'mode-card-line', t)));
  if (onPick) card.addEventListener('click', onPick);
  else {
    card.disabled = true; // 점검 중: 누를 수 없음
    card.classList.add('mode-card-off');
  }
  return card;
}

export function renderModeSelect(ctx) {
  const root = el('div', 'screen');
  const header = box('screen-header', button('← 뒤로', () => ctx.go('title'), 'ghost'), el('h1', 'screen-title', '모드 고르기'));
  const grid = box(
    'team-grid mode-grid',
    ctx.managerClosed
      ? modeCard('감독 모드', '점검 중', [
        '지금 손보는 중이라 잠시 플레이할 수 없어요.',
        '점검이 끝나면 다시 열려요.',
      ], '#777', null)
      : modeCard('감독 모드', null, [
        '팀 하나를 맡아 레이스 전략, 차량 개발, 드라이버 계약을 결정해요.',
        '지금까지 하던 게임이에요.',
      ], 'var(--accent)', () => ctx.go('teamSelect')),
    modeCard('드라이버 모드', '새로', [
      '신인 드라이버 한 명을 키워 은퇴까지 가는 선수 커리어예요.',
      '레이스에서는 내 드라이버에게만 지시하고, 팀 전략은 팀이 정해요.',
    ], 'var(--warn)', () => ctx.newDriver()),
  );
  const note = ctx.save ? el('p', 'warning-text', '새 게임을 시작하면 지금 저장된 게임은 지워져요.') : null;
  root.append(header, el('p', 'hint', '어떤 방식으로 플레이할지 골라 주세요.'), grid);
  if (note) root.appendChild(note);
  return root;
}
