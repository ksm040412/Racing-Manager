// 새 게임 모드 고르기 화면 (감독 모드 / 드라이버 모드)과 드라이버 모드 "준비 중" 화면 (5단계-1)
import { el, box, button } from './dom.js';

function modeCard(title, badge, lines, color, onPick) {
  const card = el('button', 'team-card mode-card');
  card.type = 'button';
  card.style.setProperty('--team', color);
  const head = box('team-card-head', el('span', 'team-card-name', title));
  if (badge) head.appendChild(el('span', 'tier-badge', badge));
  card.append(head, ...lines.map((t) => el('p', 'mode-card-line', t)));
  card.addEventListener('click', onPick);
  return card;
}

export function renderModeSelect(ctx) {
  const root = el('div', 'screen');
  const header = box('screen-header', button('← 뒤로', () => ctx.go('title'), 'ghost'), el('h1', 'screen-title', '모드 고르기'));
  const grid = box(
    'team-grid mode-grid',
    modeCard('감독 모드', null, [
      '팀 하나를 맡아 레이스 전략, 차량 개발, 드라이버 계약을 결정해요.',
      '지금까지 하던 게임이에요.',
    ], 'var(--accent)', () => ctx.go('teamSelect')),
    modeCard('드라이버 모드', '준비 중', [
      '신인 드라이버 한 명을 키워 은퇴까지 가는 선수 커리어예요.',
      '레이스에서는 내 드라이버에게만 지시하고, 팀 전략은 팀이 정해요.',
    ], 'var(--text-dim)', () => ctx.go('driverSoon')),
  );
  const note = ctx.save ? el('p', 'warning-text', '새 게임을 시작하면 지금 저장된 게임은 지워져요.') : null;
  root.append(header, el('p', 'hint', '어떤 방식으로 플레이할지 골라 주세요.'), grid);
  if (note) root.appendChild(note);
  return root;
}

export function renderDriverSoon(ctx) {
  const root = el('div', 'screen');
  const header = box('screen-header', button('← 뒤로', () => ctx.go('modeSelect'), 'ghost'), el('h1', 'screen-title', '드라이버 모드'));
  const card = box(
    'panel',
    el('h2', 'panel-title', '준비 중이에요'),
    el('p', null, '드라이버 모드(선수 키우기)는 지금 만들고 있어요. 다음 업데이트를 기다려 주세요.'),
    el('p', 'hint', '만들 내용: 18세 신인 드라이버 만들기 → 팀 제안 고르기 → 레이스 주말마다 훈련 → 내 드라이버만 조작하는 레이스 → 시즌 평가 → 은퇴'),
  );
  root.append(header, card, box('mode-soon-actions', button('감독 모드로 시작하기', () => ctx.go('teamSelect'), 'primary'), button('타이틀로', () => ctx.go('title'), 'ghost')));
  return root;
}
