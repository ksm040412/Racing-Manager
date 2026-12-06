// 레이스 주말 화면의 예선 부분: Q1 → Q2 → Q3 탈락식, 단계마다 내 드라이버에게 지시.
// 계산은 js/sim/qualifying.js 함수를 불러서 한다.
import { el, box, button } from './dom.js';
import { teamById, driverById, formatTime } from './format.js';
import { teamTag } from './widgets.js';
import {
  PUSH_MODES,
  currentSession,
  suggestQualiOrder,
  mistakeChance,
  runQualifyingSession,
  qualifyingGrid,
  setLapGame,
} from '../sim/qualifying.js';
import { qualiLapGame } from './quali-game.js';
import { lockSetup } from './setup-panel.js';

/** 예선 패널. redraw: 예선이 바뀌었을 때 화면 전체를 다시 그리는 함수 */
export function qualiPanel(ctx, circuit, team, redraw) {
  const { world } = ctx;
  const wk = ctx.weekend;
  const q = wk.quali;
  const cfg = world.balance.qualifying;
  const mineIds = new Set(team.drivers.map((d) => d.id));
  const panel = box('panel');

  panel.appendChild(el('h2', 'panel-title', `예선 (${cfg.sessions.map((s) => s.name).join(' → ')})`));
  panel.appendChild(stepChips(cfg, q));

  if (!q.sessions.length) {
    const total = world.teams.length * 2;
    const cut = cfg.sessions.filter((s) => s.advance > 0).map((s, i, list) => {
      const before = i === 0 ? total : list[i - 1].advance;
      return `${s.name}에서 ${before - s.advance}명`;
    });
    panel.appendChild(el('p', 'hint',
      `단계마다 느린 드라이버가 떨어져요(${cut.join(', ')}). 마지막 ${cfg.sessions[cfg.sessions.length - 1].name}에서 앞 ${cfg.sessions[cfg.sessions.length - 2].advance}자리를 정해요. ` +
      `새 소프트 타이어는 예선 전체에서 ${cfg.newSoftSets}세트뿐이라, 많이 달리면 뒤 단계에서 쓴 타이어(약 ${cfg.usedTyrePenalty}초 느림)로 달려야 해요.`));
  }

  // 끝난 단계 결과 (마지막 것만 펼쳐 둔다)
  q.sessions.forEach((s, i) => {
    const latest = i === q.sessions.length - 1;
    const details = el('details', 'quali-session');
    if (latest && !q.finished) details.open = true;
    const summary = el('summary', 'quali-summary-line');
    const mine = s.rows.filter((r) => mineIds.has(r.driverId))
      .map((r) => `${driverById(world, r.driverId).name} ${r.position}위${r.out ? '(탈락)' : ''}`);
    const game = s.lapGame === undefined ? '' : ` · 미니게임 ${s.lapGame <= 0 ? '−' : '+'}${Math.abs(s.lapGame).toFixed(2)}초`;
    summary.textContent = `${s.name} 결과 · ${mine.length ? mine.join(' · ') : '내 드라이버 없음'}${game}`;
    details.appendChild(summary);
    details.appendChild(sessionTable(world, s, mineIds));
    panel.appendChild(details);
  });

  if (!q.finished) {
    const sess = currentSession(world, q);
    wk.qualiOrders = wk.qualiOrders || {};
    const orderGrid = box('order-grid');
    for (const driver of team.drivers) {
      orderGrid.appendChild(orderCard(world, q, wk, driver, sess, redraw));
    }
    panel.appendChild(el('p', 'field-label', `${sess.name} 지시`));
    panel.appendChild(orderGrid);
    const run = () => {
      // 첫 단계를 시작할 때 차량 세팅을 잠그고 효과를 정한다 (세팅 미니게임이 꺼져 있으면 0)
      if (q.sessionIndex === 0) q.setupDelta = !ctx.settings || ctx.settings.setupGame !== false ? lockSetup(world, wk) : 0;
      const orders = {};
      for (const d of team.drivers) if (sess.entrants.includes(d.id)) orders[d.id] = wk.qualiOrders[d.id];
      runQualifyingSession(world, q, orders);
      wk.qualiOrders = {};
      if (q.finished) wk.grid = qualifyingGrid(q);
      redraw();
    };
    const go = button(`${sess.name} 시작`, () => {
      // 예선 마지막 랩 미니게임 (설정에서 켜져 있고, 이번 단계에 내 드라이버가 있으면)
      const mine = team.drivers.filter((d) => sess.entrants.includes(d.id));
      const on = !ctx.settings || ctx.settings.qualiGame !== false;
      if (!on || !mine.length) return run();
      qualiLapGame(world, circuit, { session: sess.name, names: mine.map((d) => d.name), color: team.color }, (grades) => {
        if (grades) setLapGame(world, q, grades);
        run();
      });
    }, 'primary');
    go.classList.add('btn-big');
    panel.appendChild(go);
    return panel;
  }

  // 예선 끝: 출발 순서
  const grid = wk.grid;
  const myPlaces = grid.map((g, i) => ({ g, i })).filter(({ g }) => mineIds.has(g.driverId))
    .map(({ g, i }) => `${driverById(world, g.driverId).name} ${i + 1}번째`);
  panel.appendChild(el('p', 'quali-summary', `출발 순서: ${myPlaces.join(' · ')}`));
  panel.appendChild(gridTable(world, grid, mineIds));
  return panel;
}

function stepChips(cfg, q) {
  const row = box('step-chips');
  cfg.sessions.forEach((s, i) => {
    let state = 'step-future';
    if (i < q.sessionIndex) state = 'step-done';
    else if (i === q.sessionIndex && !q.finished) state = 'step-now';
    row.appendChild(el('span', `step-chip ${state}`, s.name));
  });
  row.appendChild(el('span', `step-chip ${q.finished ? 'step-now' : 'step-future'}`, '그리드'));
  return row;
}

/** 내 드라이버 한 명에게 줄 지시: 달리는 횟수, 밀어붙이는 정도 */
function orderCard(world, q, wk, driver, sess, redraw) {
  const cfg = world.balance.qualifying;
  const card = box('order-card');
  card.appendChild(box('card-head', teamTag(teamById(world, teamOfDriver(world, driver.id)), driver.name),
    el('span', 'card-sub', `새 타이어 ${q.newSets[driver.id]}세트 남음`)));

  if (!sess.entrants.includes(driver.id)) {
    const outIn = q.sessions.find((s) => s.rows.some((r) => r.driverId === driver.id && r.out));
    card.appendChild(el('p', 'hint', `${outIn ? outIn.name : ''}에서 탈락했어요. 이번 단계는 쉬어요.`));
    return card;
  }

  if (!wk.qualiOrders[driver.id]) wk.qualiOrders[driver.id] = suggestQualiOrder(world, q, driver.id);
  const order = wk.qualiOrders[driver.id];

  card.appendChild(el('p', 'field-label', '달리는 횟수'));
  const runOptions = [];
  for (let n = 1; n <= cfg.maxRuns; n++) runOptions.push([n, `${n}번`]);
  card.appendChild(segmented(runOptions, order.runs, (n) => { order.runs = n; redraw(); }));

  card.appendChild(el('p', 'field-label', '밀어붙이기'));
  card.appendChild(segmented(PUSH_MODES.map((m) => [m, cfg.pushModes[m].name]), order.push, (m) => { order.push = m; redraw(); }));

  const chance = Math.round(mistakeChance(world, order.push, driver) * 100);
  const notes = [];
  const pace = cfg.pushModes[order.push].pace;
  if (pace < 0) notes.push(`${Math.abs(pace)}초 빠름`);
  else if (pace > 0) notes.push(`${pace}초 느림`);
  notes.push(`한 번 달릴 때 실수 확률 약 ${chance}%`);
  card.appendChild(el('p', 'hint', notes.join(' · ')));
  const used = Math.max(0, order.runs - q.newSets[driver.id]);
  if (used > 0) card.appendChild(el('p', 'warning-text small', `새 타이어가 모자라 ${used}번은 쓴 타이어로 달려요 (약 ${cfg.usedTyrePenalty}초 느림)`));
  else if (sess.index < cfg.sessions.length - 1 && q.newSets[driver.id] - order.runs < 2) {
    card.appendChild(el('p', 'hint', `이번에 ${order.runs}번 달리면 다음 단계에 새 타이어가 ${q.newSets[driver.id] - order.runs}세트 남아요.`));
  }
  const rec = button('추천 지시', () => { wk.qualiOrders[driver.id] = suggestQualiOrder(world, q, driver.id); redraw(); }, 'ghost');
  card.appendChild(box('row', rec));
  return card;
}

function teamOfDriver(world, driverId) {
  const t = world.teams.find((x) => x.driverIds.includes(driverId));
  return t ? t.id : world.teams[0].id;
}

/** [값, 글자] 목록 중 하나 고르기 */
function segmented(options, selected, onPick) {
  const group = box('seg');
  group.setAttribute('role', 'group');
  for (const [value, label] of options) {
    const b = el('button', `seg-btn${value === selected ? ' seg-on' : ''}`, label);
    b.type = 'button';
    b.setAttribute('aria-pressed', value === selected ? 'true' : 'false');
    b.addEventListener('click', () => onPick(value));
    group.appendChild(b);
  }
  return group;
}

function sessionTable(world, s, mineIds) {
  const table = el('table', 'data-table');
  const thead = el('thead');
  const head = el('tr');
  ['순위', '드라이버', '팀', '기록', '차이', '달린 횟수'].forEach((h) => head.appendChild(el('th', null, h)));
  thead.appendChild(head);
  table.appendChild(thead);
  const tbody = el('tbody');
  const top = s.rows[0].best;
  s.rows.forEach((r, i) => {
    let cls = mineIds.has(r.driverId) ? 'row-mine' : '';
    if (r.out) cls += ' row-out';
    if (r.out && i > 0 && !s.rows[i - 1].out) cls += ' row-cut';
    const tr = el('tr', cls.trim() || null);
    tr.appendChild(el('td', 'num', r.out ? `${r.position} 탈락` : String(r.position)));
    const name = el('td');
    name.appendChild(teamTag(teamById(world, r.teamId), driverById(world, r.driverId).name));
    tr.appendChild(name);
    tr.appendChild(el('td', 'dim', teamById(world, r.teamId).name));
    tr.appendChild(el('td', 'num', r.best === null ? '기록 없음' : formatTime(r.best)));
    tr.appendChild(el('td', 'num dim', r.best === null || i === 0 ? '-' : `+${(r.best - top).toFixed(3)}`));
    const deleted = r.runs.filter((x) => x.deleted).length;
    const slow = r.runs.filter((x) => x.mistake && !x.deleted).length;
    const notes = [];
    if (deleted) notes.push(`기록 삭제 ${deleted}`);
    if (slow) notes.push(`실수 ${slow}`);
    tr.appendChild(el('td', notes.length ? 'warn-cell' : 'dim', `${r.runs.length}번${notes.length ? ` (${notes.join(', ')})` : ''}`));
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  return box('table-wrap', table);
}

function gridTable(world, grid, mineIds) {
  const table = el('table', 'data-table');
  const thead = el('thead');
  const head = el('tr');
  ['출발', '드라이버', '팀', '기록', '단계'].forEach((h) => head.appendChild(el('th', null, h)));
  thead.appendChild(head);
  table.appendChild(thead);
  const tbody = el('tbody');
  grid.forEach((g, i) => {
    const tr = el('tr', mineIds.has(g.driverId) ? 'row-mine' : null);
    const t = teamById(world, g.teamId);
    tr.appendChild(el('td', 'num', String(i + 1)));
    const name = el('td');
    name.appendChild(teamTag(t, driverById(world, g.driverId).name));
    tr.appendChild(name);
    tr.appendChild(el('td', 'dim', t.name));
    tr.appendChild(el('td', 'num', g.time === null ? '기록 없음' : formatTime(g.time)));
    tr.appendChild(el('td', 'dim', g.session));
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  return box('table-wrap', table);
}
