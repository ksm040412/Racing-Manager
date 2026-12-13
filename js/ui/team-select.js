// 팀 선택 화면: 팀 카드를 누르면 확인 후 새 게임 시작
import { el, box, button, confirmDialog } from './dom.js';
import { teamCarImage } from './widgets.js';
import { TIER_LABEL, CAR_STATS, formatMoney, teamView } from './format.js';

function statBar(label, value, color) {
  const fill = el('span', 'bar-fill');
  fill.style.width = `${Math.max(0, Math.min(100, value))}%`;
  fill.style.background = color;
  return box('stat-row', el('span', 'stat-label', label), box('bar', fill), el('span', 'stat-value', String(value)));
}

function teamCard(ctx, team) {
  const card = el('button', 'team-card');
  card.type = 'button';
  card.style.setProperty('--team', team.color);

  const head = box(
    'team-card-head',
    el('span', 'team-card-name', team.name),
    el('span', `tier-badge tier-${team.tier}`, TIER_LABEL[team.tier]),
  );
  const drivers = box('team-card-drivers', ...team.drivers.map((d) => el('span', null, d.name)));
  const stats = box('team-card-stats', ...CAR_STATS.map(([key, label]) => statBar(label, team.car[key], team.color)));
  const meta = box(
    'team-card-meta',
    box('meta-item', el('span', 'meta-label', '예산'), el('span', 'meta-value', formatMoney(team.budget))),
    box('meta-item', el('span', 'meta-label', '이사회 목표'), el('span', 'meta-value', team.boardGoal.text)),
  );
  card.append(head, teamCarImage(team), drivers, stats, meta);

  card.addEventListener('click', async () => {
    const overwrite = ctx.save ? '\n\n지금 저장된 게임은 지워져요.' : '';
    const ok = await confirmDialog({
      title: `${team.name}로 시작할까요?`,
      message: `드라이버: ${team.drivers.map((d) => d.name).join(', ')}\n이사회 목표: ${team.boardGoal.text}${overwrite}`,
      confirmLabel: '이 팀으로 시작',
    });
    if (ok) ctx.startNewGame(team.id);
  });
  return card;
}

export function renderTeamSelect(ctx) {
  const root = el('div', 'screen');
  const header = box(
    'screen-header',
    button('← 뒤로', () => ctx.go('modeSelect'), 'ghost'),
    el('h1', 'screen-title', '팀 선택'),
  );
  const teams = ctx.baseWorld.teams.map((t) => teamView(ctx.baseWorld, null, t.id));
  const grid = box('team-grid', ...teams.map((t) => teamCard(ctx, t)));
  root.append(header, el('p', 'hint', '맡을 팀을 고르세요. 강팀은 우승을, 하위권은 포인트를 노려요.'), grid);
  return root;
}
