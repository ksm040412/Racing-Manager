// 순위 탭: 드라이버 순위 / 컨스트럭터 순위 / 지난 시즌 기록. 내 팀 강조.
import { el, box, setChildren, button } from './dom.js';
import { teamById, driverById } from './format.js';
import { teamTag } from './widgets.js';
import { seasonStandings } from '../sim/season.js';

export function renderStandings(ctx) {
  const { world, save } = ctx;
  const standings = seasonStandings(world, save);
  const root = box('screen');
  const driverMode = save.mode === 'driver';
  if (driverMode) {
    // 드라이버 모드 (5단계-26): 홈에서 들어오니 돌아가는 버튼, 기록 탭은 없음 (커리어 기록은 명예의 전당)
    root.appendChild(box('screen-header', button('← 홈', () => ctx.go('driverHome'), 'ghost'),
      box('header-text', el('h1', 'screen-title', `${save.seasonYear} 순위`))));
  } else root.appendChild(el('h1', 'screen-title', `${save.seasonYear} 순위`));
  root.appendChild(el('p', 'hint', save.results.length
    ? `${save.results.length}/${world.circuits.length}라운드 결과까지 반영했어요.`
    : '아직 끝난 레이스가 없어요. 레이스가 끝나면 순위가 바뀌어요.'));

  const tabs = box('seg sub-tabs');
  tabs.setAttribute('role', 'tablist');
  const body = el('div');
  const options = [['drivers', '드라이버'], ['constructors', '컨스트럭터']];
  if (!driverMode) options.push(['history', '기록']);
  const btns = {};
  const show = (id) => {
    ctx.standingsTab = id;
    for (const [key] of options) {
      btns[key].className = `seg-btn${key === id ? ' seg-on' : ''}`;
      btns[key].setAttribute('aria-selected', key === id ? 'true' : 'false');
    }
    const table = id === 'drivers' ? driverTable(world, save, standings)
      : id === 'history' ? historyList(world, save) : constructorTable(world, save, standings);
    setChildren(body, table);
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
  show(options.some(([id]) => id === ctx.standingsTab) ? ctx.standingsTab : 'drivers');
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
  const { table, tbody } = makeTable([['순위'], ['드라이버'], ['팀', 'col-hide-narrow'], ['우승', 'num'], ['포디움', 'num'], ['포인트', 'num']]);
  for (const d of standings.drivers) {
    const t = teamById(world, d.teamId);
    // 드라이버 모드는 내 드라이버만, 감독 모드는 내 팀 두 명을 강조
    const mine = save.mode === 'driver' ? save.playerDriver && d.driverId === save.playerDriver.id : d.teamId === save.playerTeamId;
    const tr = el('tr', mine ? 'row-mine' : null);
    const pos = el('td', 'num pos-cell', String(d.position));
    pos.style.boxShadow = `inset 5px 0 0 ${t.color}`;
    tr.appendChild(pos);
    const name = el('td');
    name.appendChild(teamTag(t, driverById(world, d.driverId).name));
    tr.appendChild(name);
    tr.appendChild(el('td', 'dim col-hide-narrow', t.name));
    tr.appendChild(el('td', 'num', String(d.wins)));
    tr.appendChild(el('td', 'num', String(d.podiums)));
    tr.appendChild(el('td', 'num strong', String(d.points)));
    tbody.appendChild(tr);
  }
  return box('table-wrap', table);
}

function constructorTable(world, save, standings) {
  const { table, tbody } = makeTable([['순위'], ['팀'], ['드라이버', 'col-hide-narrow'], ['우승', 'num'], ['포디움', 'num'], ['포인트', 'num']]);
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
    tr.appendChild(el('td', 'dim col-hide-narrow', ids.map((id) => driverById(world, id).name).join(', ')));
    tr.appendChild(el('td', 'num', String(c.wins)));
    tr.appendChild(el('td', 'num', String(c.podiums)));
    tr.appendChild(el('td', 'num strong', String(c.points)));
    tbody.appendChild(tr);
  }
  return box('table-wrap', table);
}

/** 지난 시즌 기록 (최근 시즌부터) */
function historyList(world, save) {
  const list = save.history || [];
  if (!list.length) {
    return box('panel', el('p', 'hint', '아직 끝난 시즌이 없어요. 시즌을 마치고 "다음 시즌 시작"을 누르면 여기에 기록이 남아요.'));
  }
  const wrap = el('div', 'history-list');
  for (const h of [...list].reverse()) {
    const myTeam = teamById(world, h.m.tm || save.playerTeamId);
    const card = box('panel history-card');
    card.appendChild(box('card-head', el('span', null, `${h.y} 시즌`),
      el('span', h.m.g ? 'goal-ok-text' : 'goal-fail-text', h.m.g ? '✓ 목표 달성' : h.m.r === 'bad' ? '✗ 크게 못 채움(경고)' : '✗ 목표 실패')));
    const rows = el('div', 'mini-list');
    const champ = h.d[0];
    const cons = h.c[0];
    rows.appendChild(box('mini-row', el('span', 'mini-label', '드라이버 챔피언'),
      box('mini-value', teamTag(teamById(world, champ[1]), `${champ[0]} · ${champ[2]}점`))));
    rows.appendChild(box('mini-row', el('span', 'mini-label', '컨스트럭터 챔피언'),
      box('mini-value', teamTag(teamById(world, cons[0]), `${teamById(world, cons[0]).name} · ${cons[1]}점`))));
    rows.appendChild(box('mini-row mine', el('span', 'mini-label', `내 팀 ${myTeam.name} (${h.m.t})`),
      box('mini-value', teamTag(myTeam, `${h.m.p}위 · ${h.m.pts}점`))));
    for (const [name, pos, pts] of h.m.dr) {
      rows.appendChild(box('mini-row', el('span', 'mini-label', '내 드라이버'),
        el('span', 'mini-value', `${name} · ${pos ? `${pos}위` : '-'} · ${pts}점`)));
    }
    card.appendChild(rows);
    card.appendChild(el('p', 'mini-title', '드라이버 순위 상위 5'));
    const top = el('ol', 'history-top');
    h.d.forEach(([name, teamId, pts, wins], i) => {
      const li = el('li');
      li.appendChild(teamTag(teamById(world, teamId), `${i + 1}. ${name}`));
      li.appendChild(el('span', null, `${pts}점 · 우승 ${wins}`));
      top.appendChild(li);
    });
    card.appendChild(top);
    wrap.appendChild(card);
  }
  return wrap;
}
