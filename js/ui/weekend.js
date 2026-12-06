// 레이스 주말(전략) 화면: 서킷 정보, 그리고 단계 ① 예선 → ② 전략·레이스 시작 (위쪽 단계 표시로 오간다).
// 계산은 모두 js/sim/ 함수를 불러서 한다.
import { el, box, button, setChildren, confirmDialog } from './dom.js';
import { teamById, teamView, overtakingLabel, circuitNote, forecastText, formatMoney, missionText, MISSION_TIER_NAME } from './format.js';
import { teamTag, tyreTag } from './widgets.js';
import { qualiPanel } from './quali-panel.js';
import { setupPanel, setupEffectText } from './setup-panel.js';
import { DRY_COMPOUNDS, checkStrategy, recommendStrategy, stintInfo, withExtraStop } from '../sim/strategy.js';
import { weatherForecast } from '../sim/weather.js';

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
  root.appendChild(circuitPanel(world, circuit, weatherForecast(world, circuit.id, wk.seed)));

  // 단계 표시: ① 예선 → ② 전략·출발 (예선을 마치면 ②로 넘어가는 버튼이 생긴다)
  if (!wk.step) wk.step = wk.grid ? 'strategy' : 'quali';
  const stepBtns = {};
  const stepBar = box('step-bar');
  stepBar.setAttribute('role', 'group');
  stepBar.setAttribute('aria-label', '레이스 주말 단계');
  for (const [id, no, label] of [['quali', '①', '예선'], ['strategy', '②', '전략 · 레이스 시작']]) {
    const b = el('button', 'step-btn');
    b.type = 'button';
    b.appendChild(el('span', 'step-no', no));
    b.appendChild(el('span', 'step-label', label));
    b.appendChild(el('span', 'step-state'));
    b.addEventListener('click', () => { wk.step = id; drawStep(); });
    stepBtns[id] = b;
    stepBar.appendChild(b);
  }
  root.appendChild(stepBar);

  // ① 예선 (위에 스폰서 미션 고르기)
  const missionHolder = el('div');
  const setupHolder = el('div');
  const quali = el('div');
  const nextBtn = button('다음: ② 레이스 전략 →', () => { wk.step = 'strategy'; drawStep(); window.scrollTo(0, 0); }, 'primary');
  nextBtn.classList.add('btn-big', 'step-next');
  const qualiStep = box('step-page', missionHolder, setupHolder, quali, nextBtn);
  root.appendChild(qualiStep);

  // ② 전략 카드 (드라이버 2명) + 레이스 시작
  const cards = box('strategy-grid');
  const startArea = el('div', 'panel start-panel');
  const strategyStep = box('step-page',
    el('p', 'hint', '출발 타이어와 몇 랩에 어떤 타이어로 바꿀지 정해요. 마른 노면에서는 서로 다른 타이어를 2종류 이상 써야 해요(안 지키면 실격).'),
    cards,
    startArea);
  root.appendChild(strategyStep);

  const drawStep = () => {
    const done = !!wk.grid;
    for (const id of Object.keys(stepBtns)) {
      const on = wk.step === id;
      stepBtns[id].className = `step-btn${on ? ' step-on' : ''}`;
      stepBtns[id].setAttribute('aria-current', on ? 'step' : 'false');
    }
    stepBtns.quali.lastChild.textContent = done ? '완료 ✓' : '지금 할 차례';
    stepBtns.strategy.lastChild.textContent = done ? '출발 준비' : '미리 정해도 돼요';
    qualiStep.style.display = wk.step === 'quali' ? '' : 'none';
    strategyStep.style.display = wk.step === 'strategy' ? '' : 'none';
    nextBtn.style.display = done ? '' : 'none';
  };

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

  const drawMission = () => setChildren(missionHolder, missionPanel(ctx, drawMission));
  // 차량 세팅 미니게임 (설정에서 켜져 있을 때만)
  const setupOn = () => !ctx.settings || ctx.settings.setupGame !== false;
  const drawSetup = () => (setupOn() ? setChildren(setupHolder, setupPanel(ctx, drawSetup)) : setChildren(setupHolder));
  const drawQuali = () => setChildren(quali, qualiPanel(ctx, circuit, team, () => {
    drawQuali();
    drawMission();
    drawSetup();
    drawCards();
    drawStart();
    drawStep();
  }));

  const drawStart = () => {
    const problems = team.drivers.some((d) => checkStrategy(world, circuit, wk.strategies[d.id]).length > 0);
    const startBtn = button('레이스 시작', () => startRace(ctx, circuit, team), 'primary');
    startBtn.classList.add('btn-big');
    startBtn.disabled = !wk.grid;
    if (!wk.grid) {
      const go = button('① 예선 하러 가기', () => { wk.step = 'quali'; drawStep(); window.scrollTo(0, 0); }, 'ghost');
      setChildren(startArea, el('p', 'hint', '먼저 예선을 해야 레이스를 시작할 수 있어요.'), go);
      return;
    }
    let note;
    const missionLine = el('p', 'hint mission-line', wk.mission
      ? `스폰서 미션 (${MISSION_TIER_NAME[wk.mission.tier]}, +${formatMoney(wk.mission.reward)}): ${missionText(world, wk.mission)}`
      : '스폰서 미션: 고르지 않았어요');
    if (problems) note = el('p', 'warning-text', '전략에 문제가 있어요. 그대로 시작하면 실격될 수 있어요.');
    else note = el('p', 'hint', '레이스 진행 화면에서 한 랩씩 보며 피트인과 페이스를 지시할 수 있어요.');
    const fx = setupEffectText(world, wk);
    setChildren(startArea, missionLine, ...(fx ? [el('p', 'hint mission-line', fx)] : []), note, startBtn);
  };

  drawMission();
  drawSetup();
  drawQuali();
  drawCards();
  drawStart();
  drawStep();
  return root;
}

/** 스폰서 미션 3개 중 하나 고르기 (예선을 시작하면 바꿀 수 없다) */
function missionPanel(ctx, redraw) {
  const { world } = ctx;
  const wk = ctx.weekend;
  const panel = el('section', 'panel mission-panel');
  panel.appendChild(el('h2', 'panel-title', '스폰서 미션'));
  const locked = wk.quali.sessions.length > 0;
  if (locked) {
    panel.appendChild(el('p', 'hint', wk.mission
      ? `고른 미션 (${MISSION_TIER_NAME[wk.mission.tier]}, 성공하면 +${formatMoney(wk.mission.reward)}): ${missionText(world, wk.mission)}`
      : '이번 주말은 미션을 고르지 않았어요 (예선을 시작하면 고를 수 없어요).'));
    return panel;
  }
  panel.appendChild(el('p', 'hint', '예선 전에 하나 골라요. 성공하면 레이스가 끝난 뒤 돈이 들어와요. 어려울수록 보상이 커요. 예선을 시작하면 바꿀 수 없어요.'));
  const list = box('mission-list');
  list.setAttribute('role', 'group');
  list.setAttribute('aria-label', '스폰서 미션 고르기');
  for (const m of wk.missions || []) {
    const on = wk.mission === m;
    const b = el('button', `mission-card mission-${m.tier}${on ? ' mission-on' : ''}`);
    b.type = 'button';
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.appendChild(box('mission-head',
      el('span', 'mission-tier', MISSION_TIER_NAME[m.tier]),
      el('span', 'mission-reward', `+${formatMoney(m.reward)}`)));
    b.appendChild(el('span', 'mission-text', missionText(world, m)));
    b.addEventListener('click', () => {
      wk.mission = on ? null : m;
      redraw();
    });
    list.appendChild(b);
  }
  panel.appendChild(list);
  panel.appendChild(el('p', 'hint', wk.mission ? '다시 누르면 고르기를 취소해요.' : '아직 고르지 않았어요.'));
  return panel;
}

function circuitPanel(world, circuit, forecast) {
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
  const rainBar = el('span', 'bar');
  const rainFill = el('span', 'bar-fill');
  rainFill.style.width = `${Math.round(forecast.chance * 100)}%`;
  rainFill.style.background = 'var(--rain)';
  rainBar.appendChild(rainFill);
  fact('날씨 예보', forecastText(forecast), rainBar);
  panel.appendChild(facts);
  panel.appendChild(el('p', 'hint', circuitNote(circuit)));
  panel.appendChild(el('p', 'hint', forecast.chance > 0
    ? '비가 오면 레이스 중에 인터미디어트(조금 젖음)·웨트(많이 젖음) 타이어로 바꿀 수 있어요. 비가 온 레이스는 타이어 2종류 규정이 없어져요. 예보일 뿐이라 틀릴 수 있어요.'
    : '비 걱정은 없어요.'));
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
