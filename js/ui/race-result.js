// 레이스 결과(간단한 목록). 진행 화면과 자세한 결과 화면은 다음 작업에서 만든다.
import { el, box, button } from './dom.js';
import { teamById, driverById, formatTime } from './format.js';
import { teamTag, tyreTag } from './widgets.js';
import { raceSummary } from '../sim/season.js';

export function renderRaceResult(ctx) {
  const { world, save } = ctx;
  const { result, round } = ctx.lastRace;
  const circuit = world.circuits.find((c) => c.id === result.circuitId);
  const summary = raceSummary(world, result, save.playerTeamId);

  const root = box('screen');
  root.appendChild(box('screen-header', box('header-text',
    el('p', 'header-sub', `라운드 ${round}/${world.circuits.length} · 결승 결과`),
    el('h1', 'screen-title', circuit.name))));

  // 내 팀 요약
  const mine = box('panel result-mine');
  mine.style.setProperty('--team', teamById(world, save.playerTeamId).color);
  mine.appendChild(el('h2', 'panel-title', `내 팀 +${summary.teamPoints}점`));
  summary.mine.forEach((row) => {
    const d = driverById(world, row.driverId);
    const place = row.status === 'dsq' ? '실격 (타이어 규정 위반)' : `${row.position}위 (${row.gridPosition}번째 출발)`;
    mine.appendChild(box('mini-row', teamTag(teamById(world, row.teamId), d.name), el('span', 'mini-value', `${place} · +${row.points}점`)));
  });
  root.appendChild(mine);

  // 전체 결과 목록
  const table = el('table', 'data-table');
  const thead = el('thead');
  const head = el('tr');
  ['순위', '드라이버', '팀', '간격', '타이어', '점수'].forEach((h) => head.appendChild(el('th', null, h)));
  thead.appendChild(head);
  table.appendChild(thead);
  const tbody = el('tbody');
  summary.rows.forEach((row) => {
    const t = teamById(world, row.teamId);
    const tr = el('tr', row.teamId === save.playerTeamId ? 'row-mine' : null);
    tr.appendChild(el('td', 'num', row.status === 'dsq' ? '실격' : String(row.position)));
    const name = el('td');
    name.appendChild(teamTag(t, driverById(world, row.driverId).name));
    tr.appendChild(name);
    tr.appendChild(el('td', 'dim', t.name));
    let gap = '-';
    if (row.status === 'finished') gap = row.position === 1 ? formatTime(row.totalTime) : `+${row.gap.toFixed(1)}초`;
    tr.appendChild(el('td', 'num', gap));
    const tyres = el('td');
    const wrap = el('span', 'tyres');
    row.compoundsUsed.forEach((c) => wrap.appendChild(tyreTag(world, c)));
    tyres.appendChild(wrap);
    tr.appendChild(tyres);
    tr.appendChild(el('td', 'num', row.points ? `+${row.points}` : '0'));
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  root.appendChild(box('table-wrap', table));

  if (result.fastestLap) {
    const fl = result.fastestLap;
    root.appendChild(el('p', 'hint', `가장 빠른 랩: ${driverById(world, fl.driverId).name} ${formatTime(fl.time)} (${fl.lap}랩)`));
  }
  root.appendChild(el('p', 'hint', '결과는 자동으로 저장됐어요.'));

  const next = button('홈으로', () => ctx.go('home'), 'primary');
  next.classList.add('btn-big');
  root.appendChild(box('row', next));
  return root;
}
