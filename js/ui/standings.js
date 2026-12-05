// 순위 탭: 드라이버 순위 / 컨스트럭터 순위. 내 팀 강조.
import { el, box, setChildren } from './dom.js';
import { teamById, driverById } from './format.js';
import { teamTag } from './widgets.js';
import { seasonStandings } from '../sim/season.js';

export function renderStandings(ctx) {
  const { world, save } = ctx;
  const standings = seasonStandings(world, save);
  const root = box('screen');
  root.appendChild(el('h1', 'screen-title', `${save.seasonYear} 순위`));
  root.appendChild(el('p', 'hint', save.results.length
    ? `${save.results.length}/${world.circuits.length}라운드 결과까지 반영했어요.`
    : '아직 끝난 레이스가 없어요. 레이스가 끝나면 순위가 바뀌어요.'));

  const tabs = box('seg sub-tabs');
  tabs.setAttribute('role', 'tablist');
  const body = el('div');
  const options = [['drivers', '드라이버'], ['constructors', '컨스트럭터']];
  const btns = {};
  const show = (id) => {
    ctx.standingsTab = id;
    for (const [key] of options) {
      btns[key].className = `seg-btn${key === id ? ' seg-on' : ''}`;
      btns[key].setAttribute('aria-selected', key === id ? 'true' : 'false');
    }
    setChildren(body, id === 'drivers' ? driverTable(world, save, standings) : constructorTable(world, save, standings));
  };
  for (const [id, label] of options) {
    const b = el('button', 'seg-btn', label);
    b.type = 'button';
    b.setAttribute('role', 'tab');
    b.addEventListener('click', () => show(id));
    btns[id] = b;
    tabs.appendChild(b);
  }
  root.appendChild(tabs);
  root.appendChild(body);
  show(ctx.standingsTab === 'constructors' ? 'constructors' : 'drivers');
  return root;
}

function makeTable(headers) {
  const table = el('table', 'data-table standings-table');
  const thead = el('thead');
  const tr = el('tr');
  headers.forEach(([h, cls]) => tr.appendChild(el('th', cls || null, h)));
  thead.appendChild(tr);
  table.appendChild(thead);
  const tbody = el('tbody');
  table.appendChild(tbody);
  return { table, tbody };
}

function driverTable(world, save, standings) {
  const { table, tbody } = makeTable([['순위'], ['드라이버'], ['팀'], ['우승', 'num'], ['포디움', 'num'], ['포인트', 'num']]);
  for (const d of standings.drivers) {
    const t = teamById(world, d.teamId);
    const tr = el('tr', d.teamId === save.playerTeamId ? 'row-mine' : null);
    const pos = el('td', 'num pos-cell', String(d.position));
    pos.style.boxShadow = `inset 5px 0 0 ${t.color}`;
    tr.appendChild(pos);
    const name = el('td');
    name.appendChild(teamTag(t, driverById(world, d.driverId).name));
    tr.appendChild(name);
    tr.appendChild(el('td', 'dim', t.name));
    tr.appendChild(el('td', 'num', String(d.wins)));
    tr.appendChild(el('td', 'num', String(d.podiums)));
    tr.appendChild(el('td', 'num strong', String(d.points)));
    tbody.appendChild(tr);
  }
  return box('table-wrap', table);
}

function constructorTable(world, save, standings) {
  const { table, tbody } = makeTable([['순위'], ['팀'], ['드라이버'], ['우승', 'num'], ['포디움', 'num'], ['포인트', 'num']]);
  for (const c of standings.constructors) {
    const t = teamById(world, c.teamId);
    const tr = el('tr', c.teamId === save.playerTeamId ? 'row-mine' : null);
    const pos = el('td', 'num pos-cell', String(c.position));
    pos.style.boxShadow = `inset 5px 0 0 ${t.color}`;
    tr.appendChild(pos);
    const name = el('td');
    name.appendChild(teamTag(t));
    tr.appendChild(name);
    const ids = save.teams[c.teamId] ? save.teams[c.teamId].driverIds : t.driverIds;
    tr.appendChild(el('td', 'dim', ids.map((id) => driverById(world, id).name).join(', ')));
    tr.appendChild(el('td', 'num', String(c.wins)));
    tr.appendChild(el('td', 'num', String(c.podiums)));
    tr.appendChild(el('td', 'num strong', String(c.points)));
    tbody.appendChild(tr);
  }
  return box('table-wrap', table);
}
