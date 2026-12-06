// 드라이버 모드 홈: 다음 레이스와 "레이스 주말 시작", 드라이버·컨스트럭터 순위, 최근 결과 (5단계-3), 내 드라이버 이름·팀·능력치·계약 (5단계-2)
import { el, box, button, setChildren } from './dom.js';
import { DRIVER_STAT_LABELS, formatMoney, starText } from './format.js';
import { playerDriverView, driverSeasonView } from '../sim/career.js';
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
  // 시즌: 다음 레이스, 순위, 최근 결과
  const sv = driverSeasonView(ctx.world, ctx.save);
  const season = box('panel drv-season');
  if (sv.next) {
    const going = ctx.weekend && ctx.weekend.driverMode && ctx.weekend.round === sv.round;
    const start = button(going ? '레이스 주말 이어하기 →' : '레이스 주말 시작 →', () => ctx.openDriverWeekend(), 'primary');
    start.classList.add('drv-next');
    season.append(
      el('h2', 'panel-title', `다음 레이스 · ${sv.round} / ${sv.totalRounds} 라운드`),
      el('div', 'drv-hero-name', sv.next.name),
      el('p', 'drv-hero-sub', `${sv.next.laps}랩`),
      start,
    );
  } else {
    season.append(el('h2', 'panel-title', '시즌 끝'), el('p', null, `${ctx.save.seasonYear} 시즌 레이스를 모두 마쳤어요. 시즌 종료 평가는 다음 업데이트에서 열려요.`));
  }
  const raced = ctx.save.results.length > 0;
  const standings = box('panel', el('h2', 'panel-title', `${ctx.save.seasonYear} 시즌 순위`), box('team-card-meta',
    box('meta-item', el('span', 'meta-label', '드라이버 순위'), el('span', 'meta-value drv-rank', raced ? `${sv.driver.position}위 / ${sv.driver.of}명` : '-')),
    box('meta-item', el('span', 'meta-label', '내 포인트'), el('span', 'meta-value', `${sv.driver.points}점`)),
    box('meta-item', el('span', 'meta-label', `${team.name} 컨스트럭터`), el('span', 'meta-value drv-rank', raced ? `${sv.constructor.position}위 / ${sv.constructor.of}팀` : '-')),
    box('meta-item', el('span', 'meta-label', '팀 포인트'), el('span', 'meta-value', `${sv.constructor.points}점`)),
  ));
  const recent = box('panel', el('h2', 'panel-title', '최근 결과'));
  if (!sv.recent.length) recent.appendChild(el('p', 'hint', '아직 달린 레이스가 없어요.'));
  else {
    const list = el('ol', 'drv-recent');
    const place = (r) => (!r ? '-' : r.status === 'finished' ? `${r.position}위` : r.status === 'dsq' ? '실격' : '리타이어');
    for (const r of sv.recent) {
      const c = ctx.world.circuits.find((x) => x.id === r.circuitId);
      const li = el('li');
      li.append(
        el('span', null, `R${r.round} ${c.name}`),
        el('span', 'meta-value', `${place(r.me)}${r.me && r.me.points ? ` · ${r.me.points}점` : ''} · 팀메이트 ${place(r.mate)}`),
      );
      list.appendChild(li);
    }
    recent.appendChild(list);
  }
  const extra = el('div');
  const codeBtn = button('세이브 코드 만들기', () => {
    setChildren(extra, saveCodeExport(ctx.save));
    extra.scrollIntoView({ block: 'start' });
  }, 'ghost');
  root.append(season, standings, recent, hero, statsPanel, contract, box('drv-detail-actions', codeBtn), extra);
  return root;
}
