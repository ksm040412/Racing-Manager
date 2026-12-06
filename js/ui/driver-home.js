// 드라이버 모드 홈 (5단계-2 임시): 내 드라이버 이름, 팀, 능력치 막대, 계약. 레이스 주말은 다음 단계에서
import { el, box, button, setChildren } from './dom.js';
import { DRIVER_STAT_LABELS, formatMoney, starText } from './format.js';
import { playerDriverView } from '../sim/career.js';
import { saveCodeExport } from './save-code.js';

function statBar(label, value, color) {
  const fill = el('span', 'bar-fill');
  fill.style.width = `${Math.max(0, Math.min(100, value))}%`;
  fill.style.background = color;
  return box('stat-row drv-bar', el('span', 'stat-label', label), box('bar', fill), el('span', 'stat-value', String(value)));
}

export function renderDriverHome(ctx) {
  const { driver, team, teammate, stars, rating } = playerDriverView(ctx.baseWorld, ctx.save);
  const root = el('div', 'screen driver-home');
  root.style.setProperty('--team', team.color);
  root.append(
    box('screen-header', button('← 타이틀', () => ctx.go('title'), 'ghost'), el('h1', 'screen-title', '내 드라이버')),
  );
  const hero = box('panel drv-hero');
  hero.append(
    el('div', 'drv-hero-name', driver.name),
    el('div', 'drv-hero-sub', `${driver.nationality} · ${driver.age}세 · ${ctx.save.seasonYear} 시즌`),
    box('drv-hero-team', el('span', 'drv-team-dot'), el('span', null, team.name)),
    box('team-card-meta',
      box('meta-item', el('span', 'meta-label', '종합'), el('span', 'meta-value', String(rating))),
      box('meta-item', el('span', 'meta-label', '잠재력'), el('span', 'meta-value drv-stars-small', starText(stars))),
    ),
  );
  const statsPanel = box('panel', el('h2', 'panel-title', '능력치'), box('team-card-stats', ...DRIVER_STAT_LABELS.map(([k, label]) => statBar(label, driver.stats[k], team.color))));
  const c = driver.contract;
  const contract = box('panel', el('h2', 'panel-title', '계약'), box('team-card-meta',
    box('meta-item', el('span', 'meta-label', '연봉'), el('span', 'meta-value', `${formatMoney(c.salary)} / 시즌`)),
    box('meta-item', el('span', 'meta-label', '계약 기간'), el('span', 'meta-value', `${c.startYear}~${c.untilYear} (${c.years}시즌)`)),
    box('meta-item', el('span', 'meta-label', '팀 목표'), el('span', 'meta-value', c.goal.text)),
    box('meta-item', el('span', 'meta-label', '팀메이트'), el('span', 'meta-value', teammate ? teammate.name : '-')),
  ));
  const note = el('p', 'hint', '레이스 주말(훈련, 예선, 레이스)은 다음 업데이트에서 열려요.');
  const extra = el('div');
  const codeBtn = button('세이브 코드 만들기', () => {
    setChildren(extra, saveCodeExport(ctx.save));
    extra.scrollIntoView({ block: 'start' });
  }, 'ghost');
  root.append(hero, statsPanel, contract, note, box('drv-detail-actions', codeBtn), extra);
  return root;
}
