// 레이스 진행 화면: 한 랩씩 진행, 일시정지·배속·건너뛰기, 순위표, 사건 기록, 내 드라이버 조작.
// 계산은 js/sim/race.js 함수를 불러서 한다. 레이스 상태는 메모리에만 있어서 새로고침하면 처음부터 다시 한다.
import { el, box, button, setChildren, confirmDialog } from './dom.js';
import { teamById, driverById, teamView, formatTime } from './format.js';
import { teamTag, tyreTag } from './widgets.js';
import {
  stepLap,
  runToEnd,
  getLiveStandings,
  callPit,
  cancelPit,
  setPaceMode,
  setPlan,
  tyreRuleStatus,
  suggestExtraStop,
} from '../sim/race.js';
import { DRY_COMPOUNDS, wearLevel } from '../sim/strategy.js';

// 한 랩을 보여주는 시간 (밀리초)
const SPEEDS = { normal: 900, fast: 250 };
const LOG_LIMIT = 40;
const PACE_ORDER = ['attack', 'normal', 'save'];

export function renderRace(ctx) {
  const { world, save } = ctx;
  const live = ctx.race;
  const race = live.state;
  const circuit = world.circuits.find((c) => c.id === race.circuitId);
  const team = teamView(world, save, save.playerTeamId);
  const myIds = team.drivers.map((d) => d.id);
  const names = new Map(world.drivers.map((d) => [d.id, d.name]));

  const root = box('screen race-screen');
  root.style.setProperty('--team', team.color);

  // ---------- 위쪽 고정 막대: 랩 카운터와 진행 조작 ----------
  const lapText = el('span', 'lap-count');
  const statusText = el('span', 'race-status');
  const controls = box('race-controls');
  const head = box('race-head',
    box('race-title', el('span', 'race-name', `R${live.round} ${circuit.name}`), box('lap-line', lapText, statusText)),
    controls);
  root.appendChild(head);

  const pauseBtn = button('', () => {
    live.paused = !live.paused;
    refreshControls();
    if (!live.paused) schedule(0);
  }, 'primary');
  const speedBtns = {};
  const speedSeg = box('seg');
  [['normal', '보통'], ['fast', '빠르게']].forEach(([id, label]) => {
    const b = el('button', 'seg-btn', label);
    b.type = 'button';
    b.addEventListener('click', () => { live.speed = id; refreshControls(); });
    speedBtns[id] = b;
    speedSeg.appendChild(b);
  });
  const skipBtn = button('결과로 건너뛰기', async () => {
    const wasPaused = live.paused;
    live.paused = true;
    refreshControls();
    const ok = await confirmDialog({
      title: '결과로 건너뛸까요?',
      message: `남은 ${race.totalLaps - race.lap}랩을 지금 지시와 피트 계획대로 한 번에 계산해요.`,
      confirmLabel: '건너뛰기',
    });
    if (!ok) {
      live.paused = wasPaused;
      refreshControls();
      if (!live.paused) schedule(0);
      return;
    }
    runToEnd(world, race);
    afterLap();
  }, 'ghost');
  const resultBtn = button('결과 보기', () => ctx.showRaceResult(), 'primary');

  // ---------- 본문: 순위표 / 조작 패널 / 사건 기록 ----------
  const tableBody = el('tbody');
  const table = el('table', 'data-table live-table');
  const thead = el('thead');
  const hr = el('tr');
  ['순위', '드라이버', '앞차 간격', '타이어', '피트'].forEach((h) => hr.appendChild(el('th', null, h)));
  thead.appendChild(hr);
  table.appendChild(thead);
  table.appendChild(tableBody);
  const standingsPanel = box('panel race-standings', el('h2', 'panel-title', '순위'), box('table-wrap', table));

  const cards = team.drivers.map((driver) => driverControl(ctx, live, driver, onCommand));
  const controlPanel = box('race-side');
  cards.forEach((c) => controlPanel.appendChild(c.node));

  const logList = el('ol', 'event-log');
  const logPanel = box('panel', el('h2', 'panel-title', '사건 기록'), logList);
  controlPanel.appendChild(logPanel);

  root.appendChild(box('race-layout', standingsPanel, controlPanel));

  // ---------- 화면 갱신 ----------
  let shownEvents = -1;

  function refreshControls() {
    const done = race.finished;
    lapText.textContent = `랩 ${Math.min(race.lap, race.totalLaps)} / ${race.totalLaps}`;
    if (done) statusText.textContent = '체커기! 레이스 종료';
    else if (race.lap === 0) statusText.textContent = live.paused ? '출발 대기' : '출발!';
    else statusText.textContent = live.paused ? '일시정지' : '';
    statusText.className = `race-status${done ? ' race-done' : ''}`;
    if (done) {
      setChildren(controls, resultBtn);
      return;
    }
    pauseBtn.textContent = live.paused ? (race.lap === 0 ? '▶ 출발' : '▶ 계속') : '❚❚ 일시정지';
    for (const id of Object.keys(speedBtns)) {
      speedBtns[id].className = `seg-btn${live.speed === id ? ' seg-on' : ''}`;
      speedBtns[id].setAttribute('aria-pressed', live.speed === id ? 'true' : 'false');
    }
    if (controls.firstChild !== pauseBtn) setChildren(controls, pauseBtn, speedSeg, skipBtn);
  }

  function refreshTable() {
    const rows = getLiveStandings(race);
    const frag = document.createDocumentFragment();
    rows.forEach(({ car, interval }, i) => {
      const t = teamById(world, car.teamId);
      const tr = el('tr', car.isPlayer ? 'row-mine' : null);
      const pos = el('td', 'num pos-cell', car.status === 'dsq' ? '실격' : String(car.position));
      pos.style.boxShadow = `inset 5px 0 0 ${t.color}`;
      tr.appendChild(pos);
      const name = el('td');
      name.appendChild(teamTag(t, names.get(car.driverId)));
      if (car.pendingPit) name.appendChild(el('span', 'pit-flag', 'IN'));
      tr.appendChild(name);
      let gap = i === 0 ? '선두' : `+${interval.toFixed(1)}`;
      if (race.lap === 0) gap = '-';
      tr.appendChild(el('td', 'num', gap));
      const tyre = el('td');
      const wrap = el('span', 'tyre-cell');
      wrap.appendChild(tyreTag(world, car.tyre));
      wrap.appendChild(el('span', 'dim', `${car.tyreLaps}랩`));
      tyre.appendChild(wrap);
      tr.appendChild(tyre);
      tr.appendChild(el('td', 'num', String(car.pitStops.length)));
      frag.appendChild(tr);
    });
    setChildren(tableBody, frag);
  }

  function refreshLog() {
    if (race.events.length === shownEvents) return;
    shownEvents = race.events.length;
    const list = race.events.slice(-LOG_LIMIT).reverse();
    if (!list.length) {
      setChildren(logList, el('li', 'event-empty', '아직 사건이 없어요.'));
      return;
    }
    const frag = document.createDocumentFragment();
    for (const e of list) frag.appendChild(eventItem(world, names, myIds, e));
    setChildren(logList, frag);
  }

  function refreshAll() {
    refreshControls();
    refreshTable();
    refreshLog();
    cards.forEach((c) => c.refresh());
  }

  function afterLap() {
    if (race.finished) ctx.saveRaceResult();
    refreshAll();
  }

  // 사용자가 지시를 내리면 바로 다시 그린다
  function onCommand() {
    refreshTable();
    cards.forEach((c) => c.refresh());
  }

  // ---------- 진행 타이머 ----------
  let timer = null;
  function stillHere() {
    return ctx.current === 'race' && ctx.race === live && document.body.contains(root);
  }
  function schedule(delay) {
    if (timer) clearTimeout(timer);
    timer = setTimeout(tick, delay === undefined ? SPEEDS[live.speed] : delay);
  }
  function tick() {
    timer = null;
    if (!stillHere() || live.paused || race.finished) return;
    stepLap(world, race);
    afterLap();
    if (!race.finished) schedule();
  }

  refreshAll();
  if (!live.paused && !race.finished) schedule();
  return root;
}

/** 사건 한 줄 */
function eventItem(world, names, myIds, e) {
  const mine = myIds.includes(e.driverId) || (e.otherId && myIds.includes(e.otherId));
  const li = el('li', `event${mine ? ' event-mine' : ''}`);
  li.appendChild(el('span', 'event-lap', `${e.lap}랩`));
  const tyreName = (id) => (world.tyres.compounds[id] ? world.tyres.compounds[id].name : id);
  let kind = '';
  let text = '';
  if (e.type === 'overtake') {
    kind = '추월';
    text = `${names.get(e.driverId)} → ${names.get(e.otherId)} 앞으로`;
  } else if (e.type === 'pit') {
    kind = '피트';
    text = `${names.get(e.driverId)} · ${tyreName(e.from)} → ${tyreName(e.to)} (정비 ${e.service.toFixed(1)}초)`;
  } else if (e.type === 'fastestLap') {
    kind = '최고 랩';
    text = `${names.get(e.driverId)} ${formatTime(e.time)}`;
  } else if (e.type === 'dsq') {
    kind = '실격';
    text = `${names.get(e.driverId)} · 타이어 규정 위반`;
  } else {
    kind = e.type;
    text = names.get(e.driverId) || '';
  }
  li.appendChild(el('span', `event-kind kind-${e.type}`, kind));
  li.appendChild(el('span', 'event-text', text));
  return li;
}

/**
 * 내 드라이버 한 명의 조작 패널.
 * 돌려주는 값: { node, refresh } — 버튼은 한 번만 만들고, refresh는 글자·상태만 바꾼다 (누르는 도중에 버튼이 바뀌지 않게)
 */
function driverControl(ctx, live, driver, onCommand) {
  const { world } = ctx;
  const race = live.state;
  const car = race.cars.find((c) => c.driverId === driver.id);
  const t = teamById(world, car.teamId);
  const node = box('panel driver-control');

  const posText = el('span', 'card-sub');
  node.appendChild(box('card-head', teamTag(t, driver.name), posText));

  // 타이어 상태
  const tyreSlot = el('span');
  const tyreText = el('span', 'tyre-text');
  const bar = el('span', 'bar wear-bar');
  const fill = el('span', 'bar-fill');
  bar.appendChild(fill);
  node.appendChild(box('tyre-status', tyreSlot, tyreText));
  node.appendChild(bar);

  // 페이스 모드
  node.appendChild(el('p', 'field-label', '페이스'));
  const paceSeg = box('seg');
  const paceBtns = {};
  for (const id of PACE_ORDER) {
    const b = el('button', 'seg-btn', world.balance.paceModes[id].name);
    b.type = 'button';
    b.addEventListener('click', () => { setPaceMode(race, driver.id, id); onCommand(); });
    paceBtns[id] = b;
    paceSeg.appendChild(b);
  }
  node.appendChild(paceSeg);
  const paceHint = el('p', 'hint');
  node.appendChild(paceHint);

  // 이번 랩 피트인
  node.appendChild(el('p', 'field-label', '이번 랩 끝에 피트인'));
  const pitSeg = box('seg');
  const pitBtns = {};
  for (const id of DRY_COMPOUNDS) {
    const tyre = world.tyres.compounds[id];
    const b = el('button', 'seg-btn');
    b.type = 'button';
    b.style.setProperty('--tyre', tyre.color);
    b.appendChild(tyreTag(world, id));
    b.appendChild(el('span', 'seg-text', tyre.name));
    b.addEventListener('click', () => { callPit(race, driver.id, id); onCommand(); });
    pitBtns[id] = b;
    pitSeg.appendChild(b);
  }
  const cancelBtn = button('취소', () => { cancelPit(race, driver.id); onCommand(); }, 'ghost');
  node.appendChild(box('pit-row', pitSeg, cancelBtn));
  const pitText = el('p', 'hint');
  node.appendChild(pitText);

  // 남은 피트 계획
  node.appendChild(el('p', 'field-label', '남은 피트 계획'));
  const planBox = el('div', 'plan-box');
  node.appendChild(planBox);
  const ruleText = el('p', 'warning-text small');
  node.appendChild(ruleText);
  let planKey = '';

  function editPlan(change) {
    const stops = car.plan.map((s) => ({ lap: s.lap, tyre: s.tyre }));
    change(stops);
    setPlan(race, driver.id, stops);
    planKey = '';
    onCommand();
  }

  function drawPlan() {
    const key = `${race.lap}|${race.finished}|${JSON.stringify(car.plan)}`;
    if (key === planKey) return;
    planKey = key;
    const parts = [];
    if (!car.plan.length) parts.push(el('p', 'hint', '남은 계획이 없어요.'));
    car.plan.forEach((stop, i) => {
      const row = box('stop-row');
      const lapBox = box('stepper');
      const minus = button('−', () => editPlan((s) => { s[i].lap = Math.max(race.lap + 1, s[i].lap - 1); }), 'ghost');
      minus.setAttribute('aria-label', '한 랩 빨리');
      const plus = button('+', () => editPlan((s) => { s[i].lap = Math.min(race.totalLaps - 1, s[i].lap + 1); }), 'ghost');
      plus.setAttribute('aria-label', '한 랩 늦게');
      minus.disabled = race.finished || stop.lap <= race.lap + 1;
      plus.disabled = race.finished || stop.lap >= race.totalLaps - 1;
      lapBox.appendChild(minus);
      lapBox.appendChild(el('span', 'plan-lap', `${stop.lap}랩`));
      lapBox.appendChild(plus);
      row.appendChild(lapBox);
      const seg = box('seg');
      for (const id of DRY_COMPOUNDS) {
        const b = el('button', `seg-btn seg-icon${stop.tyre === id ? ' seg-on' : ''}`);
        b.type = 'button';
        b.style.setProperty('--tyre', world.tyres.compounds[id].color);
        b.setAttribute('aria-label', world.tyres.compounds[id].name);
        b.appendChild(tyreTag(world, id));
        b.disabled = race.finished;
        b.addEventListener('click', () => editPlan((s) => { s[i].tyre = id; }));
        seg.appendChild(b);
      }
      row.appendChild(seg);
      const del = button('삭제', () => editPlan((s) => { s.splice(i, 1); }), 'ghost');
      del.classList.add('btn-small-text');
      del.disabled = race.finished;
      row.appendChild(del);
      parts.push(row);
    });
    const extra = suggestExtraStop(race, driver.id);
    const add = button('+ 피트 추가', () => {
      const s = suggestExtraStop(race, driver.id);
      if (s) editPlan((stops) => { stops.push(s); });
    }, 'ghost');
    add.disabled = race.finished || !extra || car.plan.length >= 3;
    parts.push(box('row', add));
    setChildren(planBox, ...parts);
  }

  function refresh() {
    const done = race.finished;
    posText.textContent = car.status === 'dsq' ? '실격' : `${car.position}위 · 피트 ${car.pitStops.length}번`;
    setChildren(tyreSlot, tyreTag(world, car.tyre));
    const wear = Math.round(car.wear);
    const level = wearLevel(world, car.wear);
    const levelText = level === 'over' ? ' · 너무 닳았어요!' : level === 'worn' ? ' · 느려지기 시작' : '';
    tyreText.textContent = `${world.tyres.compounds[car.tyre].name} ${car.tyreLaps}랩째 · 마모 ${wear}%${levelText}`;
    tyreText.className = `tyre-text wear-${level}`;
    fill.style.width = `${Math.min(100, wear)}%`;
    fill.style.background = level === 'over' ? 'var(--danger)' : level === 'worn' ? 'var(--warn)' : 'var(--ok)';

    const mode = world.balance.paceModes[car.paceMode];
    for (const id of PACE_ORDER) {
      paceBtns[id].className = `seg-btn${car.paceMode === id ? ' seg-on' : ''}`;
      paceBtns[id].setAttribute('aria-pressed', car.paceMode === id ? 'true' : 'false');
      paceBtns[id].disabled = done;
    }
    const pace = mode.pace < 0 ? `랩당 약 ${Math.abs(mode.pace)}초 빠름` : mode.pace > 0 ? `랩당 약 ${mode.pace}초 느림` : '기본 속도';
    paceHint.textContent = `${mode.name}: ${pace} · 타이어 마모 ${mode.wear}배`;

    const lastLap = race.lap + 1 >= race.totalLaps;
    for (const id of DRY_COMPOUNDS) {
      const on = car.pendingPit && car.pendingPit.tyre === id;
      pitBtns[id].className = `seg-btn${on ? ' seg-on' : ''}`;
      pitBtns[id].disabled = done || lastLap;
    }
    cancelBtn.disabled = !car.pendingPit || done;
    if (done) pitText.textContent = '레이스가 끝났어요.';
    else if (lastLap) pitText.textContent = '마지막 랩에는 피트인할 수 없어요.';
    else if (car.pendingPit) pitText.textContent = `${race.lap + 1}랩 끝에 ${world.tyres.compounds[car.pendingPit.tyre].name}로 갈아 끼워요. (다음 계획 피트 하나를 대신해요)`;
    else pitText.textContent = '누르면 이번 랩 끝에 들어와요. 다음 계획 피트 하나를 대신해요.';

    drawPlan();
    const rule = tyreRuleStatus(race, driver.id);
    ruleText.textContent = !done && !rule.met && !rule.planned ? '⚠ 아직 두 번째 종류의 타이어를 안 썼어요. 이대로 끝나면 실격이에요.' : '';
  }

  return { node, refresh };
}
