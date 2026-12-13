// 드라이버 모드 팀 탭 (5단계-4): 내 팀 차량, 나 vs 팀메이트 능력치, 경험치·훈련 포인트·신뢰도, 계약, 세이브 코드
import { el, box, button, setChildren, toast } from './dom.js';
import { DRIVER_STAT_LABELS, CAR_STATS, formatMoney, teamView } from './format.js';
import { playerDriverView, driverRating, choosePerk } from '../sim/career.js';
import { saveCodeExport } from './save-code.js';
import { meterBar, growthSummary } from './driver-parts.js';
import { perkDefs, PERK_IDS } from '../sim/perks.js';

export function renderDriverTeam(ctx) {
  const { driver, team, teammate, rating } = playerDriverView(ctx.baseWorld, ctx.save);
  const tv = teamView(ctx.world, ctx.save, team.id);
  const root = el('div', 'screen driver-team');
  root.style.setProperty('--team', team.color);

  const car = box('panel', el('h2', 'panel-title', `${team.name} 차량`),
    box('team-card-stats', ...CAR_STATS.map(([k, label]) => box('stat-row drv-bar', el('span', 'stat-label', label), meterBar(tv.car[k] / 100, team.color), el('span', 'stat-value', String(Math.round(tv.car[k] * 10) / 10))))));

  // 나 vs 팀메이트
  const vs = box('panel', el('h2', 'panel-title', '나 vs 팀메이트'));
  const table = el('table', 'data-table drv-vs');
  const head = el('tr');
  head.append(el('th', null, '능력치'), el('th', 'num', driver.name), el('th', 'num', teammate ? teammate.name : '-'));
  table.appendChild(head);
  const row = (label, a, b) => {
    const tr = el('tr');
    tr.append(el('td', null, label), el('td', `num${a > b ? ' drv-better' : ''}`, String(a)), el('td', `num${b > a ? ' drv-better' : ''}`, b === null ? '-' : String(b)));
    table.appendChild(tr);
  };
  for (const [k, label] of DRIVER_STAT_LABELS) row(label, driver.stats[k], teammate ? teammate[k] : null);
  row('종합', rating, teammate ? driverRating(teammate) : null);
  // 특기 (5단계-40)
  const defs = perkDefs(ctx.baseWorld);
  const tags = (list) => {
    const td = el('td', 'num');
    const ids = (list || []).filter((id) => defs[id]);
    if (!ids.length) td.textContent = '없음';
    for (const id of ids) td.appendChild(el('span', 'perk-tag', defs[id].name));
    return td;
  };
  const perkRow = el('tr');
  perkRow.append(el('td', null, '특기'), tags(driver.perks), teammate ? tags(teammate.perks) : el('td', 'num', '-'));
  table.appendChild(perkRow);
  const mine = (driver.perks || []).filter((id) => defs[id]).map((id) => `${defs[id].name}: ${defs[id].desc}`);
  vs.append(box('table-wrap', table), el('p', 'hint', '더 높은 쪽이 노란색이에요.'), ...mine.map((t) => el('p', 'hint', `내 특기 · ${t}`)));

  // 특기가 생기기 전에 만든 드라이버: 한 번 고른다
  let pickPerk = null;
  if (!(driver.perks || []).length && !driver.retired) {
    const grid = box('perk-grid');
    grid.setAttribute('role', 'group');
    grid.setAttribute('aria-label', '특기 고르기');
    for (const id of PERK_IDS) {
      if (!defs[id]) continue;
      const b = el('button', 'seg-btn perk-btn');
      b.type = 'button';
      b.append(el('span', 'perk-name', defs[id].name), el('span', 'perk-desc', defs[id].desc));
      b.addEventListener('click', () => {
        try { choosePerk(ctx.baseWorld, ctx.save, id); } catch (err) { toast(err.message); return; }
        ctx.commit(ctx.save);
        toast(`특기 "${defs[id].name}"를 골랐어요`);
        ctx.go('driverTeam');
      });
      grid.appendChild(b);
    }
    pickPerk = box('panel', el('h2', 'panel-title', '특기 고르기 (새 기능)'), el('p', 'hint', '드라이버마다 특기가 생겼어요. 내 드라이버의 특기를 하나 골라 주세요. 한 번 고르면 바꿀 수 없어요.'), grid);
  }

  const growth = box('panel', el('h2', 'panel-title', '성장과 신뢰도'), growthSummary(ctx.baseWorld, driver),
    el('p', 'hint', '팀 신뢰도는 팀메이트보다 앞서면 오르고, 뒤처지거나 사고·실수를 하면 내려가요. 시즌 목표를 이루면 크게 올라요. 높을수록 피트 요청과 출발 타이어 희망을 잘 들어줘요.'));
  const train = button('훈련하러 가기 →', () => ctx.go('driverTraining'), 'ghost');
  train.classList.add('drv-next');
  growth.appendChild(train);

  const c = driver.contract;
  const contract = box('panel', el('h2', 'panel-title', '계약'), box('team-card-meta',
    box('meta-item', el('span', 'meta-label', '연봉'), el('span', 'meta-value', `${formatMoney(c.salary)} / 시즌`)),
    box('meta-item', el('span', 'meta-label', '계약 기간'), el('span', 'meta-value', `${c.startYear}~${c.untilYear} (${c.years}시즌)`)),
    box('meta-item', el('span', 'meta-label', '계약 때 팀 목표'), el('span', 'meta-value', c.goal.text)),
    box('meta-item', el('span', 'meta-label', '대우'), el('span', 'meta-value', c.lead ? '⭐ 1번 드라이버 (팀 오더 양보 없음)' : '보통')),
  ), el('p', 'hint', '계약이 끝나는 시즌에 받은 제안마다 한 번씩 연봉 협상을 할 수 있어요.'));
  const extra = el('div');
  const codeBtn = button('세이브 코드 만들기', () => {
    setChildren(extra, saveCodeExport(ctx.save, ctx.baseWorld));
    extra.scrollIntoView({ block: 'start' });
  }, 'ghost');
  root.append(...(pickPerk ? [pickPerk] : []), car, vs, growth, contract, box('drv-detail-actions', codeBtn), extra);
  return root;
}
