// 게임 시작과 화면 전환을 담당한다.
import { loadWorld, validateWorld } from './data.js';
import { createNewGame, saveGame, loadSavedGame, clearSavedGame, canStore, applyRaceResult, loadSettings, saveSettings } from './state.js';
import { createRace, getRaceResult } from './sim/race.js';
import { recommendStrategy } from './sim/strategy.js';
import { createQualifying } from './sim/qualifying.js';
import { weekendSeed, isSeasonOver } from './sim/season.js';
import { autoWeekend } from './sim/weekend.js';
import { el, setChildren, showError, toast } from './ui/dom.js';
import { renderShell } from './ui/shell.js';
import { renderTitle } from './ui/title.js';
import { renderTeamSelect } from './ui/team-select.js';
import { renderHome } from './ui/home.js';
import { renderSettings } from './ui/settings.js';
import { renderPlaceholder } from './ui/placeholder.js';
import { renderCalendar } from './ui/calendar.js';
import { renderWeekend } from './ui/weekend.js';
import { renderRaceResult } from './ui/race-result.js';
import { renderRace } from './ui/race.js';
import { renderStandings } from './ui/standings.js';
import { renderSeasonEnd } from './ui/season-end.js';
import { teamView } from './ui/format.js';

const root = document.getElementById('app');

// 화면 목록. layout: 'tabs'는 탭 바가 있는 화면, 'full'은 전체 화면(타이틀, 팀 선택, 레이스 화면)
const SCREENS = {
  title: { layout: 'full', render: renderTitle },
  teamSelect: { layout: 'full', render: renderTeamSelect },
  home: { layout: 'tabs', tab: 'home', render: renderHome, needsGame: true },
  standings: { layout: 'tabs', tab: 'standings', needsGame: true, render: renderStandings },
  seasonEnd: { layout: 'full', needsGame: true, render: renderSeasonEnd },
  team: { layout: 'tabs', tab: 'team', needsGame: true, render: renderPlaceholder('팀', '차량 개발과 예산 관리는 3단계에서 만들어요.') },
  calendar: { layout: 'tabs', tab: 'calendar', needsGame: true, render: renderCalendar },
  weekend: { layout: 'full', needsGame: true, needs: 'weekend', render: renderWeekend },
  race: { layout: 'full', needsGame: true, needs: 'race', render: renderRace },
  raceResult: { layout: 'full', needsGame: true, needs: 'lastRace', render: renderRaceResult },
  settings: { layout: 'tabs', tab: null, render: renderSettings, needsGame: true },
};

const ctx = {
  world: null,
  save: null,
  storageOk: true,
  loadError: null,
  current: 'title',
  weekend: null, // 진행 중인 레이스 주말 (예선 결과, 전략). 브라우저 메모리에만 둔다
  lastRace: null, // 방금 끝난 레이스 결과 (결과 화면용)
  settings: loadSettings(), // 테스트 모드 등 (세이브와 따로 저장)
  standingsTab: 'drivers',
  race: null, // 진행 중인 레이스 { state, round, speed, paused, saved }. 메모리에만 둔다

  go(name) {
    const screen = SCREENS[name];
    if (!screen) throw new Error(`없는 화면: ${name}`);
    if (screen.needsGame && !ctx.save) name = 'title';
    else if (screen.needs && !ctx[screen.needs]) name = 'home';
    ctx.current = name;
    draw();
  },

  /** 세이브를 바꾸고 브라우저에 저장 */
  commit(save) {
    ctx.save = save;
    if (!saveGame(save)) ctx.storageOk = false;
  },

  /** 다음 라운드의 레이스 주말 화면 열기. 같은 라운드면 하던 것(예선, 전략)을 이어서 보여준다 */
  openWeekend() {
    const { world, save } = ctx;
    const circuit = world.circuits[save.round];
    if (!circuit) return ctx.go('home');
    const round = save.round + 1;
    if (!ctx.weekend || ctx.weekend.round !== round || ctx.weekend.saveSeed !== save.seed) {
      const team = teamView(world, save, save.playerTeamId);
      const strategies = {};
      for (const d of team.drivers) strategies[d.id] = recommendStrategy(world, circuit, d);
      const seed = weekendSeed(save.seed, round);
      const quali = createQualifying(world, { circuitId: circuit.id, seed, playerDriverIds: team.drivers.map((d) => d.id) });
      ctx.weekend = { round, saveSeed: save.seed, circuitId: circuit.id, seed, quali, qualiOrders: {}, grid: null, strategies };
    }
    ctx.go('weekend');
  },

  /** 레이스 상태를 만들고 진행 화면으로. (레이스 상태는 메모리에만 두므로 새로고침하면 처음부터) */
  runRace() {
    const { world, save } = ctx;
    const wk = ctx.weekend;
    if (!wk || !wk.grid) return;
    const team = teamView(world, save, save.playerTeamId);
    const state = createRace(world, {
      circuitId: wk.circuitId,
      seed: wk.seed,
      grid: wk.grid,
      strategies: wk.strategies,
      playerDriverIds: team.drivers.map((d) => d.id),
    });
    ctx.race = { state, round: wk.round, speed: 'normal', paused: true, saved: false };
    ctx.go('race');
  },

  /** 레이스가 끝나면 결과 화면으로 (아직 시즌에 반영하지 않는다. "계속"을 눌러야 반영·저장) */
  showRaceResult() {
    const live = ctx.race;
    if (!live || !live.state.finished) return;
    ctx.lastRace = { result: getRaceResult(live.state), round: live.round, applied: false };
    ctx.race = null;
    ctx.go('raceResult');
  },

  /** 결과 화면 "계속": 결과를 시즌에 반영하고 자동 저장한 뒤 홈(시즌이 끝났으면 시즌 종료 화면)으로 */
  continueAfterRace() {
    const last = ctx.lastRace;
    if (last && !last.applied) {
      ctx.commit(applyRaceResult(ctx.world, ctx.save, last.result));
      last.applied = true;
      ctx.weekend = null;
    }
    ctx.lastRace = null;
    ctx.go(isSeasonOver(ctx.world, ctx.save) ? 'seasonEnd' : 'home');
  },

  /** 테스트 모드: 다음 레이스를 추천 지시·전략으로 바로 끝내고 저장 */
  autoRace() {
    const { world, save } = ctx;
    if (isSeasonOver(world, save)) return ctx.go('seasonEnd');
    const round = save.round + 1;
    const result = autoWeekend(world, save);
    ctx.commit(applyRaceResult(world, save, result));
    ctx.weekend = null;
    ctx.race = null;
    const winner = result.rows[0];
    const name = world.drivers.find((d) => d.id === winner.driverId).name;
    if (isSeasonOver(world, save)) {
      ctx.go('seasonEnd');
    } else {
      ctx.go('home');
    }
    toast(`라운드 ${round} 끝: 우승 ${name}`);
  },

  setTestMode(on) {
    ctx.settings.testMode = !!on;
    saveSettings(ctx.settings);
  },

  startNewGame(teamId) {
    ctx.weekend = null;
    ctx.lastRace = null;
    ctx.race = null;
    ctx.commit(createNewGame(ctx.world, teamId));
    ctx.loadError = null;
    ctx.go('home');
    toast('새 게임을 시작했어요');
  },

  loadFromCode(save) {
    ctx.weekend = null;
    ctx.lastRace = null;
    ctx.race = null;
    ctx.commit(save);
    ctx.loadError = null;
    ctx.go('home');
    toast('세이브를 불러왔어요');
  },

  resetGame() {
    clearSavedGame();
    ctx.save = null;
    ctx.weekend = null;
    ctx.lastRace = null;
    ctx.race = null;
    ctx.go('title');
    toast('게임을 초기화했어요');
  },
};

function draw() {
  const screen = SCREENS[ctx.current];
  const content = screen.render(ctx);
  const page = screen.layout === 'tabs' ? renderShell(ctx, screen.tab, content) : content;
  document.body.classList.toggle('has-tabbar', screen.layout === 'tabs');
  setChildren(root, page);
  window.scrollTo(0, 0);
}

async function start() {
  let world;
  try {
    world = await loadWorld();
  } catch (err) {
    showError(root, err.message);
    return;
  }
  const check = validateWorld(world);
  if (check.errors.length) {
    setChildren(root, el('h1', 'screen-title', '게임 데이터 오류'), el('p', 'error-text', check.errors.join(' / ')));
    return;
  }
  ctx.world = world;
  ctx.storageOk = canStore();
  const loaded = loadSavedGame(world);
  ctx.save = loaded.save;
  ctx.loadError = loaded.error || null;
  root.className = 'app';
  ctx.go('title');
}

start().catch((err) => showError(root, `화면을 그리다 오류가 났어요: ${err.message}`));
