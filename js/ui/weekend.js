// 레이스 주말(전략) 화면: 서킷 정보, 예선, 드라이버별 타이어 전략, 레이스 시작.
// 계산은 모두 js/sim/ 함수를 불러서 한다.
import { el, box, button, setChildren, confirmDialog } from './dom.js';
import { teamById, driverById, teamView, formatTime, overtakingLabel, CIRCUIT_TYPE_NOTE } from './format.js';
import { teamTag, tyreTag } from './widgets.js';
import { runQualifying } from '../sim/race.js';
import { DRY_COMPOUNDS, checkStrategy, recommendStrategy, stintInfo, withExtraStop } from '../sim/strategy.js';

const MAX_STOPS = 3;

export function renderWeekend(ctx) {
  const { world, save } = ctx;
  const wk = ctx.weekend;
  const circuit = world.circuits.find((c) => c.id === wk.circuitId);
  const team = teamView(world, save, save.playerTeamId);

  const root = box('screen weekend');
  root.style.setProperty('--team', team.color);

  const header = box(
    'screen-header',
    button('← 홈', () => ctx.go('home'), 'ghost'),
    box('header-text',
      el('p', 'header-sub', `라운드 ${wk.round}/${world.circuits.length} · 레이스 주말`),
      el('h1', 'screen-title', circuit.name)),
  );
  root.appendChild(header);
  root.appendChild(circuitPanel(world, circuit));

  // 예선
  const quali = el('div');
  root.appendChild(quali);

  // 전략 카드 (드라이버 2명)
  root.appendChild(el('h2', 'section-title', '레이스 전략'));
  root.appendChild(el('p', 'hint', '출발 타이어와 몇 랩에 어떤 타이어로 바꿀지 정해요. 마른 노면에서는 서로 다른 타이어를 2종류 이상 써야 해요(안 지키면 실격).'));
  const cards = box('strategy-grid');
  root.appendChild(cards);

  // 레이스 시작
  const startArea = el('div', 'panel start-panel');
  root.appendChild(startArea);

  const drawCard = (driver, holder) => {
    setChildren(holder, ...strategyCard(ctx, circuit, team, driver, () => {
      drawCard(driver, holder);
      drawStart();
    }));
  };
  const cardHolders = team.drivers.map((driver) => {
    const holder = el('section', 'panel strategy-card');
    cards.appendChild(holder);
    return [driver, holder];
  });
  const drawCards = () => cardHolders.forEach(([driver, holder]) => drawCard(driver, holder));

  const drawQuali = () => setChildren(quali, qualiPanel(ctx, circuit, team, () => {
    drawQuali();
    drawCards();
    drawStart();
  }));

  const drawStart = () => {
    const problems = team.drivers.some((d) => checkStrategy(world, circuit, wk.strategies[d.id]).length > 0);
    const startBtn = button('레이스 시작', () => startRace(ctx, circuit, team), 'primary');
    startBtn.classList.add('btn-big');
    startBtn.disabled = !wk.grid;
    let note;
    if (!wk.grid) note = el('p', 'hint', '먼저 예선을 해야 레이스를 시작할 수 있어요.');
    else if (problems) note = el('p', 'warning-text', '전략에 문제가 있어요. 그대로 시작하면 실격될 수 있어요.');
    else note = el('p', 'hint', '지금은 레이스를 끝까지 바로 계산해서 결과만 보여줘요.');
    setChildren(startArea, note, startBtn);
  };

  drawQuali();
  drawCards();
  drawStart();
  return root;
}

function circuitPanel(world, circuit) {
  const panel = box('panel');
  panel.appendChild(el('h2', 'panel-title', '서킷 정보'));
  const facts = box('facts');
  const fact = (label, value, extra) => {
    const f = box('fact', el('span', 'fact-label', label), el('span', 'fact-value', value));
    if (extra) f.appendChild(extra);
    facts.appendChild(f);
  };
  fact('랩 수', `${circuit.laps}랩`);
  fact('성격', `${circuit.type} 서킷`);
  const bar = el('span', 'bar');
  const fill = el('span', 'bar-fill');
  fill.style.width = `${circuit.overtakingDifficulty}%`;
  fill.style.background = circuit.overtakingDifficulty > 75 ? 'var(--danger)' : circuit.overtakingDifficulty > 55 ? 'var(--warn)' : 'var(--ok)';
  bar.appendChild(fill);
  fact('추월 난이도', overtakingLabel(circuit.overtakingDifficulty), bar);
  fact('피트 손실 시간', `약 ${circuit.pitLossTime}초`);
  panel.appendChild(facts);
  panel.appendChild(el('p', 'hint', CIRCUIT_TYPE_NOTE[circuit.type] || ''));
  return panel;
}

function qualiPanel(ctx, circuit, team, redraw) {
  const { world } = ctx;
  const wk = ctx.weekend;
  const panel = box('panel');
  panel.appendChild(el('h2', 'panel-title', '예선'));
  if (!wk.grid) {
    panel.appendChild(el('p', 'hint', '예선 기록 순서대로 레이스 출발 순서(그리드)가 정해져요.'));
    panel.appendChild(button('예선 시작', () => {
      wk.grid = runQualifying(world, circuit.id, wk.seed);
      redraw();
    }, 'primary'));
    return panel;
  }

  const mineIds = new Set(team.drivers.map((d) => d.id));
  const myPlaces = wk.grid
    .map((g, i) => ({ g, i }))
    .filter(({ g }) => mineIds.has(g.driverId))
    .map(({ g, i }) => `${driverById(world, g.driverId).name} ${i + 1}번째`);
  panel.appendChild(el('p', 'quali-summary', `출발 순서: ${myPlaces.join(' · ')}`));

  const table = el('table', 'data-table');
  const head = el('tr');
  ['출발', '드라이버', '팀', '기록', '차이'].forEach((h) => head.appendChild(el('th', null, h)));
  const thead = el('thead');
  thead.appendChild(head);
  table.appendChild(thead);
  const tbody = el('tbody');
  const pole = wk.grid[0].time;
  wk.grid.forEach((g, i) => {
    const tr = el('tr', mineIds.has(g.driverId) ? 'row-mine' : null);
    const t = teamById(world, g.teamId);
    tr.appendChild(el('td', 'num', String(i + 1)));
    const name = el('td');
    name.appendChild(teamTag(t, driverById(world, g.driverId).name));
    tr.appendChild(name);
    tr.appendChild(el('td', 'dim', t.name));
    tr.appendChild(el('td', 'num', formatTime(g.time)));
    tr.appendChild(el('td', 'num dim', i === 0 ? '-' : `+${(g.time - pole).toFixed(3)}`));
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  const wrap = box('table-wrap', table);
  panel.appendChild(wrap);
  return panel;
}

/** 드라이버 한 명의 전략 카드 내용 (요소 목록) */
function strategyCard(ctx, circuit, team, driver, redraw) {
  const { world } = ctx;
  const wk = ctx.weekend;
  const strategy = wk.strategies[driver.id];
  const parts = [];

  const gridPos = wk.grid ? wk.grid.findIndex((g) => g.driverId === driver.id) + 1 : 0;
  parts.push(box(
    'card-head',
    teamTag(teamById(world, team.id), driver.name),
    el('span', 'card-sub', gridPos ? `${gridPos}번째 출발` : '예선 전'),
  ));

  // 출발 타이어
  parts.push(el('p', 'field-label', '출발 타이어'));
  parts.push(tyrePicker(world, strategy.startTyre, (tyre) => {
    strategy.startTyre = tyre;
    redraw();
  }));

  // 피트 계획
  parts.push(el('p', 'field-label', `피트 계획 (${strategy.stops.length}스톱)`));
  strategy.stops.forEach((stop, index) => {
    parts.push(stopRow(world, circuit, strategy, stop, index, redraw));
  });
  if (!strategy.stops.length) parts.push(el('p', 'hint', '피트 계획이 없어요. 한 번은 다른 타이어로 바꿔야 해요.'));

  const add = button('+ 피트 추가', () => {
    wk.strategies[driver.id] = withExtraStop(world, circuit, strategy, MAX_STOPS);
    redraw();
  }, 'ghost');
  add.disabled = strategy.stops.length >= MAX_STOPS;
  const rec = button('추천 전략', () => {
    wk.strategies[driver.id] = recommendStrategy(world, circuit, driver);
    redraw();
  }, 'ghost');
  parts.push(box('row', add, rec));

  // 구간별 마모 예상
  const stints = stintInfo(world, circuit, strategy, driver);
  const stintList = el('div', 'stints');
  stints.forEach((s) => {
    const line = box(`stint stint-${s.level}`);
    line.appendChild(tyreTag(world, s.tyre));
    line.appendChild(el('span', 'stint-laps', s.laps > 0 ? `${s.fromLap}~${s.toLap}랩 (${s.laps}랩)` : '0랩'));
    const note = s.level === 'over' ? ' · 너무 닳아요' : s.level === 'worn' ? ' · 끝 무렵 조금 느려짐' : '';
    line.appendChild(el('span', 'stint-wear', `마모 약 ${s.endWear}%${note}`));
    stintList.appendChild(line);
  });
  parts.push(el('p', 'field-label', `예상 타이어 마모 (${world.tyres.model.cliffStart}%를 넘으면 느려지기 시작)`));
  parts.push(stintList);

  const problems = checkStrategy(world, circuit, strategy);
  if (problems.length) {
    const warn = box('warning-box');
    problems.forEach((p) => warn.appendChild(el('p', 'warning-text', `⚠ ${p}`)));
    parts.push(warn);
  } else {
    parts.push(el('p', 'ok-text', '✓ 규정에 맞는 계획이에요'));
  }
  return parts;
}

/** 소프트/미디엄/하드 중 하나 고르기 */
function tyrePicker(world, selected, onPick) {
  const group = box('seg');
  group.setAttribute('role', 'group');
  DRY_COMPOUNDS.forEach((id) => {
    const t = world.tyres.compounds[id];
    const b = el('button', `seg-btn${id === selected ? ' seg-on' : ''}`);
    b.type = 'button';
    b.style.setProperty('--tyre', t.color);
    b.appendChild(tyreTag(world, id));
    b.appendChild(el('span', 'seg-text', t.name));
    b.setAttribute('aria-pressed', id === selected ? 'true' : 'false');
    b.addEventListener('click', () => onPick(id));
    group.appendChild(b);
  });
  return group;
}

/** 피트 한 번: 랩 (− 숫자 +), 바꿀 타이어, 삭제 */
function stopRow(world, circuit, strategy, stop, index, redraw) {
  const row = box('stop-row');
  row.appendChild(el('span', 'stop-no', `${index + 1}차`));

  const setLap = (lap) => {
    if (!Number.isFinite(lap)) return;
    stop.lap = Math.max(1, Math.min(circuit.laps - 1, Math.round(lap)));
    redraw();
  };
  const stepper = box('stepper');
  const minus = button('−', () => setLap(stop.lap - 1), 'ghost');
  minus.setAttribute('aria-label', '한 랩 빨리');
  const input = el('input', 'lap-input');
  input.type = 'number';
  input.inputMode = 'numeric';
  input.min = '1';
  input.max = String(circuit.laps - 1);
  input.value = String(stop.lap);
  input.setAttribute('aria-label', `${index + 1}차 피트 랩`);
  input.addEventListener('change', () => setLap(parseInt(input.value, 10)));
  const plus = button('+', () => setLap(stop.lap + 1), 'ghost');
  plus.setAttribute('aria-label', '한 랩 늦게');
  stepper.appendChild(minus);
  stepper.appendChild(input);
  stepper.appendChild(el('span', 'lap-unit', '랩'));
  stepper.appendChild(plus);
  row.appendChild(stepper);

  row.appendChild(tyrePicker(world, stop.tyre, (tyre) => {
    stop.tyre = tyre;
    redraw();
  }));
  const remove = button('삭제', () => {
    strategy.stops.splice(index, 1);
    redraw();
  }, 'ghost');
  remove.classList.add('btn-small-text');
  row.appendChild(remove);
  return row;
}

async function startRace(ctx, circuit, team) {
  const { world } = ctx;
  const wk = ctx.weekend;
  if (!wk.grid) return;
  const bad = team.drivers.filter((d) => checkStrategy(world, circuit, wk.strategies[d.id]).length > 0);
  if (bad.length) {
    const ok = await confirmDialog({
      title: '전략에 문제가 있어요',
      message: `${bad.map((d) => d.name).join(', ')}의 계획이 규정에 맞지 않아요.\n그대로 달리면 실격될 수 있어요. 그래도 시작할까요?`,
      confirmLabel: '그대로 시작',
      cancelLabel: '고치기',
      danger: true,
    });
    if (!ok) return;
  }
  ctx.runRace();
}
