// 게임 시작과 화면 전환을 담당한다.
import { loadWorld, validateWorld } from './data.js';
import { createNewGame, createDriverGame, saveGame, loadSavedGame, clearSavedGame, canStore, finishRound, loadSettings, saveSettings, hallEntry, mergeHall, clearHall, loadHall, loadLegacy, storeLegacy, mergeStoredLegacy, collectCoins } from './state.js';
import { payBoost, legacyWorld, buyPerm } from './sim/legacy.js';
import { renderAcademy } from './ui/legacy.js';
import { renderHallOfFame } from './ui/hall.js';
import { renderCollect } from './ui/collect.js';
import { buyItem } from './sim/collect.js';
import { startDevelopment, changeStaff, pitCrewOf } from './sim/economy.js';
import { createRace, getRaceResult } from './sim/race.js';
import { recommendStrategy } from './sim/strategy.js';
import { createQualifying, runQualifyingToEnd, runQualifyingSession, qualifyingGrid, setDriveLap } from './sim/qualifying.js';
import { weekendSeed, seasonSeed, isSeasonOver } from './sim/season.js';
import { worldForSave, startNextSeason, makeOffer, cancelSigning, renameTeam, resetTeamName, renameDriver } from './sim/career.js';
import { autoWeekend, autoDriverWeekend } from './sim/weekend.js';
import { weekendMissions } from './sim/sponsor.js';
import { nextKeyRace } from './sim/keyrace.js';
import { renderAutoSummary } from './ui/auto-summary.js';
import { el, setChildren, showError, toast } from './ui/dom.js';
import { renderShell } from './ui/shell.js';
import { renderTitle } from './ui/title.js';
import { renderTeamSelect } from './ui/team-select.js';
import { renderModeSelect } from './ui/mode-select.js';
import { renderMaintenance } from './ui/maintenance.js';
import { renderDriverCreate, renderDriverOffers, newDriverDraft } from './ui/driver-create.js';
import { renderDriverHome } from './ui/driver-home.js';
import { renderDriverTraining } from './ui/driver-training.js';
import { renderDriverTeam } from './ui/driver-team.js';
import { createDriver, weekendTeamTrust, applyRaceResult as applyDriverRace, spendTrainingPoint, buyCare, breakLimit, syncPlayerDriver, endSeasonReview, startDriverSeason, retireDriver, negotiate } from './sim/career.js';
import { renderDriverSeasonEnd, renderDriverContract, renderDriverCareer } from './ui/driver-season.js';
import { renderDriverWeekend, renderDriverResult } from './ui/driver-weekend.js';
import { afterDriverRace, settlePromise, answerPostRace, resolveEvent } from './sim/story.js';
import { renderHome } from './ui/home.js';
import { renderSettings } from './ui/settings.js';
import { renderTeam } from './ui/team.js';
import { renderCalendar } from './ui/calendar.js';
import { renderWeekend } from './ui/weekend.js';
import { renderRaceResult } from './ui/race-result.js';
import { renderRace } from './ui/race.js';
import { renderStandings } from './ui/standings.js';
import { renderSeasonEnd } from './ui/season-end.js';
import { renderMarket } from './ui/market.js';
import { teamView, formatMoney, missionText, DRIVER_STAT_LABELS } from './ui/format.js';

const STAT_NAMES = Object.fromEntries(DRIVER_STAT_LABELS);

const root = document.getElementById('app');

// 감독 모드 점검 중 (개발자 요청 2026-12): true면 감독 모드를 새로 시작하거나 이어 할 수 없고 점검 안내 화면이 나온다.
// 저장된 감독 모드 게임은 지우지 않는다 (설정 화면에서 세이브 코드 백업은 된다). 다시 열려면 false로
const MANAGER_CLOSED = true;

// 화면 목록. layout: 'tabs'는 탭 바가 있는 화면, 'full'은 전체 화면(타이틀, 팀 선택, 레이스 화면)
const SCREENS = {
  title: { layout: 'full', render: renderTitle },
  modeSelect: { layout: 'full', render: renderModeSelect },
  teamSelect: { layout: 'full', render: renderTeamSelect },
  maintenance: { layout: 'full', render: renderMaintenance }, // 감독 모드 점검 중
  // 드라이버 모드 (5단계): 만들기 → 첫 팀 제안 → 홈
  driverCreate: { layout: 'full', render: renderDriverCreate },
  driverOffers: { layout: 'full', needs: 'driverDraft', render: renderDriverOffers },
  driverHome: { layout: 'tabs', tab: 'driverHome', render: renderDriverHome, needsDriver: true },
  driverTraining: { layout: 'tabs', tab: 'driverTraining', render: renderDriverTraining, needsDriver: true },
  driverTeam: { layout: 'tabs', tab: 'driverTeam', render: renderDriverTeam, needsDriver: true },
  driverWeekend: { layout: 'full', render: renderDriverWeekend, needsDriver: true, needs: 'weekend' },
  driverResult: { layout: 'full', render: renderDriverResult, needsDriver: true, needs: 'lastRace' },
  // 시즌 끝 (5단계-5): 시즌 종료 → (계약 제안) → 다음 시즌, 또는 은퇴 → 커리어 요약
  driverSeasonEnd: { layout: 'full', render: renderDriverSeasonEnd, needsDriver: true, seasonOver: true },
  driverContract: { layout: 'full', render: renderDriverContract, needsDriver: true, seasonOver: true, needs: 'driverChoice' },
  driverCareer: { layout: 'full', render: renderDriverCareer, needsDriver: true, retiredOk: true },
  // 명예의 전당 (5단계-6): 타이틀에서는 전체 화면, 드라이버 모드에서는 탭
  hallOfFame: { layout: 'full', render: renderHallOfFame },
  driverHall: { layout: 'tabs', tab: 'driverHall', render: renderHallOfFame, needsDriver: true },
  // 수집 (5단계-10): 연봉으로 수집품 사기
  driverCollect: { layout: 'tabs', tab: 'driverCollect', render: renderCollect, needsDriver: true },
  // 코인 강화 (5단계-7): 돌아갈 화면은 ctx.academyBack
  academy: { layout: 'full', render: renderAcademy },
  home: { layout: 'tabs', tab: 'home', render: renderHome, needsGame: true },
  standings: { layout: 'tabs', tab: 'standings', needsGame: true, render: renderStandings },
  // 드라이버 모드 순위표 (5단계-26): 감독 모드 순위 화면을 같이 쓴다
  driverStandings: { layout: 'tabs', tab: 'driverHome', render: renderStandings, needsDriver: true },
  seasonEnd: { layout: 'full', needsGame: true, render: renderSeasonEnd },
  team: { layout: 'tabs', tab: 'team', needsGame: true, render: renderTeam },
  market: { layout: 'tabs', tab: 'team', needsGame: true, render: renderMarket },
  calendar: { layout: 'tabs', tab: 'calendar', needsGame: true, render: renderCalendar },
  weekend: { layout: 'full', needsGame: true, needs: 'weekend', render: renderWeekend },
  race: { layout: 'full', needsGame: true, needs: 'race', render: renderRace, driverOk: true }, // 감독·드라이버 모드 함께 씀
  raceResult: { layout: 'full', needsGame: true, needs: 'lastRace', render: renderRaceResult },
  // 중요하지 않은 레이스 자동 진행 요약 (5단계-29, 감독·드라이버 모드)
  autoSummary: { layout: 'full', needsGame: true, driverOk: true, needs: 'autoSummary', render: renderAutoSummary },
  settings: { layout: 'tabs', tab: null, render: renderSettings, needsGame: true, driverOk: true, retiredOk: true },
};

const ctx = {
  managerClosed: MANAGER_CLOSED,
  baseWorld: null, // world.json 그대로 (새 게임, 세이브 검사, 시즌 넘기기에 쓴다)
  world: null, // 세이브에 맞춘 세계 (드라이버 목록·팀 구성이 세이브 것). 세이브가 없으면 baseWorld
  save: null,
  storageOk: true,
  loadError: null,
  current: 'title',
  weekend: null, // 진행 중인 레이스 주말 (예선 결과, 전략). 브라우저 메모리에만 둔다
  lastRace: null, // 방금 끝난 레이스 결과 (결과 화면용)
  settings: loadSettings(), // 테스트 모드 등 (세이브와 따로 저장)
  standingsTab: 'drivers',
  driverDraft: null, // 드라이버 모드: 만드는 중인 드라이버와 받은 제안 (메모리에만)
  academyBack: 'title', // 코인 강화 화면에서 "뒤로"를 누르면 갈 화면
  driverChoice: null, // 드라이버 모드 시즌 끝: 받은 계약 제안 { offers, picked, year } (메모리에만)
  race: null, // 진행 중인 레이스 { state, round, speed, paused, saved }. 메모리에만 둔다
  eventResult: null, // 드라이버 모드: 방금 고른 랜덤 이벤트 결과 (홈에 한 번 보여 줌, 메모리에만)
  autoSummary: null, // 자동 진행한 라운드 요약 { rounds, before, driverMode } (메모리에만)

  go(name) {
    const screen = SCREENS[name];
    if (!screen) throw new Error(`없는 화면: ${name}`);
    if (screen.needsGame && !ctx.save) name = 'title';
    // 감독 모드 화면은 감독 모드 세이브에서만 (드라이버 모드는 아직 준비 중)
    else if (screen.needsGame && ctx.save.mode === 'driver' && !screen.driverOk) name = 'driverHome';
    else if (screen.needsDriver && (!ctx.save || ctx.save.mode !== 'driver')) name = ctx.save ? 'home' : 'title';
    else if (screen.needs && !ctx[screen.needs]) {
      if (screen.needsDriver || (ctx.save && ctx.save.mode === 'driver')) name = 'driverHome';
      else name = name.startsWith('driver') ? 'driverCreate' : 'home';
    }
    // 드라이버 모드: 은퇴했으면 커리어 요약만, 시즌 끝 화면은 시즌이 끝났을 때만
    const now = SCREENS[name];
    if (ctx.save && ctx.save.mode === 'driver' && (now.needsDriver || now.needsGame)) {
      if (ctx.save.playerDriver.retired && !now.retiredOk) name = 'driverCareer';
      else if (!ctx.save.playerDriver.retired && name === 'driverCareer') name = 'driverHome';
      else if (now.seasonOver && !isSeasonOver(ctx.world, ctx.save)) name = 'driverHome';
    }
    // 감독 모드 점검 중: 팀 고르기(새 감독 게임)와 감독 모드 세이브의 게임 화면은 점검 안내로 (설정은 세이브 백업용으로 열어 둔다)
    const fin = SCREENS[name];
    if (MANAGER_CLOSED && (name === 'teamSelect' || (fin.needsGame && name !== 'settings' && ctx.save && ctx.save.mode !== 'driver'))) name = 'maintenance';
    ctx.current = name;
    draw();
  },

  /** 세이브를 바꾸고 브라우저에 저장 */
  commit(save) {
    useSave(save);
    if (!saveGame(save)) ctx.storageOk = false;
  },

  /** 다음 라운드의 레이스 주말 화면 열기. 같은 라운드면 하던 것(예선, 전략)을 이어서 보여준다 */
  openWeekend() {
    const { world, save } = ctx;
    const circuit = world.circuits[save.round];
    if (!circuit) return ctx.go('home');
    const round = save.round + 1;
    const sSeed = seasonSeed(save);
    if (!ctx.weekend || ctx.weekend.round !== round || ctx.weekend.saveSeed !== sSeed) {
      const team = teamView(world, save, save.playerTeamId);
      const strategies = {};
      for (const d of team.drivers) strategies[d.id] = recommendStrategy(world, circuit, d);
      const seed = weekendSeed(sSeed, round);
      const quali = createQualifying(world, { circuitId: circuit.id, seed, playerDriverIds: team.drivers.map((d) => d.id), cars: save.cars });
      const missions = weekendMissions(world, save.cars, save.playerTeamId, seed);
      ctx.weekend = { round, saveSeed: sSeed, circuitId: circuit.id, seed, quali, qualiOrders: {}, grid: null, strategies, missions, mission: null };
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
      cars: save.cars,
      pitCrew: pitCrewOf(world, save),
    });
    ctx.race = { state, round: wk.round, speed: 'normal', paused: true, saved: false, mission: wk.mission || null };
    ctx.go('race');
  },

  // ---------- 드라이버 모드 레이스 주말 (5단계-3) ----------

  /** 다음 라운드 드라이버 모드 레이스 주말 (같은 라운드면 하던 단계를 이어서) */
  openDriverWeekend() {
    const { world, save } = ctx;
    const circuit = world.circuits[save.round];
    if (!circuit) return ctx.go('driverHome');
    const round = save.round + 1;
    const sSeed = seasonSeed(save);
    if (!ctx.weekend || ctx.weekend.round !== round || ctx.weekend.saveSeed !== sSeed || !ctx.weekend.driverMode) {
      ctx.weekend = { driverMode: true, round, saveSeed: sSeed, circuitId: circuit.id, seed: weekendSeed(sSeed, round), grid: null, raceState: null, wish: null };
    }
    ctx.go('driverWeekend');
  },

  /** 예선: 모든 드라이버를 AI 지시로 끝까지 (내 드라이버도 팀이 정한 대로 달린다) */
  driverQualifying() {
    const { world, save } = ctx;
    const wk = ctx.weekend;
    if (!wk || wk.grid || wk.q) return;
    const me = save.playerDriver.id;
    const q = createQualifying(world, { circuitId: wk.circuitId, seed: wk.seed, cars: save.cars, playerDriverIds: [me] });
    // 중요한 레이스: Q1·Q2를 먼저 하고, Q3에 오르면 직접 달리기를 기다린다 (5단계-31)
    const key = nextKeyRace(world, save);
    if (key && key.key && (!ctx.settings || ctx.settings.qualiDrive !== false)) {
      const last = world.balance.qualifying.sessions.length - 1;
      while (!q.finished && q.sessionIndex < last) runQualifyingSession(world, q);
      if (!q.finished && q.entrants.includes(me)) {
        wk.q = q;
        ctx.go('driverWeekend');
        return;
      }
      wk.noQ3 = true;
    }
    runQualifyingToEnd(world, q);
    ctx.finishDriverQuali(q);
  },

  /** Q3 직접 달리기 결과 (5단계-31): corners [{ brake, throttle }] | null(팀에 맡기기). 나머지 예선을 끝낸다 */
  driverQ3(corners) {
    const wk = ctx.weekend;
    if (!wk || !wk.q || wk.grid) return;
    const q = wk.q;
    if (corners) wk.q3 = { delta: setDriveLap(ctx.world, q, corners), corners };
    runQualifyingToEnd(ctx.world, q);
    wk.q = null;
    ctx.finishDriverQuali(q);
  },

  /** 예선이 끝나면 출발 순서와 레이스 상태(팀 전략)를 만든다 */
  finishDriverQuali(q) {
    const { world, save } = ctx;
    const wk = ctx.weekend;
    wk.grid = qualifyingGrid(q);
    wk.qSessions = q.sessions.map((s) => ({ name: s.name, row: s.rows.find((r) => r.driverId === save.playerDriver.id) || null }));
    // 레이스 전 단계: 팀이 전략을 정한 레이스 상태를 미리 만든다 (출발 타이어 희망은 이 상태에 요청)
    wk.raceState = createRace(world, {
      circuitId: wk.circuitId,
      seed: wk.seed,
      grid: wk.grid,
      controlledDriverId: save.playerDriver.id,
      teamTrust: weekendTeamTrust(world, save),
      leadDriver: !!save.playerDriver.contract.lead,
      cars: save.cars,
      pitCrew: pitCrewOf(world, save),
    });
    ctx.go('driverWeekend');
  },

  /** 레이스 진행 화면으로 (감독 모드와 같은 화면, 내 드라이버만 조작) */
  startDriverRace() {
    const wk = ctx.weekend;
    if (!wk || !wk.raceState) return;
    ctx.race = { state: wk.raceState, round: wk.round, speed: 'normal', paused: true, saved: false, mission: null };
    ctx.go('race');
  },

  /** 레이스가 끝나면 결과 화면으로 (아직 시즌에 반영하지 않는다. "계속"을 눌러야 반영·저장). 드라이버 모드는 바로 반영·저장 */
  showRaceResult() {
    const live = ctx.race;
    if (!live || !live.state.finished) return;
    if (ctx.save.mode === 'driver') {
      const result = getRaceResult(live.state);
      const settle = finishRound(ctx.world, ctx.save, result, null);
      // 성장과 신뢰도 (경험치, 훈련 포인트, 팀 신뢰도, 시즌 목표)
      const growth = applyDriverRace(ctx.world, ctx.save, result, live.state.events);
      // 레이스 전 인터뷰 약속 정산, 부상·랜덤 이벤트 (5단계-30)
      const wk = ctx.weekend;
      growth.promise = settlePromise(ctx.world, ctx.save, result, wk && wk.promise);
      growth.story = afterDriverRace(ctx.world, ctx.save);
      ctx.commit(ctx.save);
      ctx.lastRace = { result, round: live.round, applied: true, settle, growth, radio: live.state.radio || [] };
      ctx.race = null;
      ctx.weekend = null;
      ctx.go('driverResult');
      return;
    }
    ctx.lastRace = { result: getRaceResult(live.state), round: live.round, applied: false, mission: live.mission || null };
    ctx.race = null;
    ctx.go('raceResult');
  },

  /** 드라이버 모드 테스트 모드: 다음 레이스 주말을 팀 지시대로 바로 끝내고 반영·저장한 뒤 결과 화면으로 */
  autoDriverRace() {
    const { world, save } = ctx;
    if (isSeasonOver(world, save)) return ctx.go('driverSeasonEnd');
    const round = save.round + 1;
    const auto = autoDriverWeekend(world, save);
    const settle = finishRound(world, save, auto.result, null);
    const growth = applyDriverRace(ctx.world, save, auto.result, auto.events);
    growth.story = afterDriverRace(ctx.world, save);
    ctx.commit(save);
    ctx.weekend = null;
    ctx.race = null;
    ctx.lastRace = { result: auto.result, round, applied: true, settle, growth, radio: auto.radio };
    ctx.go('driverResult');
  },

  /** 레이스 전 인터뷰 답 (5단계-30): 레이스가 끝나면 약속을 지켰는지 정산한다. answer: 답 id, targetId: 이길 대상 */
  driverPromise(answer, targetId) {
    const wk = ctx.weekend;
    if (!wk || wk.promise) return;
    wk.promise = { answer, targetId };
    ctx.go('driverWeekend');
  },

  /** 레이스 뒤 인터뷰 답 (5단계-30): 신뢰도·평판에 반영하고 저장 */
  driverInterview(index) {
    const last = ctx.lastRace;
    if (!last || last.interview) return;
    try {
      last.interview = { index, effect: answerPostRace(ctx.world, ctx.save, last.result, index) };
    } catch (err) {
      toast(err.message);
      return;
    }
    ctx.commit(ctx.save);
    ctx.go('driverResult');
  },

  /** 랜덤 이벤트 선택 (5단계-30): 효과를 반영하고 저장, 결과를 홈에 잠깐 보여 준다 */
  driverEvent(index) {
    let out;
    try {
      out = resolveEvent(ctx.world, ctx.save, index);
    } catch (err) {
      toast(err.message);
      return;
    }
    if (out.effect.injury && ctx.weekend && !ctx.race) ctx.weekend = null; // 다친 몸으로 레이스 주말을 다시 준비
    ctx.commit(ctx.save);
    ctx.eventResult = out;
    ctx.go('driverHome');
  },

  /** 드라이버 모드 시즌 끝: 계약 제안 화면 (제안이 없으면 "마지막 기회" 계약 하나) */
  openDriverContract() {
    const rv = endSeasonReview(ctx.baseWorld, ctx.save);
    if (rv.contractLeft || rv.retire.forced) return ctx.go('driverSeasonEnd');
    const offers = rv.offers.length ? rv.offers : [rv.lastChance];
    ctx.driverChoice = { offers, picked: null, year: rv.year };
    ctx.go('driverContract');
  },

  /** 연봉 협상 (5단계-30): 결과를 저장하고 제안 목록을 새로 만든다 (철회된 제안은 빠진다) */
  driverNegotiate(teamId, kind) {
    const choice = ctx.driverChoice;
    let out;
    try {
      out = negotiate(ctx.baseWorld, ctx.save, teamId, kind);
    } catch (err) {
      toast(err.message);
      return;
    }
    ctx.commit(ctx.save);
    const rv = endSeasonReview(ctx.baseWorld, ctx.save);
    choice.offers = rv.offers.length ? rv.offers : [rv.lastChance];
    if (!choice.offers.some((o) => o.teamId === choice.picked)) choice.picked = null;
    ctx.go('driverContract');
    toast(out.ok ? '협상 성공! 조건을 바꿨어요' : out.gone ? '협상 실패… 팀이 제안을 거둬들였어요' : '협상 실패. 처음 조건 그대로예요');
  },

  /** 드라이버 모드 다음 시즌 시작 (offer: 고른 계약 제안, 계약이 남았으면 null) */
  driverNextSeason(offer) {
    let out;
    try {
      out = startDriverSeason(ctx.baseWorld, ctx.save, offer ? { offer } : {});
    } catch (err) {
      toast(err.message);
      return;
    }
    ctx.weekend = null;
    ctx.lastRace = null;
    ctx.race = null;
    ctx.driverChoice = null;
    ctx.commit(ctx.save);
    ctx.go('driverHome');
    const team = ctx.world.teams.find((t) => t.id === out.teamId).name;
    const grow = (out.changes.length ? ` · 나이 변화 ${out.changes.map((c) => `${STAT_NAMES[c.stat]} ${c.delta > 0 ? '+' : ''}${c.delta}`).join(', ')}` : '') +
      (out.saved ? ` · 컨디션 관리로 하락 ${out.saved} 막음` : '');
    toast(`${out.year} 시즌 시작! ${out.moved ? `${team}로 이적 · ` : ''}${ctx.save.playerDriver.age}세${grow}`);
  },

  /** 드라이버 모드 은퇴: 이번 시즌을 기록하고 커리어 요약으로. opts.now: 시즌 중 바로 은퇴 */
  retireDriver(opts = {}) {
    try {
      retireDriver(ctx.baseWorld, ctx.save, opts);
    } catch (err) {
      toast(err.message);
      return;
    }
    ctx.driverChoice = null;
    ctx.weekend = null; // 시즌 중 은퇴: 하던 레이스 주말은 버린다
    ctx.lastRace = null;
    ctx.race = null;
    ctx.commit(ctx.save);
    const coins = recordHall();
    ctx.go('driverCareer');
    if (coins) toast(`은퇴! 코인 ${coins}개를 받았어요`);
  },

  /** 결과 화면 "계속": 결과를 시즌에 반영하고 자동 저장한 뒤 홈(시즌이 끝났으면 시즌 종료 화면)으로 */
  continueAfterRace() {
    const last = ctx.lastRace;
    let settle = null;
    if (last && !last.applied) {
      settle = finishRound(ctx.world, ctx.save, last.result, last.mission);
      ctx.commit(ctx.save);
      last.applied = true;
      ctx.weekend = null;
    }
    ctx.lastRace = null;
    ctx.go(isSeasonOver(ctx.world, ctx.save) ? 'seasonEnd' : 'home');
    if (settle) toast(settleText(ctx.world, settle));
  },

  /** 테스트 모드: 다음 레이스를 추천 지시·전략으로 바로 끝내고 저장 */
  autoRace() {
    const { world, save } = ctx;
    if (isSeasonOver(world, save)) return ctx.go('seasonEnd');
    const round = save.round + 1;
    // 테스트 모드는 스폰서 미션 "보통"을 고른 것으로 친다
    const missions = weekendMissions(world, save.cars, save.playerTeamId, weekendSeed(seasonSeed(save), round));
    const result = autoWeekend(world, save);
    const settle = finishRound(world, save, result, missions[1]);
    ctx.commit(save);
    ctx.weekend = null;
    ctx.race = null;
    const winner = result.rows[0];
    const name = world.drivers.find((d) => d.id === winner.driverId).name;
    if (isSeasonOver(world, save)) {
      ctx.go('seasonEnd');
    } else {
      ctx.go('home');
    }
    toast(`라운드 ${round} 끝: 우승 ${name} · ${settleText(world, settle)}`);
  },

  /** 팀 탭: 차량 개발에 투자하고 저장 */
  invest(area, pkg) {
    const { world, save } = ctx;
    const est = startDevelopment(world, save, save.playerTeamId, area, pkg);
    if (!est) return;
    ctx.commit(save);
    ctx.go('team');
    toast(`${world.economy.development.areas[area].name} 개발 시작! ${est.delay}레이스 뒤 완료`);
  },

  /** 드라이버 시장: 연봉 제안. 결과를 돌려주고 저장한다 (화면 이동 없음) */
  offer(driverId, salary, years) {
    const result = makeOffer(ctx.world, ctx.save, driverId, salary, years);
    if (result.reason !== 'range' && result.reason !== 'seat' && result.reason !== 'cap' && result.reason !== 'notAvailable') ctx.commit(ctx.save);
    return result;
  },

  /** 드라이버 시장: 맺은 계약 취소 */
  cancelSigning(driverId) {
    if (cancelSigning(ctx.save, driverId)) ctx.commit(ctx.save);
  },

  /** 시즌 종료 화면 "다음 시즌 시작": 기록 남기기, 이사회 평가, 성장·은퇴·신인·이적, 새 시즌 초기화 후 저장.
   *  경질됐으면 newTeamId(제안받은 팀)로 옮긴다 */
  nextSeason(newTeamId) {
    if (!isSeasonOver(ctx.world, ctx.save)) return;
    let out;
    try {
      out = startNextSeason(ctx.baseWorld, ctx.save, { newTeamId });
    } catch (err) {
      toast(err.message);
      return;
    }
    ctx.weekend = null;
    ctx.lastRace = null;
    ctx.race = null;
    ctx.commit(ctx.save);
    ctx.go('home');
    toast(out.fired ? `${ctx.world.teams.find((t) => t.id === out.teamId).name} 단장으로 ${out.year} 시즌 시작!` : `${out.year} 시즌 시작! 오프시즌 소식을 확인하세요`);
  },

  /** 팀 탭: 스태프 고용·교체, 시설 건설 */
  changeStaff(kind, level) {
    const { world, save } = ctx;
    const est = changeStaff(world, save, save.playerTeamId, kind, level);
    if (!est) return;
    ctx.commit(save);
    ctx.go('team');
    const info = world.staff[kind];
    toast(`${info.name}: ${info.levels[level].name}${est.cost > 0 ? ` (−${formatMoney(est.cost)})` : ''}`);
  },

  /** 이름 편집기: 팀 이름·색상 (reset이면 원래대로). 성공하면 true */
  renameTeam(teamId, name, color, reset) {
    if (reset) resetTeamName(ctx.save, teamId);
    else if (!renameTeam(ctx.baseWorld, ctx.save, teamId, name, color)) return false;
    ctx.commit(ctx.save);
    return true;
  },

  /** 이름 편집기: 드라이버 이름. 성공하면 true */
  renameDriver(driverId, name) {
    if (!renameDriver(ctx.save, driverId, name)) return false;
    ctx.commit(ctx.save);
    return true;
  },

  /** 레이스 중 세이프티카·비 때 자동으로 멈출지 */
  setAutoPause(on) {
    ctx.settings.autoPause = !!on;
    saveSettings(ctx.settings);
  },

  /** 미니게임 켜기·끄기 (key: state.js MINI_GAMES 중 하나) */
  setMiniGame(key, on) {
    ctx.settings[key] = !!on;
    saveSettings(ctx.settings);
  },

  setTestMode(on) {
    ctx.settings.testMode = !!on;
    saveSettings(ctx.settings);
  },

  /** 중요한 레이스만 직접 하기 켜기·끄기 (5단계-29) */
  setKeyRacesOnly(on) {
    ctx.settings.keyRacesOnly = !!on;
    saveSettings(ctx.settings);
  },

  /**
   * 다음 중요한 레이스까지 자동 진행 (5단계-29): 중요하지 않은 라운드를 팀 지시·추천 전략대로 끝내고 반영·저장한다.
   * 다음 라운드가 중요한 레이스이거나 시즌이 끝나면 멈추고, 지나간 라운드 요약 화면(autoSummary)으로.
   */
  autoUntilKey() {
    const { save } = ctx;
    const driverMode = save.mode === 'driver';
    const rounds = [];
    const before = driverMode ? { trust: save.playerDriver.trust, reputation: save.playerDriver.reputation, money: save.playerDriver.money } : { budget: save.teams[save.playerTeamId].budget };
    for (let guard = 0; guard < 30; guard++) {
      if (isSeasonOver(ctx.world, save)) break;
      if (rounds.length) {
        const k = nextKeyRace(ctx.world, save);
        if (!k || k.key) break;
      }
      const round = save.round + 1;
      const world = ctx.world;
      if (driverMode) {
        const auto = autoDriverWeekend(world, save);
        finishRound(world, save, auto.result, null);
        const growth = applyDriverRace(ctx.world, save, auto.result, auto.events);
        growth.story = afterDriverRace(ctx.world, save);
        rounds.push({ round, circuitId: world.circuits[round - 1].id, result: auto.result, growth });
      } else {
        const missions = weekendMissions(world, save.cars, save.playerTeamId, weekendSeed(seasonSeed(save), round));
        const result = autoWeekend(world, save);
        const settle = finishRound(world, save, result, missions[1]);
        rounds.push({ round, circuitId: world.circuits[round - 1].id, result, settle });
      }
      useSave(save); // 시즌 중 드라이버가 바뀌는 일은 없지만, 세계를 세이브에 맞춰 둔다
    }
    ctx.commit(save);
    ctx.weekend = null;
    ctx.race = null;
    ctx.lastRace = null;
    ctx.autoSummary = { rounds, before, driverMode };
    ctx.go('autoSummary');
  },

  startNewGame(teamId) {
    ctx.weekend = null;
    ctx.lastRace = null;
    ctx.race = null;
    ctx.commit(createNewGame(ctx.baseWorld, teamId));
    ctx.loadError = null;
    ctx.go('home');
    toast('새 게임을 시작했어요');
  },

  /** 이어하기: 세이브의 모드에 맞는 첫 화면 */
  continueGame() {
    ctx.go(ctx.save && ctx.save.mode === 'driver' ? 'driverHome' : 'home');
  },

  /** 드라이버 모드 훈련: 능력치 하나를 1 올리고 저장. 올렸으면 true */
  train(stat) {
    const { world, save } = ctx;
    if (!spendTrainingPoint(world, save.playerDriver, stat)) return false;
    syncPlayerDriver(save);
    ctx.commit(save);
    return true;
  },

  /** 드라이버 모드: 훈련 포인트로 컨디션 +1 (5단계-10). 했으면 true */
  careUp() {
    const { world, save } = ctx;
    if (!buyCare(world, save.playerDriver)) return false;
    ctx.commit(save);
    return true;
  },

  /** 드라이버 모드: 한계 돌파 (잠재력 한도 +1, 5단계-10). 했으면 true */
  breakStat(stat) {
    const { world, save } = ctx;
    if (!breakLimit(world, save.playerDriver, stat)) return false;
    ctx.commit(save);
    return true;
  },

  /** 드라이버 모드: 수집품 사기 (5단계-10). 샀으면 true */
  buyCollect(id) {
    try {
      buyItem(ctx.baseWorld, ctx.save.playerDriver, id);
    } catch (err) {
      toast(err.message);
      return false;
    }
    ctx.commit(ctx.save);
    return true;
  },

  /** 드라이버 모드 새 게임 시작 (만들기 화면 초안 + 고른 제안) */
  startDriverGame(offer) {
    const draft = ctx.driverDraft;
    // 코인 강화: 영구 강화 + 이번만 강화를 넣은 규칙으로 만들고, 이번만 강화 코인을 낸다
    const legacy = loadLegacy(ctx.baseWorld);
    let paid;
    try {
      paid = payBoost(ctx.baseWorld, legacy, draft.seed, draft.boost);
    } catch (err) {
      toast(err.message);
      return;
    }
    const cw = legacyWorld(ctx.baseWorld, legacy.p, draft.boost);
    const driver = createDriver(cw, { ...draft, bonus: { p: legacy.p, b: draft.boost } }, draft.seed);
    if (paid !== legacy && !storeLegacy(paid)) {
      toast('코인 기록을 저장하지 못했어요');
      return;
    }
    ctx.weekend = null;
    ctx.lastRace = null;
    ctx.race = null;
    ctx.commit(createDriverGame(ctx.baseWorld, driver, offer, draft.seed));
    ctx.driverDraft = null;
    ctx.loadError = null;
    ctx.go('driverHome');
    toast(`${driver.name} 선수가 ${teamView(ctx.baseWorld, null, offer.teamId).name}와 계약했어요`);
  },

  /** 드라이버 모드 만들기 화면을 새로 시작 */
  newDriver() {
    ctx.driverDraft = newDriverDraft(ctx.baseWorld);
    ctx.go('driverCreate');
  },

  loadFromCode(save) {
    // 세이브 코드 속 명예의 전당은 따로 저장한다 (지금 기기의 목록과 합친다)
    // 코인 기록도 지금 기기의 기록과 합친다 (같은 커리어의 코인은 한 번만)
    if (Array.isArray(save.hallOfFame)) mergeHall(save.hallOfFame);
    if (save.legacy) mergeStoredLegacy(ctx.baseWorld, save.legacy);
    delete save.hallOfFame;
    delete save.legacy;
    ctx.weekend = null;
    ctx.lastRace = null;
    ctx.race = null;
    ctx.commit(save);
    recordHall();
    collectCoins(ctx.baseWorld, loadHall());
    ctx.loadError = null;
    ctx.continueGame();
    toast('세이브를 불러왔어요');
  },

  /** 코인 강화 화면 열기. back: 돌아갈 화면 */
  openAcademy(back) {
    ctx.academyBack = back || 'title';
    ctx.go('academy');
  },

  /** 영구 강화 한 단계 사기. 샀으면 true */
  buyUpgrade(key) {
    let next;
    try {
      next = buyPerm(ctx.baseWorld, loadLegacy(ctx.baseWorld), key);
    } catch (err) {
      toast(err.message);
      return false;
    }
    if (!storeLegacy(next)) {
      toast('코인 기록을 저장하지 못했어요');
      return false;
    }
    return true;
  },

  /** 게임 초기화. withHall이면 명예의 전당(과 코인 기록)도 지운다 */
  resetGame(withHall = false) {
    clearSavedGame();
    if (withHall) clearHall();
    useSave(null);
    ctx.weekend = null;
    ctx.lastRace = null;
    ctx.race = null;
    ctx.go('title');
    toast('게임을 초기화했어요');
  },
};

/** 은퇴한 드라이버 모드 세이브면 명예의 전당에 남기고 코인을 받는다 (이미 받았으면 그대로). 돌려주는 값: 새로 받은 코인 */
function recordHall() {
  const entry = ctx.save ? hallEntry(ctx.baseWorld, ctx.save) : null;
  if (!entry) return 0;
  mergeHall([entry]);
  return collectCoins(ctx.baseWorld, [entry]);
}

/** 지금 세이브와 그에 맞춘 세계를 정한다 */
function useSave(save) {
  ctx.save = save;
  ctx.world = save ? worldForSave(ctx.baseWorld, save) : ctx.baseWorld;
}

/** 레이스 정산 알림 문구: 상금·연봉, 끝난 개발 */
function settleText(world, settle) {
  const parts = [`상금 +${formatMoney(settle.prize)} · 연봉 −${formatMoney(settle.salary)}`];
  if (settle.bonus) parts.push(`특별 보너스 +${formatMoney(settle.bonus)}`);
  if (settle.mission) parts.push(settle.mission.done ? `스폰서 미션 성공 +${formatMoney(settle.mission.paid)}` : `스폰서 미션 실패 (${missionText(world, settle.mission)})`);
  for (const c of settle.completed) parts.push(`${world.economy.development.areas[c.area].name} 개발 완료 +${c.gain.toFixed(1)}`);
  return parts.join(' · ');
}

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
  ctx.baseWorld = world;
  ctx.storageOk = canStore();
  const loaded = loadSavedGame(world);
  useSave(loaded.save);
  recordHall();
  collectCoins(world, loadHall()); // 코인 강화 전에 은퇴한 드라이버도 코인을 받는다
  ctx.loadError = loaded.error || null;
  root.className = 'app';
  ctx.go('title');
}

start().catch((err) => showError(root, `화면을 그리다 오류가 났어요: ${err.message}`));
