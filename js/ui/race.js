// 레이스 진행 화면: 한 랩씩 진행, 일시정지·배속·건너뛰기, 날씨·세이프티카 표시, 알림, 서킷 맵(없으면 2D 진행 막대), 순위표, 사건 기록, 내 드라이버 조작.
// 내 드라이버 조작: 페이스, 앞차 따라가기(붙어서 공격/거리 두기, DRS 상태 표시), 피트.
// 기상 레이더 칸: 앞으로 10랩 비·노면 예보 (멀수록 조금 틀릴 수 있음).
// 세이프티카·비·노면 변화 때는 자동으로 멈추고 아래쪽 판단 칸에서 피트인 여부를 고르게 한다 (설정으로 끌 수 있음).
// 드라이버 모드는 세이프티카 때만 멈추고, 판단 칸에서 "피트 요청"을 할 수 있다 (5단계-8).
// 계산은 js/sim/race.js 함수를 불러서 한다. 레이스 상태는 메모리에만 있어서 새로고침하면 처음부터 다시 한다.
import { el, box, button, setChildren, confirmDialog } from './dom.js';
import { josa, teamById, teamView, formatTime, weatherNowLabel, RETIRE_REASON, TYRE_KIND_NAME } from './format.js';
import { teamTag, tyreTag } from './widgets.js';
import { icon } from './icons.js';
import {
  stepLap,
  runToEnd,
  getLiveStandings,
  callPit,
  cancelPit,
  setPaceMode,
  setFollowMode,
  setStartReaction,
  racecraftStatus,
  setPlan,
  tyreRuleStatus,
  suggestExtraStop,
  setStartTyre,
  setPlayerAuto,
  getTrackMap,
  raceAlerts,
  raceDecision,
  callDecisionPit,
  tyreAdvice,
  weatherRadar,
  playerPitsNext,
  setPitGame,
  requestPit,
  requestNoPit,
  noPitOdds,
  pitRequestOdds,
  setStayOut,
  setRedFlagTyre,
  neutralState,
  setTyreWish,
  answerRadioCall,
  pitTyreChoices,
  redFlagTeamTyre,
  teamScPitLikely,
  controlledCar,
  driverPauseReason,
} from '../sim/race.js';
import { wearLevel } from '../sim/strategy.js';
import { weatherNow } from '../sim/weather.js';
import { trackMap } from './track-map.js';
import { onboardView } from './onboard.js';
import { startLightsGame } from './start-lights.js';
import { pitGame } from './pit-game.js';

// 한 랩을 보여주는 시간 (밀리초)
const SPEEDS = { normal: 1400, fast: 250 };
const LOG_LIMIT = 40;
const PACE_ORDER = ['attack', 'normal', 'save'];
const FOLLOW_ORDER = [['attack', '붙어서 공격'], ['back', '거리 두기']];

export function renderRace(ctx) {
  const { world, save } = ctx;
  const live = ctx.race;
  const race = live.state;
  const circuit = world.circuits.find((c) => c.id === race.circuitId);
  const team = teamView(world, save, save.playerTeamId);
  // 드라이버 모드(5단계-3): 내 드라이버 한 명만 조작하고, 팀 전략·날씨 대응은 팀(AI)이 한다
  const driverMode = save.mode === 'driver' && !!race.controlledDriverId;
  const teamIds = team.drivers.map((d) => d.id);
  const myIds = driverMode ? [race.controlledDriverId] : teamIds;
  const names = new Map(world.drivers.map((d) => [d.id, d.name]));

  const root = box('screen race-screen');
  root.style.setProperty('--team', team.color);

  // ---------- 위쪽 고정 막대: 랩 카운터와 진행 조작 ----------
  // 5단계-36: 중계 화면처럼 LAP 큰 숫자, 날씨·깃발은 아이콘 칩
  const lapNow = el('span', 'lap-now num');
  const lapText = box('lap-count', el('span', 'lap-label num', 'LAP'), lapNow, el('span', 'lap-total num', `/ ${race.totalLaps}`));
  lapText.setAttribute('aria-label', '랩');
  const statusText = el('span', 'race-status');
  const controls = box('race-controls');
  const wxChip = el('span', 'wx-chip');
  const scChip = el('span', 'sc-chip');
  const head = box('race-head',
    box('race-title', box('race-name', el('span', 'num', `R${live.round}`), el('span', null, ` · ${circuit.name}`)), box('lap-line', lapText, wxChip, scChip, statusText)),
    controls);
  root.appendChild(head);

  // 알림 (세이프티카, 비, 타이어가 노면에 안 맞음)
  const alertBox = box('race-alerts');
  alertBox.setAttribute('aria-live', 'polite');
  root.appendChild(alertBox);

  const pauseBtn = button('', () => {
    // 첫 출발: 스타트 신호 미니게임 (설정에서 켜져 있으면 한 번)
    if (live.paused && race.lap === 0 && !live.lightsDone && startGameOn()) {
      startLightsGame(world, race, live.lightsTries || 0, (res) => {
        live.lightsTries = (live.lightsTries || 0) + 1;
        live.lightsDone = true;
        if (res) setStartReaction(world, race, res.reaction, res.jump);
        live.paused = false;
        live.decision = null;
        refreshControls();
        refreshDecision();
        schedule(0);
      });
      return;
    }
    live.paused = !live.paused;
    if (!live.paused) live.decision = null;
    refreshControls();
    refreshDecision();
    if (!live.paused) schedule(0);
  }, 'primary');
  // 이슈 때 자동 멈춤 켜기/끄기 (설정에 저장). 켜짐/꺼짐이 한눈에 보이게 스위치 모양
  const autoBtn = el('button', 'btn btn-ghost auto-pause-btn switch-btn');
  autoBtn.type = 'button';
  autoBtn.setAttribute('role', 'switch');
  const autoState = el('span', 'switch-state');
  autoBtn.setAttribute('aria-label', '자동 멈춤');
  const autoIcon = el('span', 'auto-ico');
  autoBtn.appendChild(autoIcon);
  autoBtn.appendChild(el('span', 'auto-label', '자동 멈춤'));
  autoState.classList.add('num');
  autoBtn.appendChild(autoState);
  autoBtn.addEventListener('click', () => {
    ctx.setAutoPause(!autoPauseOn());
    refreshControls();
    refreshDecision();
  });
  const autoPauseOn = () => !ctx.settings || ctx.settings.autoPause !== false;
  const startGameOn = () => !ctx.settings || ctx.settings.startGame !== false;
  const pitGameOn = () => !ctx.settings || ctx.settings.pitGame !== false;
  const speedBtns = {};
  const speedSeg = box('seg');
  speedSeg.classList.add('speed-seg');
  [['normal', '보통', '1×'], ['fast', '빠르게', '2×']].forEach(([id, label, short]) => {
    const b = el('button', 'seg-btn num', short);
    b.type = 'button';
    b.setAttribute('aria-label', `${label} 속도`);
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
      message: driverMode
        ? `남은 ${race.totalLaps - race.lap}랩을 지금 페이스와 팀 계획대로 한 번에 계산해요.`
        : `남은 ${race.totalLaps - race.lap}랩을 지금 지시와 피트 계획대로 한 번에 계산해요.\n비나 세이프티카가 오면 내 드라이버도 AI처럼 알아서 타이어를 바꿔요.`,
      confirmLabel: '건너뛰기',
    });
    if (!ok) {
      live.paused = wasPaused;
      refreshControls();
      if (!live.paused) schedule(0);
      return;
    }
    setPlayerAuto(race, true);
    live.decision = null;
    runToEnd(world, race);
    afterLap();
  }, 'ghost');
  skipBtn.classList.add('skip-btn');
  skipBtn.setAttribute('aria-label', '결과로 건너뛰기');
  setChildren(skipBtn, el('span', null, '결과로'), icon('skip-forward', 18));
  pauseBtn.classList.add('pause-btn');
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
  // 서킷 맵 (맵 데이터가 없는 서킷이면 예전 막대)
  const track = driverMode && circuit.map ? null : circuit.map ? trackMap(world, circuit, myIds, race) : trackBar(world, myIds);
  // 드라이버 모드: 온보드 보기(내 차 뒤에서, 5단계-12). 5단계-36부터 지도 전환 버튼 없이 온보드만 (위치는 온보드 오른쪽 위 작은 지도)
  const onboard = driverMode && circuit.map
    ? onboardView(world, circuit, myIds, race, () => !live.paused && !race.finished && stillHere())
    : null;
  live.view = onboard ? 'onboard' : 'map';
  // 온보드 아래 한 줄: 가장 최근 팀 무전 (누르면 무전 목록·팀 질문으로)
  const ticker = onboard ? el('button', 'race-ticker') : null;
  if (ticker) {
    ticker.type = 'button';
    ticker.addEventListener('click', () => {
      const target = root.querySelector('.radio-call-slot .radio-call-card') || root.querySelector('.drv-race-control .radio-log');
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }
  if (onboard) onboard.setActive(true);
  const mapPanel = onboard
    ? box('panel race-map race-map-onboard', onboard.node, ticker)
    : box('panel race-map', track.node);
  // 드라이버 모드 (5단계-36): 좁은 화면은 선두 + 내 앞뒤 2명만, "전체 보기"로 펼친다. 넓은 가로 화면(3칸)은 늘 전체 + 내 줄이 보이게 스크롤
  const standingsToggle = driverMode ? el('button', 'btn btn-ghost standings-toggle') : null;
  if (standingsToggle) {
    standingsToggle.type = 'button';
    standingsToggle.addEventListener('click', () => {
      live.standingsAll = !live.standingsAll;
      refreshTable();
    });
  }
  const standingsPanel = box('panel race-standings', secTitle('STANDINGS', '순위'), box('table-wrap', table), standingsToggle);

  // 내 드라이버 조작: 한 번에 한 명씩 (탭으로 바꿈). 탭에도 순위·타이어를 짧게 보여 준다
  const cards = driverMode
    ? [driverModeControl(ctx, live, team.drivers.find((d) => d.id === race.controlledDriverId), names, onCommand)]
    : team.drivers.map((driver) => driverControl(ctx, live, driver, onCommand));
  if (!live.driverTab || !myIds.includes(live.driverTab)) live.driverTab = myIds[0];
  const tabBtns = (driverMode ? [] : team.drivers).map((driver) => {
    const b = el('button', 'seg-btn driver-tab');
    b.type = 'button';
    b.appendChild(el('span', 'driver-tab-name', driver.name));
    b.appendChild(el('span', 'driver-tab-sub'));
    b.addEventListener('click', () => { live.driverTab = driver.id; refreshTabs(); });
    return b;
  });
  const tabSeg = box('seg driver-tabs', ...tabBtns);
  tabSeg.setAttribute('role', 'group');
  tabSeg.setAttribute('aria-label', '조작할 드라이버');
  const controlPanel = box('race-drivers', cards.length > 1 ? tabSeg : null, ...cards.map((c) => c.node));
  const radar = radarPanel(world);

  // 사건 기록: 기본은 중요한 것만 (다른 팀끼리 추월은 숨김)
  if (!live.logFilter) live.logFilter = 'key';
  const logList = el('ol', 'event-log');
  const filterBtns = {};
  const filterSeg = box('seg log-filter');
  for (const [id, label] of LOG_FILTERS) {
    const b = el('button', 'seg-btn', label);
    b.type = 'button';
    b.addEventListener('click', () => { live.logFilter = id; shownEvents = -1; refreshLog(); });
    filterBtns[id] = b;
    filterSeg.appendChild(b);
  }
  const logPanel = box('panel race-log', box('log-head', secTitle('EVENTS', '사건 기록'), filterSeg), logList);

  // 세로 화면: 맵 → 조작 → 순위 → 레이더 → 사건 기록 (한 줄로, CSS order)
  // 가로 화면: 왼쪽(맵·순위) / 오른쪽(조작·레이더·사건 기록)
  const layout = box(`race-layout${onboard ? ' race-layout-ob' : ''}`,
    box('race-col race-col-main', mapPanel, standingsPanel),
    box('race-col race-col-side', controlPanel, radar.node, logPanel));
  root.appendChild(layout);

  // 판단 칸 (자동 멈춤 때 화면 아래쪽에 고정)
  const decisionBox = box('decision-sheet');
  root.appendChild(decisionBox);

  // 드라이버 모드: 화면 아래 고정 조작 막대 (5단계-22). 스크롤해도 페이스·피트 요청·멈춤을 바로 누를 수 있다
  const dock = driverMode ? raceDock() : null;
  if (dock) {
    root.appendChild(dock.node);
    root.classList.add('has-dock');
  }
  function raceDock() {
    const car = controlledCar(race);
    const paceBtns = {};
    const paceSeg = box('seg dock-pace');
    for (const id of PACE_ORDER) {
      const b = el('button', `seg-btn num pace-${id}`, PACE_SHORT[id]);
      b.type = 'button';
      b.setAttribute('aria-label', world.balance.paceModes[id].name);
      b.addEventListener('click', () => { setPaceMode(race, car.driverId, id); onCommand(); });
      paceBtns[id] = b;
      paceSeg.appendChild(b);
    }
    const pit = el('button', 'btn btn-primary dock-pit');
    pit.type = 'button';
    pit.addEventListener('click', () => {
      const r = requestPit(world, race, car.driverId);
      live.pitAnswer = { lap: race.lap + 1, ...r };
      onCommand();
    });
    const play = el('button', 'btn btn-ghost dock-play');
    play.type = 'button';
    play.addEventListener('click', () => pauseBtn.click());
    const node = box('race-dock', paceSeg, pit, play);
    function refresh() {
      const lapNo = race.lap + 1;
      const done = race.finished || car.status !== 'running';
      node.hidden = done;
      if (done) return;
      for (const id of PACE_ORDER) {
        paceBtns[id].className = `seg-btn${car.paceMode === id ? ' seg-on' : ''}`;
        paceBtns[id].setAttribute('aria-pressed', String(car.paceMode === id));
      }
      const asked = (race.pitRequests || []).some((r) => r.lap === lapNo);
      const a = live.pitAnswer;
      pit.disabled = !!car.pendingPit || asked || lapNo >= race.totalLaps;
      if (car.pendingPit) setChildren(pit, el('span', 'num', `IN L${lapNo}`));
      else if (a && a.lap === lapNo && !a.accepted) setChildren(pit, el('span', null, '거절됨'));
      else setChildren(pit, icon('radio', 18), el('span', 'num', 'PIT'));
      pit.setAttribute('aria-label', car.pendingPit ? `${lapNo}랩 끝에 피트인` : '피트 요청');
      setChildren(play, icon(live.paused ? 'play' : 'pause', 20));
      play.setAttribute('aria-label', live.paused ? '계속' : '일시정지');
    }
    return { node, refresh };
  }

  // ---------- 화면 갱신 ----------
  let shownEvents = -1;
  let shownAlerts = null;

  function refreshControls() {
    const done = race.finished;
    if (dock) dock.refresh();
    refreshTicker();
    lapNow.textContent = String(Math.min(race.lap, race.totalLaps));
    if (done) statusText.textContent = '체커기! 레이스 종료';
    else if (race.lap === 0) statusText.textContent = live.paused ? '출발 대기' : '출발!';
    else statusText.textContent = live.inPitGame ? '피트스톱' : live.paused ? '일시정지' : '';
    statusText.className = `race-status${done ? ' race-done' : ''}`;
    const now = weatherNow(world, race);
    const wx = weatherNowLabel(now, race.weather.sky);
    setChildren(wxChip, icon(now.rain >= 2 ? 'cloud-rain' : now.rain === 1 ? 'cloud-drizzle' : race.weather.sky === 'sunny' && now.wetness === 0 ? 'sun' : 'cloud', 16),
      el('span', null, `${wx.label}${now.wetness > 0 ? ` · 젖음 ${now.wetness}%` : ''}`));
    wxChip.className = `wx-chip${now.rain > 0 ? ' wx-rain' : now.wetness > 0 ? ' wx-wet' : ''}`;
    const flag = done ? null : race.redFlag ? ['적색기', 'flag-red', '적색기'] : race.safetyCar.lapsLeft > 0 ? ['SC', '', '세이프티카'] : race.vsc && race.vsc.lapsLeft > 0 ? ['VSC', '', '가상 세이프티카'] : race.yellowLap === race.lap + 1 ? ['황색기', 'flag-yellow', '황색기'] : null;
    scChip.style.display = flag ? '' : 'none';
    if (flag) {
      setChildren(scChip, icon('flag', 14), el('span', 'num', flag[0]));
      scChip.title = flag[2];
      scChip.setAttribute('aria-label', flag[2]);
      scChip.className = `sc-chip${flag[1] ? ` ${flag[1]}` : ''}`;
    }
    if (done) {
      setChildren(controls, resultBtn);
      return;
    }
    if (onboard) onboard.wake();
    setChildren(pauseBtn, icon(live.paused ? 'play' : 'pause', 18), el('span', 'pause-label', live.paused ? (race.lap === 0 ? '출발' : '계속') : '일시정지'));
    setChildren(autoIcon, icon(autoPauseOn() ? 'bell' : 'bell-off', 18));
    autoState.textContent = autoPauseOn() ? 'ON' : 'OFF';
    autoBtn.setAttribute('aria-checked', autoPauseOn() ? 'true' : 'false');
    autoBtn.classList.toggle('auto-on', autoPauseOn());
    for (const id of Object.keys(speedBtns)) {
      speedBtns[id].className = `seg-btn${live.speed === id ? ' seg-on' : ''}`;
      speedBtns[id].setAttribute('aria-pressed', live.speed === id ? 'true' : 'false');
    }
    if (controls.firstChild !== pauseBtn) setChildren(controls, pauseBtn, speedSeg, autoBtn, skipBtn);
  }

  /** 온보드 아래 무전 한 줄: 팀이 묻는 중이면 그 질문, 아니면 최근 2랩 안의 무전 */
  function refreshTicker() {
    if (!ticker) return;
    const msgs = race.radio || [];
    const last = msgs[msgs.length - 1];
    let text = '';
    let lap = '';
    let cls = 'race-ticker';
    if (race.radioCall && !race.finished) {
      text = `${radioText(world, names, { type: 'call', kind: race.radioCall.kind, lap: race.lap }).replace(/"/g, '')} · 눌러서 고르기`;
      cls += ' ticker-call';
    } else if (last && last.lap >= race.lap - 2) {
      text = radioText(world, names, last).replace(/^"|"$/g, '');
      lap = `L${last.lap}`;
    } else {
      text = '팀 무전 대기 중';
      cls += ' ticker-quiet';
    }
    ticker.className = cls;
    setChildren(ticker, icon('radio', 18), el('span', 'ticker-text', text), lap ? el('span', 'ticker-lap num', lap) : null);
  }

  function refreshTable() {
    const rows = getLiveStandings(race);
    const frag = document.createDocumentFragment();
    const meIdx = driverMode ? rows.findIndex((r) => r.car.driverId === race.controlledDriverId) : -1;
    const near = (i) => meIdx < 0 || i === 0 || Math.abs(i - meIdx) <= NEAR_ROWS;
    const nearOnly = meIdx >= 0 && !live.standingsAll;
    standingsPanel.classList.toggle('near-only', nearOnly);
    if (standingsToggle) standingsToggle.textContent = live.standingsAll ? '내 근처만 보기' : `전체 보기 (${rows.length}명)`;
    let mineRow = null;
    rows.forEach(({ car, interval }, i) => {
      // 선두와 내 근처 사이가 떨어져 있으면 "···" 줄 (근처만 볼 때만 보인다)
      if (meIdx >= 0 && i > 0 && near(i) && !near(i - 1)) {
        const gapTr = el('tr', 'row-skip');
        const td = el('td', null, '···');
        td.colSpan = 5;
        gapTr.appendChild(td);
        frag.appendChild(gapTr);
      }
      const t = teamById(world, car.teamId);
      const out = car.status === 'dnf';
      const mine = driverMode ? car.driverId === race.controlledDriverId : car.isPlayer;
      const mate = driverMode && !mine && teamIds.includes(car.driverId);
      const tr = el('tr', `${mine ? 'row-mine' : ''}${mate ? 'row-mate' : ''}${out ? ' row-out' : ''}${near(i) ? '' : ' row-far'}`.trim() || null);
      if (mine) mineRow = tr;
      const pos = el('td', 'num pos-cell', car.status === 'dsq' ? '실격' : out ? '-' : String(car.position));
      pos.style.boxShadow = `inset 5px 0 0 ${t.color}`;
      tr.appendChild(pos);
      const name = el('td');
      name.appendChild(teamTag(t, names.get(car.driverId)));
      if (mate) name.appendChild(el('span', 'mate-flag', '팀메이트'));
      if (car.pendingPit) name.appendChild(el('span', 'pit-flag', 'IN'));
      tr.appendChild(name);
      let gap = i === 0 ? '선두' : `+${(interval || 0).toFixed(1)}`;
      if (race.lap === 0) gap = '-';
      if (out) gap = 'DNF';
      const gapTd = el('td', out ? 'status-bad num' : 'num', gap);
      if (out) gapTd.title = `리타이어 (${car.retiredLap}랩)`;
      tr.appendChild(gapTd);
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
    // 순위표 칸이 스스로 스크롤될 때(넓은 가로 화면): 내 줄이 안 보이면 가운데로
    const sc = standingsPanel;
    if (mineRow && sc.scrollHeight > sc.clientHeight + 1) {
      const rowTop = mineRow.getBoundingClientRect().top - sc.getBoundingClientRect().top;
      if (rowTop < 40 || rowTop + mineRow.offsetHeight > sc.clientHeight) sc.scrollTop = Math.max(0, sc.scrollTop + rowTop - sc.clientHeight / 2);
    }
  }

  function refreshTabs() {
    cards.forEach((c, i) => {
      const on = team.drivers[i].id === live.driverTab;
      c.node.style.display = on || cards.length === 1 ? '' : 'none';
      if (!tabBtns[i]) return;
      tabBtns[i].className = `seg-btn driver-tab${on ? ' seg-on' : ''}`;
      tabBtns[i].setAttribute('aria-pressed', on ? 'true' : 'false');
      const car = race.cars.find((x) => x.driverId === team.drivers[i].id);
      const sub = tabBtns[i].lastChild;
      if (car.status === 'dnf') sub.textContent = '리타이어';
      else if (car.status === 'dsq') sub.textContent = '실격';
      else sub.textContent = `${car.position}위 · ${world.tyres.compounds[car.tyre].shortName || world.tyres.compounds[car.tyre].name} ${Math.round(car.wear)}%${car.pendingPit ? ' · IN' : ''}`;
    });
  }

  function refreshLog() {
    for (const [id] of LOG_FILTERS) {
      filterBtns[id].className = `seg-btn${live.logFilter === id ? ' seg-on' : ''}`;
      filterBtns[id].setAttribute('aria-pressed', live.logFilter === id ? 'true' : 'false');
    }
    if (race.events.length === shownEvents) return;
    shownEvents = race.events.length;
    const list = race.events.filter((e) => logShows(e, live.logFilter, teamIds)).slice(-LOG_LIMIT).reverse();
    if (!list.length) {
      setChildren(logList, el('li', 'event-empty', race.events.length ? '고른 종류의 사건이 아직 없어요.' : '아직 사건이 없어요.'));
      return;
    }
    const frag = document.createDocumentFragment();
    for (const e of list) frag.appendChild(eventItem(world, names, teamIds, e));
    setChildren(logList, frag);
  }

  function refreshAlerts() {
    const list = raceAlerts(world, race, myIds).filter((a) => !(driverMode && a.type === 'wetStart'));
    const items = list.map((a) => alertItem(world, names, a));
    // 같은 알림을 랩마다 다시 읽지 않게, 글이 바뀔 때만 바꾼다
    const text = items.map((n) => n.textContent).join('|');
    if (text === shownAlerts) return;
    shownAlerts = text;
    setChildren(alertBox, ...items);
  }

  /** 판단 칸: 왜 멈췄는지, 내 드라이버마다 추천과 피트인/그대로 버튼, 계속 버튼 */
  function refreshDecision() {
    const dp = live.decision;
    const show = !!dp && live.paused && !race.finished;
    root.classList.toggle('has-decision', show);
    if (!show) {
      setChildren(decisionBox);
      return;
    }
    if (race.redFlag) {
      setChildren(decisionBox, ...redFlagDecision(dp));
      return;
    }
    if (dp.driverMode && race.radioCall && !neutralState(race)) {
      setChildren(decisionBox, ...radioCallDecision());
      return;
    }
    if (dp.driverMode) {
      setChildren(decisionBox, ...driverDecision(dp));
      return;
    }
    const parts = [];
    parts.push(box('decision-head',
      el('strong', 'decision-title', decisionTitle(world, dp)),
      el('span', 'decision-sub', `랩 ${dp.lap}에서 멈췄어요. 피트인할지 고른 뒤 ▶ 계속을 누르세요. (지금 고르면 다음 랩 끝(랩 ${dp.lap + 1})에 들어가요)`)));
    // 판단할 때 볼 수 있게 작은 기상 레이더 (비가 올 때만)
    if (race.weather.wetRace || race.weather.rainByLap.some((r) => r > 0)) {
      const mini = radarPanel(world, true);
      mini.refresh(race);
      parts.push(mini.node);
    }
    for (const d of dp.drivers) {
      const car = race.cars.find((c) => c.driverId === d.driverId);
      if (!car || car.status !== 'running') continue;
      const t = teamById(world, car.teamId);
      const chosen = car.pendingPit ? car.pendingPit.tyre : null;
      const row = box('decision-row');
      const info = box('decision-info',
        teamTag(t, names.get(d.driverId)),
        box('decision-now', el('span', null, '지금 '), tyreTag(world, car.tyre), el('span', null, ` 마모 ${Math.round(car.wear)}%`)),
        el('span', `decision-advice${d.pit ? ' advice-pit' : ''}`, adviceText(world, d)));
      row.appendChild(info);
      const pitBtn = el('button', `btn ${chosen === d.suggest ? 'btn-primary' : 'btn-ghost'} decision-btn`);
      pitBtn.type = 'button';
      pitBtn.appendChild(el('span', null, '피트인 '));
      pitBtn.appendChild(tyreTag(world, d.suggest));
      pitBtn.appendChild(el('span', null, ` ${world.tyres.compounds[d.suggest].name}`));
      pitBtn.addEventListener('click', () => { callDecisionPit(world, race, d); onCommand(); });
      const stayBtn = button('그대로', () => { cancelPit(race, d.driverId); onCommand(); }, chosen ? 'ghost' : 'primary');
      stayBtn.classList.add('decision-btn');
      row.appendChild(box('decision-actions', pitBtn, stayBtn));
      row.appendChild(el('p', 'decision-chosen', chosen
        ? `선택: 피트인 → ${world.tyres.compounds[chosen].name}${chosen !== d.suggest ? ' (조작 패널에서 고름)' : car.pendingPit.keepPlan ? ' · 남은 피트 계획도 새로 세웠어요' : ''}`
        : '선택: 그대로 (다른 타이어는 아래 조작 패널의 "이번 랩 끝에 피트인")'));
      parts.push(row);
    }
    const go = button('▶ 계속', () => {
      live.paused = false;
      live.decision = null;
      refreshControls();
      refreshDecision();
      schedule(0);
    }, 'primary');
    go.classList.add('decision-go');
    parts.push(box('decision-foot', go,
      el('span', 'hint', autoPauseOn() ? '이런 순간마다 자동으로 멈춰요. 위쪽 "자동 멈춤" 버튼으로 끌 수 있어요.' : '자동 멈춤이 꺼져 있어요.')));
    setChildren(decisionBox, ...parts);
  }

  /** 팀 무전 선택 판단 칸 (5단계-22): 팀이 묻는 말과 고를 버튼. 누르면 바로 다시 달린다 */
  function radioCallDecision() {
    const call = race.radioCall;
    const parts = [box('decision-head',
      el('strong', 'decision-title', '팀 무전 · 지금 정해야 해요'),
      el('span', 'decision-sub', '아래 버튼 중 하나를 누르면 바로 다시 달려요. (▶ 계속을 누르면 팀이 정한 기본 답으로 가요)'))];
    parts.push(radioCallBox(world, race, names, call, () => {
      live.paused = false;
      live.decision = null;
      onCommand();
      refreshControls();
      refreshDecision();
      schedule(0);
    }));
    const go = button('▶ 계속 (기본 답)', () => {
      live.paused = false;
      live.decision = null;
      refreshControls();
      refreshDecision();
      schedule(0);
    });
    go.classList.add('decision-go');
    parts.push(box('decision-foot', go));
    return parts;
  }

  /** 적색기 판단 칸: 내 드라이버마다 재출발 타이어 고르기 (공짜 교체). 고르지 않으면 팀이 고른 타이어 */
  function redFlagDecision(dp) {
    const rf = race.redFlag;
    const parts = [box('decision-head',
      el('strong', 'decision-title', decisionTitle(world, dp) || '🟥 적색기! 레이스 중단'),
      el('span', 'decision-sub', '모두 피트 레인에 줄을 섰어요. 재출발 때 타이어를 공짜로 바꿔요. 끼울 타이어를 고른 뒤 ▶ 계속을 누르면 순서대로 다시 출발해요.'))];
    const ids = driverMode ? [controlledCar(race) && controlledCar(race).driverId].filter(Boolean) : myIds;
    for (const id of ids) {
      const car = race.cars.find((c) => c.driverId === id);
      if (!car || car.status !== 'running') continue;
      const team = redFlagTeamTyre(world, race, id);
      const picked = rf.tyres[id] || team;
      const kinds = Object.keys(world.tyres.compounds).filter((t) => world.tyres.compounds[t].dry === world.tyres.compounds[team].dry);
      const btns = kinds.map((t) => {
        const b = el('button', `btn ${picked === t ? 'btn-primary' : 'btn-ghost'} decision-btn`);
        b.type = 'button';
        b.append(tyreTag(world, t), el('span', null, ` ${world.tyres.compounds[t].name}${t === team ? ' (팀 추천)' : ''}`));
        b.setAttribute('aria-pressed', String(picked === t));
        b.addEventListener('click', () => { setRedFlagTyre(world, race, id, t); onCommand(); });
        return b;
      });
      parts.push(box('decision-row',
        box('decision-info',
          teamTag(teamById(world, car.teamId), names.get(id)),
          box('decision-now', el('span', null, `${car.position}위 · 지금 `), tyreTag(world, car.tyre), el('span', null, ` 마모 ${Math.round(car.wear)}%`))),
        box('decision-actions', ...btns),
        el('p', 'decision-chosen ok-text', `재출발 타이어: ${world.tyres.compounds[picked].name} (새 타이어)`)));
    }
    const go = button('▶ 계속 (재출발)', () => {
      live.paused = false;
      live.decision = null;
      refreshControls();
      refreshDecision();
      schedule(0);
    }, 'primary');
    go.classList.add('decision-go');
    parts.push(box('decision-foot', go));
    return parts;
  }

  /** 드라이버 모드 판단 칸: 세이프티카가 나왔다는 것, 내 타이어·팀 계획, 📻 피트 요청, 계속 */
  function driverDecision(dp) {
    const car = controlledCar(race);
    const lapNo = race.lap + 1;
    const asked = (race.pitRequests || []).some((r) => r.lap === lapNo);
    const nameOf = (id) => world.tyres.compounds[id].name;
    const scName = neutralState(race) === 'vsc' ? '가상 세이프티카(VSC)' : '세이프티카';
    const parts = [box('decision-head',
      el('strong', 'decision-title', decisionTitle(world, dp)),
      el('span', 'decision-sub', `랩 ${dp.lap}에서 멈췄어요. ${scName} 때 들어가면 시간을 덜 잃어요. 끼울 타이어를 고르고, 들어가고 싶으면 피트 요청, 들어가기 싫으면 밖에 남기를 누른 뒤 ▶ 계속을 누르세요.`))];
    const plan = car.pendingPit
      ? `팀 계획: ${lapNo}랩 끝에 피트인 · 남은 전략은 새 타이어에 맞게 다시 짜요`
      : car.plan.length ? `팀 계획: ${car.plan.map((x) => `${x.lap}랩 ${nameOf(x.tyre)}`).join(' → ')}` : '팀 계획: 남은 피트 없음';
    const info = box('decision-info',
      teamTag(teamById(world, car.teamId), names.get(car.driverId)),
      box('decision-now', el('span', null, '지금 '), tyreTag(world, car.tyre), el('span', null, ` ${car.tyreLaps}랩째 · 마모 ${Math.round(car.wear)}%`)),
      el('span', 'decision-advice', plan));
    const req = button('피트 요청', () => {
      const r = requestPit(world, race, car.driverId);
      live.pitAnswer = { lap: lapNo, ...r };
      onCommand();
    }, 'primary');
    req.classList.add('decision-btn');
    req.disabled = !!car.pendingPit || asked;
    const a = live.pitAnswer;
    const odds = pitRequestOdds(world, race, car.driverId);
    let answer = odds ? `${pitOddsText(world, odds)} 받아들이면 ${lapNo}랩 끝에 들어가요.` : '';
    let cls = `decision-chosen${odds && odds.agree ? ' ok-text' : ''}`;
    if (car.pendingPit) {
      answer = `✅ ${pitAcceptText(car.pendingPit)} ${lapNo}랩 끝에 들어와요.`;
      cls += ' ok-text';
    } else if (a && a.lap === lapNo && !a.accepted) {
      answer = '❌ 팀이 계획대로 간다고 합니다.';
      cls += ' warning-text';
    }
    const stay = button(car.stayOut ? '↩ 팀에 맡기기' : '밖에 남기 (피트 안 함)', () => {
      setStayOut(world, race, car.driverId, !car.stayOut);
      live.pitAnswer = null;
      onCommand();
    });
    stay.classList.add('decision-btn');
    if (car.stayOut) {
      answer = `이번 ${scName} 동안 밖에 남아요. 팀이 불러들이지 않아요 (타이어가 아주 닳으면 예외).`;
      cls = 'decision-chosen ok-text';
    } else if (!car.pendingPit && teamScPitLikely(world, race, car.driverId)) {
      answer = `팀 생각: 이번 ${scName} 때 불러들일 수 있어요. 싫으면 "밖에 남기"를 누르세요. ${answer}`;
    }
    const wishPick = tyreWishPicker(world, race, car.driverId, onCommand);
    wishPick.refresh();
    const row = box('decision-row', info, wishPick.node, box('decision-actions', req, stay), el('p', cls, answer));
    parts.push(row);
    const go = button('▶ 계속', () => {
      live.paused = false;
      live.decision = null;
      refreshControls();
      refreshDecision();
      schedule(0);
    }, 'primary');
    go.classList.add('decision-go');
    parts.push(box('decision-foot', go, el('span', 'hint', '세이프티카·VSC·적색기 때 자동으로 멈춰요. 위쪽 "자동 멈춤" 스위치로 끌 수 있어요.')));
    return parts;
  }

  function refreshAll() {
    refreshDecision();
    refreshControls();
    refreshAlerts();
    if (track) track.refresh(race, SPEEDS[live.speed] * 0.85);
    if (onboard) onboard.refresh(race, SPEEDS[live.speed]);
    radar.refresh(race);
    refreshTable();
    refreshLog();
    cards.forEach((c) => c.refresh());
    refreshTabs();
  }

  function afterLap() {
    refreshAll();
  }

  // 사용자가 지시를 내리면 바로 다시 그린다
  function onCommand() {
    if (dock) dock.refresh();
    refreshTicker();
    refreshDecision();
    refreshAlerts();
    refreshTable();
    cards.forEach((c) => c.refresh());
    refreshTabs();
  }

  // ---------- 진행 타이머 ----------
  let timer = null;
  function stillHere() {
    return ctx.current === 'race' && ctx.race === live && document.body.contains(root);
  }
  function schedule(delay) {
    if (timer) clearTimeout(timer);
    // 온보드 피트 장면이 끝날 때까지 다음 랩을 기다린다 (일시정지 뒤 계속을 눌러도). 보기만, 결과는 같다
    const hold = onboard && live.view === 'onboard' ? onboard.holdMs() : 0;
    timer = setTimeout(tick, Math.max(delay === undefined ? SPEEDS[live.speed] : delay, hold));
  }
  let checkedLap = race.lap; // 판단이 필요한 사건을 이 랩 뒤부터 찾는다
  let lastAdvice = null; // 지난 랩 타이어 추천 (예보가 바뀌어 추천이 바뀌면 알린다)
  // 피트스톱 미니게임: 이번에 계산할 랩 끝에 내 차가 피트인하면, 계산 전에 차마다 한 번씩
  if (!live.pitGamesDone) live.pitGamesDone = {};
  function pitGamesFirst() {
    if (!pitGameOn() || driverMode) return false;
    const lapNo = race.lap + 1;
    const todo = playerPitsNext(race, myIds).filter((p) => !live.pitGamesDone[`${lapNo}:${p.driverId}`]);
    if (!todo.length) return false;
    live.paused = true;
    live.inPitGame = true;
    refreshControls();
    const next = () => {
      const p = todo.shift();
      if (!p) {
        live.inPitGame = false;
        live.paused = false;
        refreshControls();
        schedule(0);
        return;
      }
      live.pitGamesDone[`${lapNo}:${p.driverId}`] = true;
      const info = { driverId: p.driverId, name: names.get(p.driverId), color: team.color, tyreName: world.tyres.compounds[p.tyre].name };
      pitGame(world, race, info, (grades) => {
        if (grades) setPitGame(world, race, p.driverId, grades);
        next();
      });
    };
    next();
    return true;
  }

  function tick() {
    timer = null;
    if (!stillHere() || live.paused || race.finished) return;
    if (pitGamesFirst()) return;
    stepLap(world, race);
    const dp = !autoPauseOn() ? null : driverMode ? driverPauseReason(race, checkedLap) : raceDecision(world, race, myIds, checkedLap, lastAdvice);
    checkedLap = race.lap;
    lastAdvice = tyreAdvice(world, race, myIds);
    if (dp) {
      live.paused = true;
      live.decision = dp;
    }
    afterLap();
    if (!race.finished && !live.paused) schedule();
  }

  refreshAll();
  if (!live.paused && !race.finished) schedule();
  return root;
}

/** 판단 칸 제목: 왜 멈췄는지 */
function decisionTitle(world, dp) {
  const texts = [];
  for (const e of dp.reasons) {
    if (e.type === 'safetyCar') texts.push(`🚨 세이프티카 출동! 피트 손실 약 ${e.normalPitLoss}초 → ${e.pitLoss}초`);
    else if (e.type === 'vsc') texts.push(`🟡 가상 세이프티카(VSC)! 피트 손실 약 ${e.normalPitLoss}초 → ${e.pitLoss}초`);
    else if (e.type === 'redFlag') texts.push(e.reason === 'rain' ? '🟥 적색기! 비가 너무 많이 와서 레이스 중단' : '🟥 적색기! 큰 사고로 레이스 중단');
    else if (e.type === 'trackSoon') {
      let sky;
      if (e.rainNext > e.rainNow) sky = e.rainNow === 0 ? '🌧 비가 오기 시작해요' : '🌧 비가 강해지고 있어요';
      else if (e.rainNext === 0) sky = e.rainNow === 0 ? '☁ 노면이 마르고 있어요' : '☁ 비가 그치고 노면이 마르고 있어요';
      else if (e.rainNext === e.rainNow) sky = '🌧 비가 계속 와서 노면이 젖고 있어요';
      else sky = '🌦 비가 약해지고 있어요';
      texts.push(`📻 팀 무전: ${sky}. 다음 랩부터 ${TYRE_KIND_NAME[e.kind]}가 맞을 거예요`);
    } else if (e.type === 'radarChange') {
      texts.push(`📡 기상 레이더: 예보가 바뀌었어요. 지금 타이어로 버티면 손해가 커요`);
    }
  }
  return [...new Set(texts)].join(' · ');
}

/** 판단 칸 추천 문구 */
function adviceText(world, d) {
  const name = world.tyres.compounds[d.suggest].name;
  if (d.why === 'wrongTyre') {
    if (d.gain < 5 && world.tyres.compounds[d.tyre].dry) return `추천: 피트인 → ${name} (시간은 비슷하지만, 젖은 노면에서 마른 타이어로 버티면 사고 위험이 커요)`;
    return `추천: 피트인 → ${name} (지금 타이어는 곧 노면에 안 맞아요. 바꾸면 약 ${d.gain}초 이득 예상)`;
  }
  if (d.why === 'shortChange') {
    const when = d.within ? `랩 ${d.back - d.within}~${d.back + d.within}쯤` : `랩 ${d.back}`;
    return `추천: 그대로 (레이더 예보: ${when} 다시 지금 타이어가 맞는 노면이 돼요. 두 번 들어가는 것보다 버티는 게 나아요)`;
  }
  if (d.why === 'notWorth') return '추천: 그대로 (바꿔도 아낄 시간이 피트에서 잃는 시간보다 적어요)';
  if (d.why === 'rainSoon') return `추천: 마른 타이어로 피트하지 마세요 (레이더: 랩 ${d.back}쯤 노면이 젖어요. 지금 들어가면 비 올 때 또 들어와야 해요. 비가 오면 바로 인터로)`;
  if (d.why === 'scPlanned') return `추천: 피트인 → ${name} (곧 들어올 계획이었어요. 지금 들어가면 싸요)`;
  if (d.why === 'scWorn') return `추천: 피트인 → ${name} (타이어가 많이 닳았어요)`;
  if (d.why === 'late') return '추천: 그대로 (남은 랩이 적어요)';
  if (d.why === 'worn') return '추천: 그대로 (타이어가 닳았지만 피트 계획대로 가요)';
  return '추천: 그대로 (타이어가 아직 괜찮아요)';
}

// 모두에게 중요한 사건 (사건 기록에서 눈에 띄게)
// 사건 기록 거르기: 중요한 것(날씨·세이프티카·DRS·리타이어·실격 + 내 팀 사건) / 내 팀 / 전체
const LOG_FILTERS = [['key', '중요'], ['mine', '내 팀'], ['all', '전체']];
const KEY_EVENTS = ['collision', 'incident', 'safetyCar', 'safetyCarIn', 'vsc', 'vscIn', 'redFlag', 'restart', 'yellow', 'rainStart', 'rainStop', 'rainHeavy', 'rainLight', 'trackChange', 'drs', 'dnf', 'dsq'];
function logShows(e, filter, myIds) {
  if (filter === 'all') return true;
  const mine = e.type === 'reaction' || myIds.includes(e.driverId) || (e.otherId && myIds.includes(e.otherId));
  if (filter === 'mine') return mine;
  return mine || KEY_EVENTS.includes(e.type);
}

const ALERT_EVENTS = ['safetyCar', 'safetyCarIn', 'vsc', 'vscIn', 'redFlag', 'restart', 'yellow', 'rainStart', 'rainStop', 'rainHeavy', 'rainLight', 'trackChange'];

/** 알림 한 줄 (raceAlerts 결과 하나) */
function alertItem(world, names, a) {
  if (a.type === 'safetyCar') {
    return box('race-alert alert-sc',
      el('strong', null, `🚨 세이프티카 출동! (${a.lapsLeft}랩 남음)`),
      el('span', null, ` 지금 피트인하면 유리해요: 피트 손실 약 ${a.normalPitLoss}초 → ${a.pitLoss}초. 추월 금지, 간격이 좁혀져요.`));
  }
  if (a.type === 'vsc') {
    return box('race-alert alert-sc',
      el('strong', null, `🟡 가상 세이프티카(VSC) (${a.lapsLeft}랩 남음)`),
      el('span', null, ` 모두 정해진 느린 속도로 달려 간격은 그대로예요. 추월 금지. 피트 손실 약 ${a.normalPitLoss}초 → ${a.pitLoss}초.`));
  }
  if (a.type === 'redFlag') {
    return box('race-alert alert-red',
      el('strong', null, '🟥 적색기: 레이스 중단'),
      el('span', null, ' 모두 피트 레인에 줄을 서요. 타이어를 공짜로 바꾸고 순서대로 다시 출발해요.'));
  }
  if (a.type === 'wetStart') {
    return box('race-alert alert-rain',
      el('strong', null, `🌧 비 오는 출발! (노면 젖음 ${a.wetness}%)`),
      el('span', null, ' 출발 전에 아래 조작 패널에서 출발 타이어를 바꿀 수 있어요.'));
  }
  if (a.type === 'wrongTyre') {
    return box('race-alert alert-rain',
      el('strong', null, `${names.get(a.driverId)}: 타이어가 노면에 안 맞아요.`),
      el('span', null, ` 지금은 ${TYRE_KIND_NAME[a.want]}가 랩당 약 ${a.loss.toFixed(1)}초 빨라요.`));
  }
  return box('race-alert', el('span', null, a.type));
}

/**
 * 2D 진행 막대: 한 바퀴를 가로 막대로, 선두가 오른쪽 끝. 차는 팀 색 점 (내 차는 크게, 순위 숫자).
 * 점은 한 번만 만들고 위치만 바꾼다 (부드럽게 움직이게).
 */
function trackBar(world, myIds) {
  const lane = box('track-lane');
  const scMark = el('span', 'track-sc', 'SC');
  lane.appendChild(scMark);
  const node = box('track-bar',
    lane,
    box('track-legend', el('span', null, '← 뒤처짐 (막대 전체 = 한 바퀴)'), el('span', null, '선두 →')));
  const dots = new Map();
  const last = new Map();

  function dotFor(entry) {
    let d = dots.get(entry.driverId);
    if (!d) {
      const t = teamById(world, entry.teamId);
      const mine = myIds.includes(entry.driverId);
      d = el('span', `track-dot${mine ? ' mine' : ''}`);
      d.style.background = t.color;
      lane.appendChild(d);
      dots.set(entry.driverId, d);
    }
    return d;
  }

  function refresh(race) {
    const map = getTrackMap(world, race);
    const seen = new Set();
    for (const entry of map) {
      seen.add(entry.driverId);
      const d = dotFor(entry);
      const x = 3 + entry.fraction * 85; // 왼쪽·오른쪽 끝을 남긴다 (오른쪽은 SC 표시 자리)
      const before = last.get(entry.driverId);
      // 한 바퀴 넘게 벌어져 반대편으로 넘어갈 때는 미끄러지지 않고 바로 옮긴다
      d.style.transition = before !== undefined && Math.abs(before - x) > 50 ? 'none' : '';
      d.style.left = `${x}%`;
      d.style.display = '';
      d.classList.toggle('in-pit', entry.inPit);
      if (d.classList.contains('mine')) d.textContent = String(entry.position);
      d.title = `${entry.position}위`;
      last.set(entry.driverId, x);
    }
    for (const [id, d] of dots) if (!seen.has(id)) d.style.display = 'none';
    scMark.style.display = race.safetyCar.lapsLeft > 0 && !race.finished ? '' : 'none';
  }

  return { node, refresh };
}

/** 사건 한 줄 */
function eventItem(world, names, myIds, e) {
  const mine = e.type === 'reaction' || myIds.includes(e.driverId) || (e.otherId && myIds.includes(e.otherId));
  const alert = ALERT_EVENTS.includes(e.type);
  const sc = ['safetyCar', 'safetyCarIn', 'vsc', 'vscIn', 'redFlag', 'restart', 'yellow'].includes(e.type);
  const li = el('li', `event${mine ? ' event-mine' : ''}${alert ? (sc ? ' event-alert-sc' : ' event-alert') : ''}`);
  li.appendChild(el('span', 'event-lap', `${e.lap}랩`));
  const tyreName = (id) => (world.tyres.compounds[id] ? world.tyres.compounds[id].name : id);
  let kind = '';
  let text = '';
  if (e.type === 'overtake') {
    kind = '추월';
    text = `${names.get(e.driverId)} → ${names.get(e.otherId)} 앞으로${e.drs ? ' (DRS)' : ''}`;
  } else if (e.type === 'drs') {
    kind = 'DRS';
    if (!e.on) text = '노면이 젖어서 DRS를 쓸 수 없어요';
    else if (e.reason === null && e.lap === 3) text = 'DRS를 쓸 수 있어요 (앞차와 1초 안이면 DRS 구간에서 자동으로 열려요)';
    else text = 'DRS를 다시 쓸 수 있어요';
  } else if (e.type === 'reaction') {
    kind = '스타트';
    text = e.jump
      ? `부정 출발! 신호가 꺼지기 전에 출발해서 내 드라이버 ${e.delta}초 손해`
      : `스타트 신호 반응 ${e.reaction.toFixed(3)}초 · 내 드라이버 ${e.delta < 0 ? `약 ${(-e.delta).toFixed(2)}초 이득` : e.delta > 0 ? `약 ${e.delta.toFixed(2)}초 손해` : '이득·손해 없음'}`;
  } else if (e.type === 'start') {
    kind = '스타트';
    const diff = e.from - e.to;
    text = `${names.get(e.driverId)} ${e.from}위 → ${e.to}위${diff > 0 ? ` (${diff}계단 상승)` : diff < 0 ? ` (${-diff}계단 하락)` : ''}`;
  } else if (e.type === 'collision') {
    kind = '충돌';
    text = collisionText(names, e);
  } else if (e.type === 'incident') {
    kind = '사고';
    text = incidentText(names, e);
  } else if (e.type === 'badStart') {
    kind = '스타트';
    text = `${names.get(e.driverId)} 출발 때 바퀴가 헛돌았어요 (${e.loss.toFixed(1)}초 손해)`;
  } else if (e.type === 'mistake') {
    kind = '실수';
    text = e.reason === 'lateBrake'
      ? `${names.get(e.driverId)} ${names.get(e.otherId)}를 추월하려다 브레이크를 늦게 밟아 코너를 지나쳤어요 (${e.loss.toFixed(1)}초 손해)`
      : `${names.get(e.driverId)} 브레이크가 잠겨 코너를 지나쳤어요 (${e.loss.toFixed(1)}초 손해)`;
  } else if (e.type === 'pit') {
    kind = '피트';
    const game = e.game === undefined ? '' : `, 미니게임 ${e.game <= 0 ? '−' : '+'}${Math.abs(e.game).toFixed(2)}초`;
    text = `${names.get(e.driverId)} · ${tyreName(e.from)} → ${tyreName(e.to)} (정비 ${e.service.toFixed(1)}초${e.vsc ? ', VSC 중' : e.underSC ? ', 세이프티카 중' : ''}${e.undercut ? ', 막혀서 먼저 들어옴(언더컷)' : ''}${e.repair === 'wing' ? ', 앞날개 교체' : e.repair === 'puncture' ? ', 펑크 난 타이어 교체' : ''}${game})`;
  } else if (e.type === 'noPit') {
    kind = '피트';
    text = `${names.get(e.driverId)} 요청으로 피트를 ${e.from}랩 → ${e.to}랩으로 미뤄요`;
  } else if (e.type === 'rainHold') {
    kind = '피트';
    text = `${names.get(e.driverId)} · 약 ${e.inLaps}랩 뒤 비 예보라 계획 피트를 미뤄요 (비가 오면 바로 인터로)`;
  } else if (e.type === 'fastestLap') {
    kind = '최고 랩';
    text = `${names.get(e.driverId)} ${formatTime(e.time)}`;
  } else if (e.type === 'dsq') {
    kind = '실격';
    text = `${names.get(e.driverId)} · 타이어 규정 위반`;
  } else if (e.type === 'dnf') {
    kind = '리타이어';
    text = `${names.get(e.driverId)} · ${RETIRE_REASON[e.reason] || e.reason}${e.reason === 'crash' ? ' 💥' : ''}`;
  } else if (e.type === 'safetyCar') {
    kind = 'SC';
    text = `세이프티카 출동! ${e.laps}랩 동안. 지금 피트인하면 유리 (피트 손실 약 ${e.normalPitLoss}초 → ${e.pitLoss}초)`;
  } else if (e.type === 'safetyCarIn') {
    kind = 'SC';
    text = '세이프티카가 들어가요. 다음 랩부터 다시 경주!';
  } else if (e.type === 'yellow') {
    kind = '황색기';
    text = `🟨 ${e.cause ? `${names.get(e.cause)} 사고 지점` : '사고 지점'} 황색기: 다음 랩 그 구간은 천천히, 추월 금지`;
  } else if (e.type === 'vsc') {
    kind = 'VSC';
    text = `🟡 가상 세이프티카 ${e.laps}랩${e.cause ? ` (${names.get(e.cause)} 차를 치우는 중)` : ''}. 간격 그대로, 추월 금지. 피트 손실 약 ${e.normalPitLoss}초 → ${e.pitLoss}초`;
  } else if (e.type === 'vscIn') {
    kind = 'VSC';
    text = 'VSC가 끝나요. 다음 랩부터 다시 경주!';
  } else if (e.type === 'redFlag') {
    kind = '적색기';
    text = e.reason === 'rain' ? '🟥 적색기! 비가 너무 많이 와서 레이스 중단. 모두 피트 레인에 줄을 서요' : `🟥 적색기! ${e.cause ? `${names.get(e.cause)} 큰 사고` : '큰 사고'}로 레이스 중단. 모두 피트 레인에 줄을 서요`;
  } else if (e.type === 'restart') {
    kind = '재출발';
    text = '타이어를 바꾸고 순서대로 다시 출발! (출발 대열처럼 간격이 좁아요)';
  } else if (e.type === 'rainStart') {
    kind = '날씨';
    text = e.rain >= 2 ? '🌧 강한 비가 내리기 시작했어요' : '🌦 비가 내리기 시작했어요';
  } else if (e.type === 'rainHeavy') {
    kind = '날씨';
    text = '🌧 비가 강해졌어요';
  } else if (e.type === 'rainLight') {
    kind = '날씨';
    text = '🌦 비가 약해졌어요';
  } else if (e.type === 'rainStop') {
    kind = '날씨';
    text = '☁ 비가 그쳤어요. 노면이 마르기 시작해요';
  } else if (e.type === 'trackChange') {
    kind = '노면';
    text = `이제 ${TYRE_KIND_NAME[e.kind] || e.kind}가 가장 빨라요`;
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
  const drsCount = (world.circuits.find((c) => c.id === race.circuitId) || {}).drsZones || 2;
  const node = box('panel driver-control');
  const compounds = Object.keys(world.tyres.compounds); // 소프트·미디엄·하드·인터미디어트·웨트
  const tyreLabel = (id) => world.tyres.compounds[id].shortName || world.tyres.compounds[id].name;

  const posText = el('span', 'card-sub');
  node.appendChild(box('card-head', teamTag(t, driver.name), posText));

  // 출발 타이어 (출발 전에만)
  const startBox = box('start-tyre');
  startBox.appendChild(el('p', 'field-label', '출발 타이어 (출발 전에만 바꿀 수 있어요)'));
  const startSeg = box('seg pit-seg');
  const startBtns = {};
  for (const id of compounds) {
    const b = el('button', 'seg-btn');
    b.type = 'button';
    b.style.setProperty('--tyre', world.tyres.compounds[id].color);
    b.appendChild(tyreTag(world, id));
    b.appendChild(el('span', 'seg-text', tyreLabel(id)));
    b.addEventListener('click', () => { setStartTyre(race, driver.id, id); onCommand(); });
    startBtns[id] = b;
    startSeg.appendChild(b);
  }
  startBox.appendChild(startSeg);
  node.appendChild(startBox);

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

  // 앞차 따라가기 (더티에어)
  node.appendChild(el('p', 'field-label', '앞차 따라가기'));
  const followSeg = box('seg');
  const followBtns = {};
  for (const [id, label] of FOLLOW_ORDER) {
    const b = el('button', 'seg-btn', label);
    b.type = 'button';
    b.addEventListener('click', () => { setFollowMode(race, driver.id, id); onCommand(); });
    followBtns[id] = b;
    followSeg.appendChild(b);
  }
  // 짧은 상태 한 줄 + "?"를 누르면 자세한 설명
  const followLine = el('span', 'rc-line');
  const helpBtn = el('button', 'help-btn', '?');
  helpBtn.type = 'button';
  helpBtn.setAttribute('aria-label', '더티에어·DRS 자세한 설명');
  helpBtn.setAttribute('aria-expanded', 'false');
  const followHint = el('p', 'hint rc-detail');
  followHint.style.display = 'none';
  helpBtn.addEventListener('click', () => {
    const open = followHint.style.display === 'none';
    followHint.style.display = open ? '' : 'none';
    helpBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  node.appendChild(box('follow-row', followSeg, helpBtn));
  node.appendChild(followLine);
  node.appendChild(followHint);

  // 이번 랩 피트인
  node.appendChild(el('p', 'field-label', '이번 랩 끝에 피트인'));
  const pitSeg = box('seg pit-seg');
  const pitBtns = {};
  for (const id of compounds) {
    const tyre = world.tyres.compounds[id];
    const b = el('button', 'seg-btn');
    b.type = 'button';
    b.style.setProperty('--tyre', tyre.color);
    b.setAttribute('aria-label', `${tyre.name}로 피트인`);
    b.appendChild(tyreTag(world, id));
    b.appendChild(el('span', 'seg-text', tyreLabel(id)));
    b.addEventListener('click', () => { callPit(race, driver.id, id); onCommand(); });
    pitBtns[id] = b;
    pitSeg.appendChild(b);
  }
  node.appendChild(pitSeg);
  const cancelBtn = button('취소', () => { cancelPit(race, driver.id); onCommand(); }, 'ghost');
  cancelBtn.classList.add('pit-cancel');
  const pitText = el('p', 'hint');
  node.appendChild(box('pit-note', pitText, cancelBtn));

  // 남은 피트 계획: 평소에는 접어 두고 요약만 (누르면 펼쳐서 고친다)
  const planDetails = el('details', 'plan-details');
  const planSummary = el('summary', 'plan-summary');
  planDetails.appendChild(planSummary);
  const planBox = el('div', 'plan-box');
  planDetails.appendChild(planBox);
  node.appendChild(planDetails);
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
    const key = `${race.lap}|${race.finished}|${car.status}|${JSON.stringify(car.plan)}`;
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
      for (const id of compounds) {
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
    const extra = suggestExtraStop(race, driver.id, world);
    const add = button('+ 피트 추가', () => {
      const s = suggestExtraStop(race, driver.id, world);
      if (s) editPlan((stops) => { stops.push(s); });
    }, 'ghost');
    add.disabled = race.finished || !extra || car.plan.length >= 3;
    parts.push(box('row', add));
    setChildren(planBox, ...parts);
  }

  function refresh() {
    const out = car.status === 'dnf';
    const done = race.finished || out;
    node.classList.toggle('control-out', out);
    if (out) posText.textContent = `리타이어 · ${car.retiredLap}랩 ${RETIRE_REASON[car.retireReason] || ''}`;
    else posText.textContent = car.status === 'dsq' ? '실격' : `${car.position}위 · 피트 ${car.pitStops.length}번`;
    startBox.style.display = race.lap === 0 && !race.finished ? '' : 'none';
    for (const id of compounds) {
      startBtns[id].className = `seg-btn${car.tyre === id ? ' seg-on' : ''}`;
      startBtns[id].setAttribute('aria-pressed', car.tyre === id ? 'true' : 'false');
    }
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
    const startNote = race.lap === 0 && !race.finished
      ? (car.paceMode === 'attack' ? ' · 출발이 빠르지만 바퀴가 헛돌거나 사고 날 위험이 커요' : car.paceMode === 'save' ? ' · 출발이 조금 느리지만 안전해요' : '')
      : '';
    paceHint.textContent = `${mode.name}: ${pace} · 타이어 마모 ${mode.wear}배${startNote}`;

    const rcs = racecraftStatus(world, race, driver.id);
    for (const [id] of FOLLOW_ORDER) {
      followBtns[id].className = `seg-btn${rcs.followMode === id ? ' seg-on' : ''}`;
      followBtns[id].setAttribute('aria-pressed', rcs.followMode === id ? 'true' : 'false');
      followBtns[id].disabled = done;
    }
    const net = rcs.dirty - rcs.slip;
    const netText = net >= 0.05 ? `합쳐서 랩당 약 ${net.toFixed(1)}초 손해` : net <= -0.05 ? `합쳐서 랩당 약 ${(-net).toFixed(1)}초 이득` : '합쳐서 비슷해요';
    const gapText = rcs.gapAhead === null ? '' : `앞차와 ${rcs.gapAhead.toFixed(1)}초 · `;
    const drsWhy = { early: '3랩부터 열려요', sc: '세이프티카 때문에 닫혀 있어요', vsc: 'VSC 때문에 닫혀 있어요', restart: '재출발 뒤 2랩 동안 닫혀 있어요', yellow: '황색기 때문에 닫혀 있어요', wet: '노면이 젖어서 닫혀 있어요' };
    const drsText = rcs.drs.on ? `DRS: 앞차 ${rcs.window}초 안이면 DRS 구간(이 서킷 ${drsCount}곳, 온보드에 DRS 표지판·지도에 초록 선)에서 열려 랩당 ${rcs.drsGain.toFixed(1)}초 빨라지고 추월이 쉬워져요` : `DRS: ${drsWhy[rcs.drs.reason] || '닫혀 있어요'}`;
    const drsNow = rcs.last && rcs.last.drs ? 'DRS 열림 · ' : '';
    let line = '';
    if (done) line = '';
    else if (race.lap === 0) line = 'DRS는 3랩부터 · 2랩부터 앞차 1초 안이면 더티에어';
    else if (rcs.gapAhead === null) line = `선두 · 깨끗한 공기`;
    else if (rcs.followMode === 'back') line = `앞차 ${rcs.gapAhead.toFixed(1)}초 · 거리 두는 중 (추월·DRS 없음)`;
    else if (rcs.near) line = `앞차 ${rcs.gapAhead.toFixed(1)}초 · ${rcs.last && rcs.last.drs ? 'DRS 열림' : rcs.drs.on ? 'DRS 가능' : 'DRS 닫힘'} · 더티에어 ${net >= 0.05 ? `랩당 −${net.toFixed(1)}초` : net <= -0.05 ? `슬립스트림 +${(-net).toFixed(1)}초` : '손익 비슷'}`;
    else line = `앞차 ${rcs.gapAhead.toFixed(1)}초 · 깨끗한 공기${rcs.drs.on ? '' : ' · DRS 닫힘'}`;
    followLine.textContent = line;
    followLine.className = `rc-line${rcs.near && rcs.last && rcs.last.drs ? ' rc-drs' : ''}`;
    helpBtn.style.display = done ? 'none' : '';
    if (done) followHint.textContent = '';
    else if (race.lap === 0) followHint.textContent = `2랩부터 앞차와 ${rcs.window}초 안이면 더티에어(손해)와 슬립스트림(이득)을 받아요. 이 서킷은 ${netText}. 첫 랩은 거리 두기도 없어요. DRS는 3랩부터 열려요.`;
    else if (rcs.gapAhead === null) followHint.textContent = `맨 앞이라 깨끗한 공기로 달려요. ${drsText}`;
    else if (rcs.followMode === 'back') followHint.textContent = `${gapText}앞차와 거리를 둬서 더티에어 손해·추가 마모가 없어요. 대신 추월하지 않고 DRS도 못 써요.`;
    else if (rcs.near) followHint.textContent = `${drsNow}${gapText}더티에어 랩당 ${rcs.dirty.toFixed(1)}초 손해·타이어 더 닳음, 슬립스트림 ${rcs.slip.toFixed(1)}초 이득 → ${netText}. ${drsText}`;
    else followHint.textContent = `${gapText}깨끗한 공기. ${rcs.window}초 안으로 붙으면 ${netText} (이 서킷 기준). ${drsText}`;

    const lastLap = race.lap + 1 >= race.totalLaps;
    for (const id of compounds) {
      const on = car.pendingPit && car.pendingPit.tyre === id;
      pitBtns[id].className = `seg-btn${on ? ' seg-on' : ''}`;
      pitBtns[id].disabled = done || lastLap;
    }
    cancelBtn.style.display = car.pendingPit && !done ? '' : 'none';
    if (out) pitText.textContent = '리타이어해서 더 이상 지시할 수 없어요.';
    else if (done) pitText.textContent = '레이스가 끝났어요.';
    else if (lastLap) pitText.textContent = '마지막 랩에는 피트인할 수 없어요.';
    else if (car.pendingPit) pitText.textContent = `${race.lap + 1}랩 끝에 ${world.tyres.compounds[car.pendingPit.tyre].name}로 갈아 끼워요.`;
    else pitText.textContent = '누르면 이번 랩 끝에 들어와요 (다음 계획 피트 대신).';

    const nameOf = (id) => world.tyres.compounds[id].name;
    planSummary.textContent = car.plan.length
      ? `남은 피트 계획 · ${car.plan.map((x) => `${x.lap}랩 ${nameOf(x.tyre)}`).join(', ')}`
      : '남은 피트 계획 · 없음';
    drawPlan();
    const rule = tyreRuleStatus(race, driver.id);
    ruleText.className = rule.waived ? 'ok-text small' : 'warning-text small';
    if (rule.waived) ruleText.textContent = !done ? '비가 와서 타이어 2종류 규정이 없어졌어요.' : '';
    else ruleText.textContent = !done && !rule.met && !rule.planned ? '⚠ 아직 두 번째 종류의 타이어를 안 썼어요. 이대로 끝나면 실격이에요.' : '';
  }

  return { node, refresh };
}

/**
 * 드라이버 모드 조작 패널 (5단계-3, 5단계-36 디자인): 내 드라이버 한 명. 페이스 모드, 피트 요청(팀이 신뢰도만큼 받아들임), 팀 계획, 팀 무전.
 * 긴 설명은 ? 버튼 안에 두고, 화면에는 숫자만 보여 준다.
 * 돌려주는 값: { node, refresh }
 */
function driverModeControl(ctx, live, driver, names, onCommand) {
  const { world } = ctx;
  const race = live.state;
  const car = controlledCar(race);
  const t = teamById(world, car.teamId);
  const node = box('panel driver-control drv-race-control');
  node.style.setProperty('--team', t.color);
  const nameOf = (id) => world.tyres.compounds[id].name;

  // 머리: 큰 순위 + 이름 + 피트 횟수·팀 계획 + 지금 타이어
  const posBig = el('span', 'rc-pos num');
  const posText = el('span', 'rc-sub');
  const tyreSlot = el('span', 'rc-tyre');
  node.appendChild(box('rc-head', posBig, box('rc-who', el('strong', 'rc-name', driver.name), posText), tyreSlot));

  // 마모 막대
  const bar = el('span', 'bar wear-bar');
  const fill = el('span', 'bar-fill');
  bar.appendChild(fill);
  const wearNum = el('span', 'rc-wear-num num');
  const wearLaps = el('span', 'rc-wear-laps num');
  const wearNote = el('p', 'rc-wear-note');
  node.append(box('rc-wear', el('span', 'rc-wear-label', '마모'), bar, wearNum, wearLaps), wearNote);

  // 페이스 모드
  const paceHint = el('p', 'hint');
  node.appendChild(secTitle('PACE', '페이스', helpToggle('페이스', paceHint)));
  node.appendChild(paceHint);
  const paceSeg = box('seg rc-pace');
  const paceBtns = {};
  for (const id of PACE_ORDER) {
    const m = world.balance.paceModes[id];
    const b = el('button', `seg-btn pace-${id}`);
    b.type = 'button';
    b.setAttribute('aria-label', m.name);
    b.append(el('span', 'rc-pace-name num', PACE_SHORT[id]), el('span', 'rc-pace-sub num', `마모 ×${m.wear.toFixed(1)}`));
    b.addEventListener('click', () => { setPaceMode(race, driver.id, id); onCommand(); });
    paceBtns[id] = b;
    paceSeg.appendChild(b);
  }
  node.appendChild(paceSeg);

  // 피트 요청
  const pitHelp = el('p', 'hint', '팀이 받아들이면 이번 랩 끝에 들어가요. 한 랩에 한 번 요청할 수 있어요. 타이어 칸의 숫자는 지금 들어가면 팀 계산 (+ 이득 / − 손해), TEAM = 팀 계획 타이어.');
  const pitOdds = el('p', 'hint');
  const pitSec = box('rc-section');
  pitSec.appendChild(secTitle('PIT REQUEST', '피트 요청', helpToggle('피트 요청', pitHelp, pitOdds)));
  pitSec.append(pitHelp, pitOdds);
  const wishPick = tyreWishPicker(world, race, driver.id, onCommand);
  pitSec.appendChild(wishPick.node);
  const calcNum = el('span', 'rc-stat-num num');
  const chanceNum = el('span', 'rc-stat-num num');
  const stats = box('rc-stats',
    box('rc-stat', el('span', 'rc-stat-label', '팀 계산'), calcNum),
    box('rc-stat', el('span', 'rc-stat-label', '수락 확률'), chanceNum));
  pitSec.appendChild(stats);
  const pitBtn = button('', () => {
    const r = requestPit(world, race, driver.id);
    live.pitAnswer = { lap: race.lap + 1, ...r };
    onCommand();
  }, 'primary');
  pitBtn.classList.add('drv-pit-btn', 'rc-cta');
  const pitAnswer = el('p', 'drv-pit-answer');
  pitAnswer.setAttribute('aria-live', 'polite');
  pitSec.append(pitBtn, pitAnswer);
  // 피트 미루기 요청 (5단계-28): "아직 들어가기 싫어요"를 팀에 알린다
  const noPitBtn = button('', () => {
    const r = requestNoPit(world, race, driver.id);
    live.noPitAnswer = { lap: race.lap + 1, ...r };
    onCommand();
  }, 'ghost');
  noPitBtn.classList.add('drv-pit-btn', 'rc-nopit');
  const noPitAnswer = el('p', 'drv-pit-answer');
  noPitAnswer.setAttribute('aria-live', 'polite');
  pitSec.append(noPitBtn, noPitAnswer, el('p', 'rc-once', '1랩에 1번'));
  node.appendChild(pitSec);

  // 팀 무전 선택 (멈춤이 꺼져 있을 때도 여기서 고를 수 있다)
  const callSlot = box('radio-call-slot');
  node.appendChild(callSlot);
  let shownCall = null;
  // 팀 무전
  const radioList = el('ol', 'radio-log');
  radioList.setAttribute('aria-live', 'polite');
  node.append(secTitle('TEAM RADIO', '팀 무전'), radioList);
  let shownRadio = -1;

  function refresh() {
    const out = car.status === 'dnf';
    const done = race.finished || out;
    node.classList.toggle('control-out', out);
    posBig.textContent = out ? 'OUT' : car.status === 'dsq' ? 'DSQ' : `P${car.position}`;
    setChildren(tyreSlot, tyreTag(world, car.tyre));
    const wear = Math.round(car.wear);
    const level = wearLevel(world, car.wear);
    wearNum.textContent = `${wear}%`;
    wearLaps.textContent = `L${car.tyreLaps}`;
    wearNum.className = `rc-wear-num num wear-${level}`;
    wearNote.textContent = level === 'over' ? '타이어가 너무 닳았어요!' : level === 'worn' ? '타이어가 느려지기 시작했어요' : '';
    wearNote.hidden = level === 'ok' || done;
    fill.style.width = `${Math.min(100, wear)}%`;
    fill.style.background = level === 'over' ? 'var(--danger)' : level === 'worn' ? 'var(--warn)' : 'var(--ok)';
    let plan;
    if (done) plan = '';
    else if (car.pendingPit) plan = ` · ${race.lap + 1}랩 끝 피트인`;
    else plan = car.plan.length ? ` · 팀 계획 ${car.plan.map((x) => `${x.lap}랩 ${nameOf(x.tyre)}`).join(' → ')}` : ' · 남은 피트 없음';
    if (out) posText.textContent = `리타이어 · ${car.retiredLap}랩 ${RETIRE_REASON[car.retireReason] || ''}`;
    else posText.textContent = car.status === 'dsq' ? '실격' : `피트 ${car.pitStops.length}번${plan}`;

    const mode = world.balance.paceModes[car.paceMode];
    for (const id of PACE_ORDER) {
      paceBtns[id].className = `seg-btn pace-${id}${car.paceMode === id ? ' seg-on' : ''}`;
      paceBtns[id].setAttribute('aria-pressed', car.paceMode === id ? 'true' : 'false');
      paceBtns[id].disabled = done;
    }
    const pace = mode.pace < 0 ? `랩당 약 ${Math.abs(mode.pace)}초 빠름` : mode.pace > 0 ? `랩당 약 ${mode.pace}초 느림` : '기본 속도';
    paceHint.textContent = `${mode.name}: ${pace} · 타이어 마모 ${mode.wear}배. 공격은 빠르지만 타이어가 빨리 닳고, 절약은 느리지만 타이어를 아껴요.`;

    const lapNo = race.lap + 1;
    const asked = (race.pitRequests || []).some((r) => r.lap === lapNo);
    const lastLap = lapNo >= race.totalLaps;
    pitBtn.disabled = done || lastLap || !!car.pendingPit || asked;
    const tc = wishPick.refresh();
    const pick = tc ? (tc.wish || tc.team) : null;
    setChildren(pitBtn, icon('radio', 20), el('span', null, car.pendingPit ? `${lapNo}랩 끝 피트인` : '피트 요청'), pick && !car.pendingPit ? el('span', 'rc-cta-tyre', `· ${nameOf(pick)}`) : null);
    const odds = !done && !lastLap ? pitRequestOdds(world, race, driver.id) : null;
    stats.hidden = done || !odds || !!car.pendingPit;
    if (odds) {
      calcNum.textContent = odds.gain === null || odds.gain === undefined ? '-' : `${odds.gain > 0 ? '+' : odds.gain < 0 ? '−' : '±'}${Math.abs(odds.gain).toFixed(1)}s`;
      calcNum.className = `rc-stat-num num${odds.gain > 0 ? ' ok-text' : odds.gain < 0 ? ' warning-text' : ''}`;
      chanceNum.textContent = `${odds.agree ? 100 : odds.chance}%`;
      pitOdds.textContent = pitOddsText(world, odds);
    } else pitOdds.textContent = '';
    const a = live.pitAnswer;
    pitAnswer.className = 'drv-pit-answer';
    pitAnswer.textContent = '';
    if (done) pitAnswer.textContent = '';
    else if (car.pendingPit) {
      pitAnswer.textContent = `${pitAcceptText(car.pendingPit)} ${lapNo}랩 끝에 들어와요.`;
      pitAnswer.classList.add('ok-text');
    } else if (a && a.lap === lapNo && !a.accepted) {
      pitAnswer.textContent = '팀: 계획대로 가요.';
      pitAnswer.classList.add('warning-text');
    } else if (lastLap) pitAnswer.textContent = '마지막 랩에는 피트인할 수 없어요.';
    else if (odds && odds.why === 'rainSoon') {
      pitAnswer.textContent = `팀 반대: 약 ${odds.rainIn}랩 뒤 비`;
      pitAnswer.classList.add('warning-text');
    } else if (odds && odds.why === 'wrongTyre') {
      pitAnswer.textContent = '노면에 안 맞는 타이어 · 팀도 들어오래요';
      pitAnswer.classList.add('ok-text');
    } else if (odds && odds.why === 'sc') pitAnswer.textContent = '세이프티카 중이라 잘 받아줘요';
    pitAnswer.hidden = !pitAnswer.textContent;

    // 피트 미루기 요청
    const np = noPitOdds(world, race, driver.id);
    const npAsked = (race.noPitRequests || []).some((r) => r.lap === lapNo);
    const na = live.noPitAnswer;
    noPitBtn.disabled = done || !np || !np.can || npAsked;
    noPitBtn.hidden = done || !np;
    setChildren(noPitBtn, icon('clock', 18), el('span', null, '피트 미루기'),
      np && np.can ? el('span', 'rc-nopit-laps num', `L${np.lap} → L${np.to}`) : null,
      np && np.can ? el('span', 'rc-nopit-chance num', `${np.chance}%`) : null);
    noPitAnswer.className = 'drv-pit-answer';
    if (done || !np) noPitAnswer.textContent = '';
    else if (na && lapNo - na.lap <= 1 && na.accepted) {
      noPitAnswer.textContent = `${na.agree ? '팀도 괜찮대요.' : '팀이 받아들였어요.'} 피트를 ${na.to}랩으로 미뤘어요.`;
      noPitAnswer.classList.add('ok-text');
    } else if (na && lapNo - na.lap <= 1 && na.reason === 'declined') {
      noPitAnswer.textContent = '팀: 계획대로 들어오래요. (다음 랩에 다시 요청 가능)';
      noPitAnswer.classList.add('warning-text');
    } else noPitAnswer.textContent = np.can ? `그때 마모 약 ${np.wear}%` : noPitText(np);
    noPitAnswer.hidden = !noPitAnswer.textContent;

    const call = race.radioCall && !done && !live.decision ? race.radioCall : null;
    if (call !== shownCall) {
      shownCall = call;
      setChildren(callSlot, ...(call ? [radioCallBox(world, race, names, call, onCommand)] : []));
    }
    const radio = race.radio || [];
    if (radio.length !== shownRadio) {
      shownRadio = radio.length;
      const items = radio.slice(-6).reverse().map((m) => {
        const li = el('li', `radio-item radio-${m.type}`);
        li.append(el('span', 'event-lap num', `L${m.lap}`), el('span', 'radio-text', radioText(world, names, m).replace(/^"|"$/g, '')));
        return li;
      });
      setChildren(radioList, ...(items.length ? items : [el('li', 'event-empty', '출발하면 팀이 무전으로 알려줘요.')]));
    }
  }
  return { node, refresh };
}

/**
 * 피트 요청 타이어 고르기 (5단계-22): 소프트/미디엄/하드 버튼 + 팀 계산. 젖은 노면이면 숨긴다 (팀이 노면에 맞춰 고름).
 * 돌려주는 값: { node, refresh() → pitTyreChoices 결과 }
 */
function tyreWishPicker(world, race, driverId, onCommand) {
  const node = box('tyre-wish');
  const seg = box('tyre-wish-seg');
  const btns = {};
  node.append(seg);
  function refresh() {
    const tc = pitTyreChoices(world, race, driverId);
    node.hidden = !tc;
    if (!tc) return null;
    const chosen = tc.wish || tc.team;
    for (const c of tc.choices) {
      let b = btns[c.tyre];
      if (!b) {
        b = el('button', 'tyre-wish-btn');
        b.type = 'button';
        b.addEventListener('click', () => {
          const cur = pitTyreChoices(world, race, driverId);
          setTyreWish(world, race, driverId, cur && c.tyre === cur.team ? null : c.tyre);
          onCommand();
        });
        btns[c.tyre] = b;
        seg.appendChild(b);
      }
      const gain = c.gain === null ? '' : `${c.gain > 0 ? '+' : c.gain < 0 ? '−' : '±'}${Math.abs(c.gain)}s`;
      setChildren(b, tyreTag(world, c.tyre),
        el('span', `tw-gain num ${c.gain === null ? '' : c.gain >= 0 ? 'ok-text' : 'warning-text'}`, gain),
        c.tyre === tc.team ? el('span', 'tw-team num', 'TEAM') : null);
      b.setAttribute('aria-label', `${world.tyres.compounds[c.tyre].name}${c.tyre === tc.team ? ' (팀 계획)' : ''} ${gain}`);
      b.classList.toggle('tw-on', chosen === c.tyre);
      b.setAttribute('aria-pressed', String(chosen === c.tyre));
    }
    return tc;
  }
  return { node, refresh };
}

const CALL_SHORT = {
  teamOrder: '"팀메이트 일로 할 얘기 있어. 골라 줘."',
  defend: '"뒤차 빠르게 온다. 막을래, 보낼래?"',
  planB: '"플랜 B 있어. 일찍 들어갈래?"',
  extend: '"타이어 괜찮네. 좀 더 버틸래?"',
  pushEnd: '"막판이야. 끝까지 밀어볼까?"',
  damage: '"앞날개 부서졌어. 바꾸러 들어올래?"',
};

/** 팀 무전 선택 (race.radioCall) 상자: 팀이 하는 말 + 고르는 버튼 */
function radioCallBox(world, race, names, call, after) {
  const car = controlledCar(race);
  const other = call.otherId ? race.cars.find((c) => c.driverId === call.otherId) : null;
  const who = other ? names.get(other.driverId) : '';
  const tyre = (id) => (id && world.tyres.compounds[id] ? world.tyres.compounds[id].name : '새 타이어');
  let say = '';
  let labels = {};
  if (call.kind === 'teamOrder') {
    say = `${josa(who, '이', '가')} 바로 뒤야. 타이어가 ${car.tyreLaps - other.tyreLaps}랩 더 새거라 빨라. 팀은 자리 바꿔 주길 원해.`;
    labels = { obey: '양보하기 (팀 신뢰 올라감)', refuse: '거절하기 (팀 신뢰 내려감)' };
  } else if (call.kind === 'defend') {
    const gap = other ? Math.max(0, other.totalTime - car.totalTime).toFixed(1) : '?';
    say = `뒤에 ${who}, ${gap}초. 타이어가 ${car.tyreLaps - other.tyreLaps}랩 더 새거라 빨라. 어떻게 할래?`;
    labels = { defend: '막기 (추월 어려워짐, 타이어 조금 더 닳음, 부딪힐 위험 ↑)', letBy: '보내 주기 (자리 잃지만 타이어 아낌)', normal: '그냥 평소대로' };
  } else if (call.kind === 'planB') {
    const gap = other ? Math.max(0, car.totalTime - other.totalTime).toFixed(1) : '?';
    const next = car.plan[0];
    say = `플랜 B 있어. 앞에 ${who}, ${gap}초. 일찍 들어가면 새 타이어로 언더컷 가능해. 계산상 ${call.gain >= 0 ? `${call.gain}초 이득` : `${-call.gain}초 손해`}인데, 자리 바꿀 기회야.`;
    labels = { boxNow: `플랜 B: 이번 랩 끝 피트인 (${tyre(call.tyre)})`, planA: `플랜 A 그대로 (${next ? `${next.lap}랩 피트` : '계획대로'})` };
  } else if (call.kind === 'extend') {
    say = `타이어 아직 괜찮아, 마모 ${call.wear}%. ${call.laps}랩 더 버티면 나중에 더 새 타이어로 싸울 수 있어 (오버컷).`;
    labels = { extend: `${call.laps}랩 더 버티기 (${call.pitLap + call.laps}랩 피트)`, planA: `계획대로 ${call.pitLap}랩 피트` };
  } else if (call.kind === 'pushEnd') {
    say = `${race.totalLaps - race.lap}랩 남았어. ${who}까지 ${call.gap.toFixed(1)}초! 끝까지 밀어볼까?`;
    labels = { push: '공격 모드로 끝까지 (실수·마모 위험)', keep: '지금 페이스 유지' };
  } else if (call.kind === 'damage') {
    const left = race.totalLaps - race.lap;
    say = `앞날개 부서졌어. 랩마다 ${call.perLap.toFixed(1)}초씩 느려. 남은 ${left}랩이면 ${(call.perLap * left).toFixed(0)}초야. 들어와서 노즈 바꾸면 정비가 10초쯤 더 걸려. ${call.def === 'boxNow' ? '팀은 바꾸자는 쪽이야.' : '팀은 그냥 버티자는 쪽이야.'}`;
    labels = { boxNow: '이번 랩 끝에 들어가서 앞날개 교체 (타이어도 바꿈)', stayOut: `그냥 달리기 (랩마다 ${call.perLap.toFixed(1)}초 손해, 다음 피트 때 교체)` };
  }
  const btns = call.options.map((o) => {
    const b = button(labels[o] || o, () => {
      answerRadioCall(world, race, o);
      after();
    }, o === call.options[0] ? 'primary' : 'ghost');
    b.classList.add('radio-call-btn');
    return b;
  });
  return box('radio-call-card', box('radio-call-say', icon('radio', 18), el('span', null, `"${say}"`)), box('radio-call-actions', ...btns),
    el('p', 'hint', `기본 답(고르지 않으면): ${labels[call.def] || call.def}`));
}

/** 차끼리 충돌 한 줄 (사건 기록) */
function collisionText(names, e) {
  const a = names.get(e.driverId), b = names.get(e.otherId);
  const loss = (id) => (e.losses && e.losses[id] ? `${e.losses[id].toFixed(1)}초 손해` : '');
  let res;
  if (e.outcome === 'bothOut') res = '둘 다 리타이어';
  else if (e.outcome === 'oneOut') {
    const outId = e.out[0];
    const other = outId === e.driverId ? e.otherId : e.driverId;
    res = `${names.get(outId)} 리타이어, ${names.get(other)} ${loss(other)}`;
  } else res = `둘 다 차가 부서져 ${a} ${loss(e.driverId)}, ${b} ${loss(e.otherId)}`;
  const pen = e.penalty ? ` · ${a} ${e.penalty}초 페널티 (부딪힌 책임)` : '';
  // 남은 차가 무엇을 다쳤는지 (5단계-38)
  const hurt = e.damage ? Object.entries(e.damage).map(([id, k]) => `${names.get(id)} ${DAMAGE_NAME[k] || k}`).join(', ') : '';
  return `💥 ${josa(a, '이', '가')} ${josa(b, '을', '를')} 추월하다 부딪힘 → ${res}${hurt ? ` (${hurt})` : ''}${pen}`;
}

const DAMAGE_NAME = { spin: '스핀', wing: '앞날개 파손', puncture: '타이어 펑크', touch: '살짝 닿음' };

/** 혼자 사고 한 줄 (사건 기록, 5단계-38) */
function incidentText(names, e) {
  const who = names.get(e.driverId);
  if (e.kind === 'spin') return `🌀 ${who} 코너에서 스핀! 다시 출발 (${e.loss.toFixed(1)}초 손해)`;
  if (e.kind === 'wing') return `🔧 ${who} 벽에 스쳐 앞날개가 부서졌어요 (랩마다 약 ${(e.perLap || 0).toFixed(1)}초 느림${e.box ? ', 바꾸러 들어와요' : ', 그대로 달려요'})`;
  if (e.kind === 'puncture') return `⚠ ${who} 타이어 펑크! 천천히 피트로 돌아와요`;
  return `${who} 사고`;
}

/** 같은 종류 무전이 매번 똑같이 들리지 않게 몇 가지 말 중 하나를 고른다 (랩·종류로 정해져서 다시 그려도 같다) */
function pick(m, list, salt = 0) {
  let h = (m.lap || 0) * 31 + salt * 7;
  for (const ch of String(m.type)) h = (h * 33 + ch.charCodeAt(0)) % 9973;
  return list[h % list.length];
}

/** 팀 무전 한 줄 (race.js teamRadioLap 메시지). 5단계-36: 레이스 엔지니어가 짧게 말하듯이 (반말, 숫자 위주) */
function radioText(world, names, m) {
  const tyre = (id) => (id && world.tyres.compounds[id] ? world.tyres.compounds[id].name : '새 타이어');
  if (m.type === 'replan') {
    const rest = m.stops.length ? m.stops.map((s) => `${s.lap}랩 ${tyre(s.tyre)}`).join(' → ') : `끝까지 ${tyre(m.tyre)}로 간다`;
    return `"${tyre(m.tyre)} 끼웠어. 플랜 바꿀게: ${rest}."`;
  }
  if (m.type === 'pitSoon') {
    return `"${pick(m, [
      `박스, 박스. ${m.pitLap}랩 끝에 들어와. ${tyre(m.tyre)} 준비됐어.`,
      `${m.pitLap}랩 끝에 박스. ${tyre(m.tyre)}로 간다.`,
      `이번에 들어오자. ${m.pitLap}랩 끝, 박스 박스. ${tyre(m.tyre)}.`,
    ])}"`;
  }
  if (m.type === 'tyre') {
    return `"${m.level === 'over'
      ? pick(m, [`타이어 다 됐어, ${m.wear}%. 무리하지 마.`, `${m.wear}%야. 그립 거의 없어, 조심해서 몰아.`, `타이어 끝났어 (${m.wear}%). 벽만 조심하자.`])
      : pick(m, [`타이어 떨어지기 시작했어. 마모 ${m.wear}%.`, `랩타임 떨어지고 있어. 타이어 ${m.wear}%.`, `타이어 ${m.wear}%. 이제부터 조금씩 느려질 거야.`])}"`;
  }
  if (m.type === 'gap') {
    const parts = [pick(m, [`P${m.position}.`, `지금 P${m.position}.`, `오케이, P${m.position}.`, `P${m.position}이야.`], 1)];
    if (m.ahead) {
      const who = names.get(m.ahead.driverId);
      const g = m.ahead.gap.toFixed(1);
      parts.push(m.ahead.gap < 1
        ? pick(m, [`${who} 바로 앞이야, ${g}초. 잡을 수 있어!`, `앞에 ${who} ${g}. 기회 보자.`, `${g}초 차이. ${who} 따라잡아!`], 2)
        : pick(m, [`앞 ${who}까지 ${g}.`, `${josa(who, '과', '와')} ${g}초.`, `앞쪽 간격 ${g}, ${who}.`], 2));
    } else parts.push(pick(m, ['앞에 아무도 없어. 리듬 유지.', '선두야. 침착하게 가자.', '맨 앞이야. 지금처럼만.'], 2));
    if (m.behind) {
      const who = names.get(m.behind.driverId);
      const g = m.behind.gap.toFixed(1);
      parts.push(m.behind.gap < 1
        ? pick(m, [`뒤에 ${who} ${g}초, 붙었어. 막자.`, `${josa(who, '이', '가')} ${g} 뒤에 있어. 문 닫아.`, `뒤 ${who} ${g}. 실수만 하지 마.`], 3)
        : pick(m, [`뒤는 ${who}, ${g}.`, `뒤 간격 ${g}초.`, `${who}랑은 ${g} 벌어져 있어.`], 3));
    }
    return `"${parts.join(' ')}"`;
  }
  if (m.type === 'finish') {
    if (m.status !== 'finished') return '"레이스 끝났어."';
    if (m.position === 1) return '"체커! 우승이야!! 최고였어, 정말 잘했어!"';
    if (m.position <= 3) return `"체커! P${m.position}, 포디움이야! 잘했어!"`;
    if (m.position <= 10) return `"체커. P${m.position}, 포인트 챙겼어. 수고했어."`;
    return `"체커. P${m.position}. 수고했어, 다음엔 더 위로 가자."`;
  }
  if (m.type === 'out') return `"${pick(m, ['차 세워. 여기까지야…', '미안, 리타이어야. 차 세워.'])} (${RETIRE_REASON[m.reason] || '문제'})"`;
  if (m.type === 'flag') {
    const f = {
      yellow: '"옐로! 앞에 사고 났어. 그 구간 추월 금지, 속도 줄여."',
      vsc: `"VSC, VSC. 델타 지켜. 지금 박스하면 ${m.pitLoss ?? '?'}초만 잃어 (평소 ${m.normalPitLoss ?? '?'}초)."`,
      vscIn: '"VSC 끝, 그린! 다시 밀어."',
      safetyCar: `"세이프티카 나왔어. 뒤에 줄 서. 지금 피트 손실 ${m.pitLoss ?? '?'}초밖에 안 돼."`,
      safetyCarIn: '"세이프티카 이번 랩에 들어가. 리스타트 준비, 타이어 데워 놔."',
      redFlag: m.reason === 'rain' ? '"레드 플래그! 비가 너무 많이 와. 천천히 피트 레인으로 들어와."' : '"레드 플래그! 큰 사고야. 천천히 피트 레인으로 들어와."',
      restart: '"리스타트! 새 타이어로 다시 출발이야. 1번 코너 조심."',
    };
    return f[m.flag] || m.flag;
  }
  if (m.type === 'rivalPit') {
    const who = names.get(m.driverId);
    return m.rel === 'behind'
      ? `"뒤에 ${who} 박스했어, ${tyre(m.tyre)}. 언더컷 온다, 페이스 올려."`
      : `"앞에 ${who} 들어갔어 (${tyre(m.tyre)}). 빈 도로야, 지금 시간 벌자!"`;
  }
  if (m.type === 'pb') {
    return m.overall
      ? `"퍼플! ${formatTime(m.time)}, 전체에서 제일 빠른 랩이야!"`
      : `"${pick(m, [`개인 베스트, ${formatTime(m.time)}. 좋아, 그대로.`, `${formatTime(m.time)}. 베스트 랩이야, 좋아!`, `좋아, ${formatTime(m.time)}. 지금 리듬 좋아.`])}"`;
  }
  if (m.type === 'rainHold') return `"비가 ${m.inLaps}랩쯤 뒤에 와. 피트는 미룰게. 비 오면 바로 인터로 간다, 타이어 아껴."`;
  if (m.type === 'rainSoon') return `"레이더에 비 보여. ${m.inLaps}랩쯤 뒤${m.heavy ? ', 꽤 세게' : ''}. 타이어 생각해 두자."`;
  if (m.type === 'tyreGap') {
    const who = names.get(m.driverId);
    return m.rel === 'ahead'
      ? `"앞에 ${who} 타이어가 ${m.diff}랩 더 낡았어. 곧 떨어진다, 붙어."`
      : `"뒤 ${who} 타이어가 ${m.diff}랩 더 새거야. 빨리 올 거야."`;
  }
  if (m.type === 'collision') {
    const other = names.get(m.otherId);
    if (m.out) return `"괜찮아? ${josa(other, '과', '와')} 부딪혔어… 차 세워."`;
    if (m.penalty) return `"${josa(other, '과', '와')} 접촉. 우리 책임이래, ${m.penalty}초 페널티. 차는 달릴 수 있어${m.loss ? ` (${m.loss.toFixed(1)}초 손해)` : ''}."`;
    if (m.damage === 'spin') return `"${josa(other, '과', '와')} 부딪혀서 돌았어. 괜찮아, 다시 가. ${m.loss ? `${m.loss.toFixed(1)}초 잃었어.` : ''}"`;
    if (m.damage === 'wing') return `"${josa(other, '과', '와')} 접촉. 앞날개 부서진 것 같아, 데이터 볼게."`;
    if (m.damage === 'puncture') return `"${josa(other, '과', '와')} 부딪혔어. 타이어 펑크야! 천천히 들어와, 박스 박스."`;
    return `"${josa(other, '과', '와')} 부딪혔어! ${m.loss ? `데미지 있어, ${m.loss.toFixed(1)}초 손해. ` : ''}계속 가, 차 체크 중."`;
  }
  if (m.type === 'incident') {
    if (m.kind === 'spin') return pick(m, [`"돌았어! 괜찮아? 차 멀쩡해, 다시 가. ${m.loss.toFixed(1)}초 잃었어."`, `"스핀. 침착하게. 타이어 한쪽 깎였을 거야, ${m.loss.toFixed(1)}초 손해."`]);
    if (m.kind === 'wing') return `"벽에 스쳤어. 앞날개 부서졌다, 랩마다 ${(m.perLap || 0).toFixed(1)}초 느려."`;
    if (m.kind === 'puncture') return '"펑크야! 천천히, 천천히 들어와. 박스 박스."';
  }
  if (m.type === 'repaired') return m.repair === 'wing' ? `"노즈 교체 끝, ${m.service.toFixed(1)}초. 차 다시 멀쩡해, 밀어."` : `"타이어 바꿨어. 차는 괜찮아, 다시 가."`;
  if (m.type === 'call') return CALL_SHORT[m.kind] || '"정해야 할 게 있어."';
  return m.type;
}

const RAIN_ICON = ['sun', 'cloud-drizzle', 'cloud-rain'];

/** 칸 제목 (5단계-36): 중계 화면처럼 기울인 영문 대문자. 화면 읽기는 한글 이름 */
function secTitle(text, label, ...extra) {
  const h = el('h2', 'panel-title sec-title', text);
  h.setAttribute('aria-label', label);
  return extra.length ? box('sec-head', h, ...extra) : h;
}

/** ? 버튼: 누르면 긴 설명(hint)을 보이거나 숨긴다 */
function helpToggle(label, ...hints) {
  const b = el('button', 'help-btn');
  b.type = 'button';
  b.setAttribute('aria-label', `${label} 설명 보기`);
  b.setAttribute('aria-expanded', 'false');
  b.appendChild(icon('circle-help', 18));
  for (const h of hints) { h.hidden = true; h.classList.add('help-text'); }
  b.addEventListener('click', () => {
    const open = b.getAttribute('aria-expanded') !== 'true';
    b.setAttribute('aria-expanded', String(open));
    for (const h of hints) h.hidden = !open;
  });
  return b;
}
const NEAR_ROWS = 2; // 좁은 화면 순위표: 내 앞뒤로 보여 줄 차 수
const PACE_SHORT = { attack: 'ATTACK', normal: 'NORMAL', save: 'SAVE' };
const KIND_SHORT = { dry: '마름', intermediate: '인터', wet: '웨트' };
const KIND_COLOR = { dry: '#f2f2f2', intermediate: '#3ddc84', wet: '#3d8bff' };
const STRIP_LAPS = 10;

/** 기상 레이더 칸: 앞으로 10랩 칸 + 예보 글 몇 줄 */
function radarPanel(world, mini = false) {
  const strip = box('radar-strip');
  const notes = el('ul', 'radar-notes');
  const radarHint = mini ? null : el('p', 'hint radar-hint', '점선 칸은 아직 멀어서 예보가 1~2랩 틀릴 수 있어요. 가까워질수록 정확해져요.');
  const node = mini
    ? box('radar-mini', strip, notes)
    : box('panel radar-panel',
      secTitle('WEATHER RADAR', '기상 레이더', helpToggle('기상 레이더', radarHint)),
      radarHint,
      strip,
      notes);

  function when(race, lap, within) {
    const d = lap - race.lap;
    if (within > 0) return `약 ${Math.max(1, d - within)}~${d + within}랩 뒤 (랩 ${Math.max(race.lap + 1, lap - within)}~${lap + within})`;
    return d <= 1 ? `다음 랩 (랩 ${lap})` : `${d}랩 뒤 (랩 ${lap})`;
  }

  function refresh(race) {
    if (race.finished) {
      node.style.display = 'none';
      return;
    }
    node.style.display = '';
    const fc = weatherRadar(world, race);
    setChildren(strip, ...fc.laps.slice(0, STRIP_LAPS).map((l) => {
      const cell = box(`radar-cell${l.within > 0 ? ' radar-fuzzy' : ''}${l.rain > 0 ? ' radar-rain' : ''}`,
        el('span', 'radar-lap num', String(l.lap)),
        box('radar-icon', icon(RAIN_ICON[l.rain] || 'sun', 16)),
        el('span', 'radar-kind', KIND_SHORT[l.kind]));
      cell.style.setProperty('--kind', KIND_COLOR[l.kind]);
      return cell;
    }));
    const lines = [];
    if (race.lap === 0 && race.weather.wetness > 0) {
      lines.push(`젖은 출발: 출발 타이어는 ${TYRE_KIND_NAME[fc.laps.length ? fc.laps[0].kind : 'intermediate']}를 추천해요`);
    }
    for (const c of fc.rainChanges.slice(0, 3)) {
      let text;
      if (c.from === 0) text = c.to === 2 ? '강한 비 시작' : '비 시작';
      else if (c.to === 0) text = '비 그침';
      else if (c.to > c.from) text = '비가 강해짐';
      else text = '비가 약해짐';
      lines.push(`${text}: ${when(race, c.lap, c.within)}`);
    }
    const trackLines = fc.trackChanges.slice(0, 3).map((t) => `${TYRE_KIND_NAME[t.kind]}가 맞는 노면: ${when(race, t.lap, t.within)}`);
    // 작은 레이더(판단 칸)에서는 타이어 소식을 먼저
    if (mini) lines.unshift(...trackLines);
    else lines.push(...trackLines);
    if (!fc.rainChanges.length && !fc.trackChanges.length) {
      const n = fc.laps.length;
      const kind = n ? fc.laps[0].kind : 'dry';
      lines.push(race.weather.rain === 0 && kind === 'dry'
        ? `앞으로 ${n}랩 동안 비 소식 없음`
        : `앞으로 ${n}랩 동안 ${TYRE_KIND_NAME[kind]}가 맞는 노면이 이어질 것 같아요`);
    }
    setChildren(notes, ...(mini ? lines.slice(0, 3) : lines).map((t) => el('li', null, t)));
  }
  return { node, refresh };
}

/** 피트 미루기 요청 전에 보여 줄 팀 생각 (sim noPitOdds 결과) */
function noPitText(np) {
  if (np.why === 'noPlan') return np.lap ? `팀 계획 피트(${np.lap}랩)가 아직 멀어요. 5랩 안으로 다가오면 미루기를 요청할 수 있어요.` : '남은 팀 계획 피트가 없어요.';
  if (np.why === 'pending') return '피트 요청이 이미 받아들여졌어요.';
  if (np.why === 'wrongTyre') return '노면에 맞는 타이어로 바꿔야 해서 미룰 수 없어요.';
  if (np.why === 'worn') return '타이어가 많이 닳아서 더 미룰 수 없어요 (팀이 마모 85%까지만 버텨요).';
  if (np.agree) return `${np.lap}랩 피트를 ${np.to}랩으로 미루고 싶다고 알려요. 팀 계산: 그때 마모 약 ${np.wear}%라 괜찮아요. 요청하면 꼭 받아줘요.`;
  return `${np.lap}랩 피트를 ${np.to}랩으로 미루고 싶다고 알려요. 팀 계산: 그때 마모 약 ${np.wear}%로 많이 닳아요. 받아줄 확률 약 ${np.chance}%.`;
}

/** 피트 요청 전에 보여 줄 팀 생각 (sim pitRequestOdds 결과) */
function pitOddsText(world, odds) {
  const tyre = odds.tyre && world.tyres.compounds[odds.tyre] ? world.tyres.compounds[odds.tyre].name : null;
  if (odds.agree) {
    if (odds.why === 'wrongTyre') return '팀도 지금 타이어가 노면에 안 맞는다고 봐요. 요청하면 꼭 받아줘요.';
    return `팀 계산: 지금 ${tyre || '새 타이어'}로 바꾸면 약 ${odds.gain}초 이득. 요청하면 꼭 받아줘요.`;
  }
  const calc = odds.gain !== null && odds.gain !== undefined
    ? `팀 계산: 지금 들어가면 ${odds.gain >= 0 ? `약 ${odds.gain}초 이득 (아주 작음)` : `약 ${-odds.gain}초 손해`}. `
    : '';
  if (odds.why === 'rainSoon') return `⚠ 팀 반대: 약 ${odds.rainIn}랩 뒤 비가 와요. 지금 마른 타이어로 바꾸면 비 올 때 또 들어와야 해요 (피트 손실 두 번). 받아줄 확률 약 ${odds.chance}%.`;
  if (odds.why === 'sc') return `${calc}받아줄 확률 약 ${odds.chance}% (세이프티카·VSC 중이라 평소보다 잘 받아줘요).`;
  return `${calc}받아줄 확률 약 ${odds.chance}%.`;
}
function pitAcceptText(pending) {
  if (!pending.request) return '팀도 들어오라고 해요.';
  return pending.agree ? '팀도 같은 생각이에요.' : '팀이 받아들였어요.';
}
