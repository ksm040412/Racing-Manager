// 화면 틀: 위쪽 팀 막대 + 내용 + 아래쪽 탭 바 (레이스 화면은 틀 없이 전체 화면)
import { el, box, button } from './dom.js';
import { teamById } from './format.js';

export const TABS = [
  ['home', '홈'],
  ['standings', '순위'],
  ['team', '팀'],
  ['calendar', '캘린더'],
];

/** 드라이버 모드 탭 (5단계-4): [화면, 이름, 아이콘] */
export const DRIVER_TABS = [
  ['driverHome', '홈', 'home'],
  ['driverTraining', '훈련', 'standings'],
  ['driverTeam', '팀', 'team'],
  ['driverCollect', '수집', 'collect'],
  ['driverHall', '명예의 전당', 'hall'],
];

export function renderShell(ctx, activeTab, content) {
  const driverMode = ctx.save.mode === 'driver';
  const team = teamById(ctx.world, ctx.save.playerTeamId);
  const shell = el('div', 'shell');
  shell.style.setProperty('--team', team.color);

  const top = box(
    'topbar',
    box('topbar-team', el('span', 'topbar-dot'), el('span', 'topbar-name', team.name)),
    el('span', 'topbar-info', ctx.save.round >= ctx.world.circuits.length
      ? `${ctx.save.seasonYear} · 시즌 종료`
      : `${ctx.save.seasonYear} · R${ctx.save.round + 1}/${ctx.world.circuits.length}`),
    button('설정', () => ctx.go('settings'), 'ghost'),
  );

  const main = el('main', 'shell-content');
  main.appendChild(content);

  const nav = el('nav', 'tabbar');
  nav.setAttribute('aria-label', '메뉴');
  for (const [id, label, icon] of driverMode ? DRIVER_TABS : TABS) {
    const tab = el('button', `tab${id === activeTab ? ' tab-active' : ''}`);
    tab.type = 'button';
    tab.append(el('span', `tab-icon tab-icon-${icon || id}`), el('span', 'tab-label', label));
    if (id === activeTab) tab.setAttribute('aria-current', 'page');
    tab.addEventListener('click', () => ctx.go(id));
    nav.appendChild(tab);
  }

  shell.append(top, main, nav);
  return shell;
}
