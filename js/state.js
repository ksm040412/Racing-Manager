// 세이브 만들기, 브라우저 저장·불러오기, 세이브 코드 내보내기·불러오기.
// 화면(DOM)은 건드리지 않는다. (localStorage, 브라우저 기능만 쓴다)

import { hashSeed } from './sim/random.js';
import { compactResult, isValidCompactResult, expandResult } from './sim/season.js';
import { DEV_AREAS, initialTeamState, initialFinance, prizeFor, salaryPerRace, settleRace, round1, emptySponsorFinance } from './sim/economy.js';
import { initialDrivers, worldForSave, DRIVER_FIELDS, TRAITS, MAX_DRIVERS, isColor, signFirstContract, checkPlayerDriver, evaluateCareer, cleanName, pickRival, calendarCircuits } from './sim/career.js';
import { collectStats } from './sim/collect.js';
import { validPerks } from './sim/perks.js';
import { emptyLegacy, checkLegacy, isEmptyLegacy, mergeLegacy, awardCoins } from './sim/legacy.js';

// 2: 3단계-2에서 예산 흐름과 차량 개발을 넣으며 올림 (teams[].dev·projects, finance, devLog)
// 3: 4단계-1에서 시즌 넘기기와 드라이버 시장을 넣으며 올림 (drivers, seasonNo, history, signings, offers, news)
// 4: 4단계-2에서 이사회·스태프·시설·이름 편집기를 넣으며 올림 (board, teams[].staff, finance.staff, teamNames)
// 6: 5단계-1에서 게임 모드(mode)를 넣으며 올림
// 7: 5단계-2에서 드라이버 모드의 내 드라이버(playerDriver)를 넣으며 올림
// 8: 5단계-4에서 내 드라이버 시즌 목표(playerDriver.seasonGoal)를 넣으며 올림
// 9: 5단계-5에서 내 드라이버 커리어 기록(history)·시즌 시작 값(seasonStart)·은퇴(retired)를 넣으며 올림
// 10: 5단계-6에서 커리어 평가 점수용 기록(playerDriver.origin, 시즌 기록 칸)과 세이브 코드 속 명예의 전당(hallOfFame)을 넣으며 올림
// 11: 5단계-7에서 코인 강화(playerDriver.bonus, origin.ss)와 세이브 코드 속 코인 기록(legacy)을 넣으며 올림
// 12: 5단계-10에서 드라이버 지갑·수집품·컨디션·한계 돌파(playerDriver.money, items, care, breaks)를 넣으며 올림
// 13: 5단계-30에서 라이벌·랜덤 이벤트·부상·연봉 협상(playerDriver.rival, event, injury, nego)을 넣으며 올림
// 14: 시즌마다 그랑프리 순서를 섞으며 올림 (calendar)
// 15: 5단계-40에서 드라이버 특기(save.drivers 마지막 칸 perks, playerDriver.perks)를 넣으며 올림
export const SAVE_VERSION = 15;

/** 게임 모드 (세이브 버전 6): 'manager' 감독 모드 / 'driver' 드라이버 모드(선수 키우기) */
export const GAME_MODES = ['manager', 'driver'];
const STORAGE_KEY = 'racingManager.save';
const CODE_PREFIX = 'RM';

// ---------- 새 게임 ----------

/** 새 게임의 무작위 시드. Math.random 대신 브라우저 암호 난수를 쓴다(시드를 정할 때만). */
export function randomSeed() {
  const c = typeof crypto !== 'undefined' ? crypto : null;
  if (c && c.getRandomValues) {
    const buf = new Uint32Array(2);
    c.getRandomValues(buf);
    return buf[0].toString(36) + buf[1].toString(36);
  }
  return Date.now().toString(36);
}

/** 새 게임 세이브를 만든다 */
export function createNewGame(world, playerTeamId, seed = randomSeed()) {
  if (!world.teams.some((t) => t.id === playerTeamId)) throw new Error(`없는 팀: ${playerTeamId}`);
  const now = Date.now();
  return {
    game: 'racing-manager',
    version: SAVE_VERSION,
    mode: 'manager', // 감독 모드 (드라이버 모드 세이브는 5단계에서)
    seed,
    playerTeamId,
    seasonYear: world.season.startYear,
    round: 0, // 끝낸 라운드 수 (0이면 아직 1라운드 전)
    createdAt: now,
    updatedAt: now,
    // 시즌 중 바뀌는 현재 상태 (예산(시작 돈 + 스폰서), 드라이버 구성, 이번 시즌 개발 횟수, 진행 중 개발)
    teams: Object.fromEntries(world.teams.map((t) => [t.id, initialTeamState(world, t)])),
    cars: Object.fromEntries(
      world.cars.map((c) => [c.id, { powerUnit: c.powerUnit, aero: c.aero, chassis: c.chassis, reliability: c.reliability }]),
    ),
    results: [],
    finance: initialFinance(world, playerTeamId), // 내 팀 이번 시즌 돈 흐름
    devLog: [], // 내 팀 끝난 개발
    // 커리어 (세이브 버전 3, js/sim/career.js 참고)
    seasonNo: 1,
    calendar: null, // 시즌 그랑프리 순서 (서킷 id). null이면 world.json 순서 = 실제 2026 일정 (세이브 버전 14)
    drivers: initialDrivers(world), // 지금 세계의 드라이버 (나이·능력치·계약이 시즌마다 바뀐다)
    history: [], // 지난 시즌 기록
    signings: [], // 다음 시즌 계약
    offers: {}, // 거절당한 제안
    news: [], // 시즌이 바뀔 때 생긴 소식
    // 이사회 (세이브 버전 4, js/sim/board.js 참고). 첫 시즌 목표는 world.json 팀 목표
    board: { goal: boardGoalOf(world, playerTeamId), warnings: 0 },
    teamNames: {}, // 이름 편집기로 바꾼 팀 이름·색상
  };
}

/**
 * 드라이버 모드 새 게임: 감독 모드와 같은 세계를 만들고, 내 드라이버(career.js createDriver)를 고른 제안(generateOffers)의 팀에 넣는다.
 * seed는 드라이버를 만들 때 쓴 시드 (잠재력·제안과 같은 시드)
 */
export function createDriverGame(world, driver, offer, seed) {
  const save = createNewGame(world, offer.teamId, seed);
  return signFirstContract(world, save, driver, offer);
}

function boardGoalOf(world, teamId) {
  const g = world.teams.find((t) => t.id === teamId).boardGoal;
  return { type: g.type, target: g.target, text: g.text };
}

// ---------- 검사와 버전 변환 ----------

/** 예전 버전 세이브를 지금 버전으로 바꾼다. 버전이 오를 때마다 여기에 단계를 추가한다. */
export function migrateSave(world, save) {
  const s = save;
  if (s.version === 1) {
    // 1 → 2: 예산 흐름과 개발이 생겼다. 지금까지 끝낸 레이스의 스폰서·상금·연봉을 다시 계산해 넣는다.
    // (버전 1에서는 개발이 없었으므로 차량 수치와 진행 중 개발은 그대로/없음)
    const prizes = {};
    for (const compact of s.results || []) {
      try {
        for (const row of expandResult(world, compact).rows) prizes[row.teamId] = (prizes[row.teamId] || 0) + prizeFor(world, row.position, row.status);
      } catch (err) {
        // 망가진 결과는 아래 검사에서 걸러진다
      }
    }
    for (const t of world.teams) {
      const old = s.teams && s.teams[t.id];
      if (!old) continue;
      const fresh = initialTeamState(world, t);
      const salary = salaryPerRace(world, { teams: { [t.id]: old } }, t.id) * (s.round || 0);
      old.budget = round1(fresh.budget + (prizes[t.id] || 0) - salary);
      old.dev = [0, 0, 0, 0];
      old.projects = [];
    }
    if (s.teams && s.teams[s.playerTeamId]) {
      s.finance = initialFinance(world, s.playerTeamId);
      s.finance.prize = round1(prizes[s.playerTeamId] || 0);
      s.finance.salary = round1(salaryPerRace(world, s, s.playerTeamId) * (s.round || 0));
      const last = (s.results || [])[s.results.length - 1];
      if (last) {
        try {
          s.finance.lastPrize = round1(expandResult(world, last).rows
            .filter((r) => r.teamId === s.playerTeamId)
            .reduce((sum, r) => sum + prizeFor(world, r.position, r.status), 0));
        } catch (err) {
          // 망가진 결과는 아래 검사에서 걸러진다
        }
        s.finance.lastSalary = round1(salaryPerRace(world, s, s.playerTeamId));
      }
    }
    s.devLog = [];
    s.version = 2;
  }
  if (s.version === 2) {
    // 2 → 3: 드라이버 목록을 세이브에 넣는다 (기본 데이터 그대로, 첫 시즌). 결과 번호는 같은 순서라 그대로 쓴다.
    s.seasonNo = 1;
    s.drivers = initialDrivers(world);
    s.history = [];
    s.signings = [];
    s.offers = {};
    s.news = [];
    s.version = 3;
  }
  if (s.version === 3) {
    // 3 → 4: 이사회(목표·경고), 스태프·시설(모두 기본), 이름 편집기. 목표는 지금 팀의 world.json 목표로 시작
    if (world.teams.some((t) => t.id === s.playerTeamId)) s.board = { goal: boardGoalOf(world, s.playerTeamId), warnings: 0 };
    for (const t of world.teams) if (s.teams && s.teams[t.id]) s.teams[t.id].staff = [0, 0, 0];
    if (s.finance) s.finance.staff = 0;
    s.teamNames = {};
    s.version = 4;
  }
  if (s.version === 4) {
    // 4 → 5: 스폰서 미션·특별 보너스 돈 기록 (지금까지는 0)
    if (s.finance) Object.assign(s.finance, emptySponsorFinance());
    s.version = 5;
  }
  if (s.version === 5) {
    // 5 → 6: 게임 모드가 생겼다. 예전 세이브는 모두 감독 모드
    s.mode = 'manager';
    s.version = 6;
  }
  if (s.version === 6) {
    // 6 → 7: 드라이버 모드의 내 드라이버(playerDriver). 버전 6에는 드라이버 모드 게임이 없었으므로 감독 모드로
    if (s.mode !== 'driver' || !s.playerDriver) {
      s.mode = 'manager';
      delete s.playerDriver;
    }
    s.version = 7;
  }
  if (s.version === 7) {
    // 7 → 8: 드라이버 모드 시즌 목표. 첫 시즌 목표는 계약 때 들은 팀 목표
    if (s.mode === 'driver' && s.playerDriver && s.playerDriver.contract && s.playerDriver.contract.goal && !s.playerDriver.seasonGoal) {
      s.playerDriver.seasonGoal = { ...s.playerDriver.contract.goal, year: s.seasonYear, done: false };
    }
    s.version = 8;
  }
  if (s.version === 8) {
    // 8 → 9: 드라이버 모드 커리어 기록. 지금까지는 첫 시즌뿐이라 기록은 비어 있고, 시즌 시작 값은 지금 값으로
    const pd = s.mode === 'driver' ? s.playerDriver : null;
    if (pd && typeof pd === 'object') {
      if (!Array.isArray(pd.history)) pd.history = [];
      if (!pd.seasonStart && pd.stats) pd.seasonStart = { stats: { ...pd.stats }, reputation: typeof pd.reputation === 'number' ? pd.reputation : 0 };
      if (pd.retired === undefined) pd.retired = null;
    }
    s.version = 9;
  }
  if (s.version === 9) {
    // 9 → 10: 커리어 평가용 출발점. 처음 잠재력은 지금 잠재력으로, 첫 팀 예상 순위는 모름(null)
    const pd = s.mode === 'driver' ? s.playerDriver : null;
    if (pd && typeof pd === 'object' && !pd.origin && pd.potential) {
      pd.origin = { ps: Object.values(pd.potential).reduce((a, b) => a + b, 0), rk: null };
    }
    s.version = 10;
  }
  if (s.version === 10) {
    // 10 → 11: 코인 강화 전 드라이버는 강화 없음, 처음 능력치 합계는 기본 합계
    const pd = s.mode === 'driver' ? s.playerDriver : null;
    if (pd && typeof pd === 'object') {
      if (pd.bonus === undefined) pd.bonus = null;
      if (pd.origin && typeof pd.origin === 'object' && pd.origin.ss === undefined) pd.origin.ss = world.driverMode.create.total;
    }
    s.version = 11;
  }
  if (s.version === 11) {
    // 11 → 12: 지갑은 0부터 (지난 연봉은 기록이 없다), 수집품·컨디션·한계 돌파 없음
    const pd = s.mode === 'driver' ? s.playerDriver : null;
    if (pd && typeof pd === 'object') {
      if (pd.money === undefined) pd.money = 0;
      if (pd.items === undefined) pd.items = [];
      if (pd.care === undefined) pd.care = 0;
      if (pd.breaks === undefined) pd.breaks = {};
    }
    s.version = 12;
  }
  if (s.version === 12) {
    // 12 → 13: 이벤트·부상·협상 없음, 라이벌은 지금 팀·능력치로 고른다
    const pd = s.mode === 'driver' ? s.playerDriver : null;
    if (pd && typeof pd === 'object') {
      if (pd.event === undefined) pd.event = null;
      if (pd.injury === undefined) pd.injury = null;
      if (pd.nego === undefined) pd.nego = null;
      if (pd.rival === undefined) {
        try {
          pd.rival = pd.contract && !pd.retired ? pickRival(worldForSave(world, s), s) : null;
        } catch {
          pd.rival = null;
        }
      }
    }
    s.version = 13;
  }
  if (s.version === 13) {
    // 13 → 14: 시즌마다 그랑프리 순서가 바뀐다. 이미 진행 중인 시즌은 지금 순서(world.json) 그대로
    if (s.calendar === undefined) s.calendar = null;
    s.version = 14;
  }
  if (s.version === 14) {
    // 14 → 15: 드라이버 특기. 실제 드라이버는 world.json 특기, 신인·내 드라이버는 없음
    const base = new Map(world.drivers.map((d) => [d.id, d]));
    if (Array.isArray(s.drivers)) {
      for (const d of s.drivers) {
        if (!Array.isArray(d) || d.length !== DRIVER_FIELDS.length - 1) continue;
        const w = base.get(d[0]);
        d.push(w && validPerks(w.perks) ? [...w.perks] : []);
      }
    }
    if (s.playerDriver && s.playerDriver.perks === undefined) s.playerDriver.perks = [];
    s.version = 15;
  }
  return s;
}

/** 세이브가 올바른지 검사한다. 문제가 있으면 쉬운 말 오류를 던진다. */
export function checkSave(world, raw) {
  if (!raw || typeof raw !== 'object' || raw.game !== 'racing-manager') {
    throw new Error('Racing Manager 세이브가 아니에요');
  }
  if (typeof raw.version !== 'number') throw new Error('세이브 버전 정보가 없어요');
  if (raw.version > SAVE_VERSION) {
    throw new Error('더 새로운 버전의 게임에서 만든 세이브예요. 게임 주소를 새로고침한 뒤 다시 시도해 주세요');
  }
  const save = migrateSave(world, JSON.parse(JSON.stringify(raw)));
  if (!GAME_MODES.includes(save.mode)) throw new Error('세이브의 게임 모드 정보가 잘못됐어요');
  if (!world.teams.some((t) => t.id === save.playerTeamId)) throw new Error('세이브에 있는 팀을 찾을 수 없어요');
  if (!Number.isInteger(save.round) || save.round < 0 || save.round > world.circuits.length) {
    throw new Error('세이브의 라운드 정보가 잘못됐어요');
  }
  if (typeof save.seed !== 'string' && typeof save.seed !== 'number') throw new Error('세이브의 시드 정보가 없어요');
  if (!save.teams || !save.cars || !Array.isArray(save.results)) throw new Error('세이브 내용이 일부 빠져 있어요');
  if (save.results.length !== save.round) throw new Error('세이브의 레이스 결과 수가 라운드와 맞지 않아요');
  checkCareer(world, save);
  const live = worldForSave(world, save);
  if (!save.results.every((r) => isValidCompactResult(live, r))) throw new Error('세이브의 레이스 결과가 망가졌어요');
  for (const t of world.teams) {
    const team = save.teams[t.id];
    if (!team || typeof team.budget !== 'number' || !Array.isArray(team.driverIds) || !save.cars[team.carId]) {
      throw new Error('세이브의 팀 정보가 망가졌어요');
    }
    if (!Array.isArray(team.dev) || team.dev.length !== DEV_AREAS.length || !Array.isArray(team.projects)) {
      throw new Error('세이브의 개발 정보가 망가졌어요');
    }
    const car = save.cars[team.carId];
    if (!DEV_AREAS.every((a) => typeof car[a] === 'number' && car[a] >= 0 && car[a] <= 100)) throw new Error('세이브의 차량 수치가 망가졌어요');
    if (!team.projects.every((x) => DEV_AREAS.includes(x.a) && typeof x.g === 'number' && Number.isInteger(x.d))) {
      throw new Error('세이브의 개발 정보가 망가졌어요');
    }
  }
  if (!save.finance || typeof save.finance.prize !== 'number' || !Array.isArray(save.devLog)) throw new Error('세이브의 예산 기록이 빠져 있어요');
  checkBoardStaff(world, save);
  if (save.mode === 'driver') checkPlayerDriver(world, save);
  else delete save.playerDriver;
  return save;
}

/** 세이브 버전 3의 드라이버·기록·계약 검사 */
function checkCareer(world, save) {
  const BAD = '세이브의 드라이버 정보가 망가졌어요';
  if (!Number.isInteger(save.seasonNo) || save.seasonNo < 1 || !Number.isInteger(save.seasonYear)) throw new Error('세이브의 시즌 정보가 잘못됐어요');
  if (save.calendar !== null && save.calendar !== undefined && !calendarCircuits(world, save.calendar)) throw new Error('세이브의 시즌 일정이 잘못됐어요');
  if (!Array.isArray(save.drivers) || save.drivers.length > MAX_DRIVERS) throw new Error(BAD);
  const ids = new Set();
  for (const d of save.drivers) {
    if (!Array.isArray(d) || d.length !== DRIVER_FIELDS.length) throw new Error(BAD);
    const [id, name] = d;
    if (typeof id !== 'string' || !id || typeof name !== 'string' || !name.trim() || name.length > 40 || ids.has(id)) throw new Error(BAD);
    ids.add(id);
    const nums = d.slice(3, 11);
    if (!nums.every((v) => typeof v === 'number' && isFinite(v))) throw new Error(BAD);
    if (!TRAITS.includes(d[11])) throw new Error(BAD);
    if (!validPerks(d[12])) throw new Error(BAD);
  }
  const seated = new Set();
  for (const t of world.teams) {
    const team = save.teams && save.teams[t.id];
    if (!team || !Array.isArray(team.driverIds) || team.driverIds.length !== 2) throw new Error('세이브의 팀 드라이버 구성이 망가졌어요');
    for (const id of team.driverIds) {
      if (!ids.has(id) || seated.has(id)) throw new Error('세이브의 팀 드라이버 구성이 망가졌어요');
      seated.add(id);
    }
  }
  if (!Array.isArray(save.history) || !Array.isArray(save.signings) || !Array.isArray(save.news)) throw new Error('세이브의 커리어 기록이 빠져 있어요');
  if (!save.offers || typeof save.offers !== 'object') throw new Error('세이브의 커리어 기록이 빠져 있어요');
  if (!save.signings.every((s) => ids.has(s.d) && typeof s.s === 'number' && Number.isInteger(s.y))) throw new Error('세이브의 계약 정보가 망가졌어요');
  if (!save.history.every((h) => h && Number.isInteger(h.y) && Array.isArray(h.d) && Array.isArray(h.c) && h.m)) throw new Error('세이브의 지난 시즌 기록이 망가졌어요');
}

/** 세이브 버전 4의 이사회·스태프·이름 검사 */
function checkBoardStaff(world, save) {
  const g = save.board && save.board.goal;
  if (!g || !['constructorPosition', 'pointsFinishes'].includes(g.type) || !Number.isInteger(g.target) || typeof g.text !== 'string' ||
    !Number.isInteger(save.board.warnings) || save.board.warnings < 0) {
    throw new Error('세이브의 이사회 정보가 망가졌어요');
  }
  const kinds = ['technicalDirector', 'raceEngineer', 'facility'];
  for (const t of world.teams) {
    const s = save.teams[t.id].staff;
    if (!Array.isArray(s) || s.length !== 3 || !s.every((v, i) => Number.isInteger(v) && v >= 0 && v < world.staff[kinds[i]].levels.length)) {
      throw new Error('세이브의 스태프 정보가 망가졌어요');
    }
  }
  const names = save.teamNames;
  if (!names || typeof names !== 'object') throw new Error('세이브의 팀 이름 정보가 망가졌어요');
  for (const id of Object.keys(names)) {
    const v = names[id];
    if (!world.teams.some((t) => t.id === id) || !Array.isArray(v) || typeof v[0] !== 'string' || !v[0].trim() || v[0].length > 20 || !isColor(v[1])) {
      throw new Error('세이브의 팀 이름 정보가 망가졌어요');
    }
  }
}

// ---------- 브라우저 저장 ----------

function storage() {
  try {
    const s = window.localStorage;
    const probe = '__rm_probe__';
    s.setItem(probe, '1');
    s.removeItem(probe);
    return s;
  } catch (err) {
    return null; // 사생활 보호 모드 등에서 저장이 막힌 경우
  }
}

/** 브라우저에 저장할 수 있는지 */
export function canStore() {
  return storage() !== null;
}

/** 브라우저에 저장. 성공하면 true */
export function saveGame(save) {
  const s = storage();
  if (!s) return false;
  save.updatedAt = Date.now();
  try {
    s.setItem(STORAGE_KEY, JSON.stringify(save));
    return true;
  } catch (err) {
    return false;
  }
}

/**
 * 브라우저에 저장된 게임을 불러온다.
 * 돌려주는 값: { save } (있음) / { save: null } (없음) / { save: null, error } (망가짐)
 */
export function loadSavedGame(world) {
  const s = storage();
  if (!s) return { save: null };
  const text = s.getItem(STORAGE_KEY);
  if (!text) return { save: null };
  try {
    return { save: checkSave(world, JSON.parse(text)) };
  } catch (err) {
    return { save: null, error: `저장된 게임을 읽지 못했어요: ${err.message}` };
  }
}

export function hasSavedGame() {
  const s = storage();
  return !!(s && s.getItem(STORAGE_KEY));
}

export function clearSavedGame() {
  const s = storage();
  if (s) s.removeItem(STORAGE_KEY);
}

// ---------- 세이브 코드 ----------
// 형식: RM<버전>-<내용>-<검사값>
// 내용은 세이브 JSON을 UTF-8 바이트로 바꾼 뒤 Base64로 적는다 (한글이 있어도 깨지지 않음).
// 검사값은 복사하다 글자가 빠지거나 바뀐 것을 알아내기 위한 것.

function utf8ToBase64Url(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToUtf8(code) {
  let b64 = code.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function checksum(text) {
  return hashSeed(text).toString(36);
}

/**
 * 세이브를 복사할 수 있는 글자(세이브 코드)로 바꾼다.
 * hall: 명예의 전당 (있으면 코드에 같이 넣는다, 세이브 버전 10), legacy: 코인 기록 (있으면 같이, 버전 11)
 */
export function exportSaveCode(save, hall = [], legacy = null) {
  const extra = {};
  if (hall.length) extra.hallOfFame = hall;
  if (legacy && !isEmptyLegacy(legacy)) extra.legacy = legacy;
  const json = JSON.stringify(Object.keys(extra).length ? { ...save, ...extra } : save);
  return `${CODE_PREFIX}${save.version}.${utf8ToBase64Url(json)}.${checksum(json)}`;
}

/**
 * 세이브 코드를 읽어 세이브로 바꾼다. 잘못된 코드면 쉬운 말 오류를 던진다.
 * 복사하면서 들어간 띄어쓰기·줄바꿈은 무시한다.
 */
export function importSaveCode(world, input) {
  const code = String(input || '').replace(/\s+/g, '');
  if (!code) throw new Error('세이브 코드를 붙여넣어 주세요');
  const parts = code.split('.');
  const CUT = '세이브 코드가 잘렸거나 바뀌었어요. 처음부터 끝까지 다시 복사해 주세요';
  if (parts[0].startsWith(CODE_PREFIX) && parts.length > 0 && parts.length < 3) throw new Error(CUT);
  if (parts.length !== 3 || !parts[0].startsWith(CODE_PREFIX)) {
    throw new Error('세이브 코드 형식이 아니에요. "RM"으로 시작하는 코드 전체를 복사했는지 확인해 주세요');
  }
  let json;
  try {
    json = base64UrlToUtf8(parts[1]);
  } catch (err) {
    throw new Error(CUT);
  }
  if (checksum(json) !== parts[2]) throw new Error(CUT);
  let raw;
  try {
    raw = JSON.parse(json);
  } catch (err) {
    throw new Error('세이브 코드를 읽을 수 없어요');
  }
  // 명예의 전당은 세이브와 따로 저장하므로 떼어서 돌려준다 (save.hallOfFame, 부른 쪽에서 mergeHall 후 지운다)
  // 코인 기록도 마찬가지 (save.legacy, 부른 쪽에서 mergeStoredLegacy 후 지운다)
  const hall = raw && raw.hallOfFame !== undefined ? checkHall(raw.hallOfFame) : [];
  const legacy = raw && raw.legacy !== undefined ? checkLegacy(world, raw.legacy) : null;
  if (raw && typeof raw === 'object') {
    delete raw.hallOfFame;
    delete raw.legacy;
  }
  const save = checkSave(world, raw);
  save.hallOfFame = hall;
  save.legacy = legacy;
  return save;
}

// ---------- 명예의 전당 (5단계-6, 세이브와 따로 저장: 새 커리어·게임 초기화에도 남는다) ----------
// 한 줄: { k 같은 커리어를 두 번 넣지 않기 위한 열쇠, n 이름, na 국적, s 총점, gr 등급, ti 칭호, se 시즌 수, y1 첫 시즌, y2 마지막 시즌, ch 챔피언, w 우승, p 포디움(5단계-7부터), cl 수집품 수·cs 완성 세트 수(5단계-10부터), t 마지막 팀 id }
const HALL_KEY = 'racingManager.hallOfFame';
/** 명예의 전당에 남기는 최대 수 (넘치면 점수 낮은 쪽부터 뺀다) */
export const HALL_MAX = 100;
const GRADES = ['S', 'A', 'B', 'C', 'D'];

/** 점수 높은 순 (같으면 먼저 은퇴한 순) */
function sortHall(list) {
  return [...list].sort((a, b) => b.s - a.s || a.y2 - b.y2 || a.k.localeCompare(b.k)).slice(0, HALL_MAX);
}

/** 명예의 전당 목록이 올바른지 검사한다. 올바른 목록(정렬)을 돌려주고, 망가졌으면 쉬운 말 오류 */
export function checkHall(list) {
  const BAD = '명예의 전당 정보가 망가졌어요';
  const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  if (!Array.isArray(list) || list.length > HALL_MAX * 2) throw new Error(BAD);
  for (const e of list) {
    if (!e || typeof e.k !== 'string' || !e.k || e.k.length > 120 || typeof e.n !== 'string' || cleanName(e.n) !== e.n || !e.n ||
      typeof e.na !== 'string' || typeof e.ti !== 'string' || !e.ti || e.ti.length > 30 || typeof e.t !== 'string' || !GRADES.includes(e.gr) ||
      !int(e.s, 0, 100) || !int(e.se, 0, 100) || !int(e.y1, 1900, 3000) || !int(e.y2, 1900, 3000) || !int(e.ch, 0, 100) || !int(e.w, 0, 10000) || (e.p !== undefined && !int(e.p, 0, 10000)) ||
      (e.cl !== undefined && !int(e.cl, 0, 1000)) || (e.cs !== undefined && !int(e.cs, 0, 100))) {
      throw new Error(BAD);
    }
  }
  return sortHall(list);
}

/** 은퇴한 드라이버 모드 세이브에서 명예의 전당 한 줄을 만든다 (은퇴하지 않았으면 null). world: 기본 데이터 */
export function hallEntry(world, save) {
  const pd = save && save.mode === 'driver' ? save.playerDriver : null;
  if (!pd || !pd.retired) return null;
  const ev = evaluateCareer(world, pd);
  const col = collectStats(world, pd);
  const h = pd.history;
  return {
    k: `${save.seed}:${pd.name}:${pd.retired.y}`,
    n: pd.name,
    na: pd.nationality,
    s: ev.total,
    gr: ev.grade,
    ti: ev.title,
    se: h.length,
    y1: h.length ? h[0].y : pd.retired.y,
    y2: pd.retired.y,
    ch: ev.facts.championships,
    w: ev.facts.wins,
    p: ev.facts.podiums,
    cl: col.count,
    cs: col.setsDone,
    t: pd.contract.teamId,
  };
}

/** 브라우저에 저장된 명예의 전당 (없거나 망가졌으면 빈 목록) */
export function loadHall() {
  const s = storage();
  if (!s) return [];
  try {
    return checkHall(JSON.parse(s.getItem(HALL_KEY) || '[]'));
  } catch (err) {
    return [];
  }
}

function storeHall(list) {
  const s = storage();
  if (!s) return false;
  try {
    s.setItem(HALL_KEY, JSON.stringify(sortHall(list)));
    return true;
  } catch (err) {
    return false;
  }
}

/** 명예의 전당에 더한다 (같은 열쇠는 새 것으로 바꾼다). 돌려주는 값: 새 목록 */
export function mergeHall(entries) {
  const map = new Map(loadHall().map((e) => [e.k, e]));
  for (const e of entries || []) if (e) map.set(e.k, e);
  const list = sortHall([...map.values()]);
  storeHall(list);
  return list;
}

/** 명예의 전당을 모두 지운다 (코인 기록도 같이) */
export function clearHall() {
  const s = storage();
  if (s) {
    s.removeItem(HALL_KEY);
    s.removeItem(LEGACY_KEY);
  }
}

// ---------- 코인 기록 (5단계-7, 명예의 전당처럼 세이브와 따로 저장. 계산은 sim/legacy.js) ----------
const LEGACY_KEY = 'racingManager.legacy';

/** 브라우저에 저장된 코인 기록 (없거나 망가졌으면 빈 기록). world: 기본 데이터 */
export function loadLegacy(world) {
  const s = storage();
  if (!s) return emptyLegacy();
  try {
    const raw = s.getItem(LEGACY_KEY);
    return raw ? checkLegacy(world, JSON.parse(raw)) : emptyLegacy();
  } catch (err) {
    return emptyLegacy();
  }
}

/** 코인 기록을 저장한다. 저장했으면 true */
export function storeLegacy(legacy) {
  const s = storage();
  if (!s) return false;
  try {
    s.setItem(LEGACY_KEY, JSON.stringify(legacy));
    return true;
  } catch (err) {
    return false;
  }
}

/** 다른 기기의 코인 기록(세이브 코드)과 합쳐 저장한다. 돌려주는 값: 합친 기록 */
export function mergeStoredLegacy(world, other) {
  const merged = other ? mergeLegacy(loadLegacy(world), other) : loadLegacy(world);
  storeLegacy(merged);
  return merged;
}

/** 명예의 전당에 있는 커리어 중 아직 코인을 받지 않은 것을 받는다. 돌려주는 값: 새로 받은 코인 */
export function collectCoins(world, entries) {
  const out = awardCoins(world, loadLegacy(world), entries);
  if (out.added) storeLegacy(out.legacy);
  return out.added;
}

// ---------- 시즌 진행 ----------

/**
 * 끝난 레이스 결과를 세이브에 넣고 다음 라운드로 넘어간다. 상금·연봉, 끝난 개발, AI 개발도 여기서.
 * 결과는 짧은 형태(compactResult)로 저장한다. 저장(saveGame)은 부른 쪽에서 한다.
 * mission: 고른 스폰서 미션(없으면 null). 돌려주는 값: 내 팀 정산 { prize, salary, bonus, mission, completed: [{ area, gain }] }
 */
export function finishRound(world, save, result, mission = null) {
  const circuit = world.circuits[save.round];
  if (!circuit || circuit.id !== result.circuitId) throw new Error('이번 라운드의 레이스 결과가 아니에요');
  const live = worldForSave(world, save); // 결과 번호와 연봉은 세이브의 드라이버 목록 기준
  save.results.push(compactResult(live, result, save.round + 1));
  save.round += 1;
  return settleRace(live, save, result, mission);
}

/** finishRound와 같지만 세이브를 돌려준다 (예전부터 쓰던 모양) */
export function applyRaceResult(world, save, result) {
  finishRound(world, save, result);
  return save;
}

// ---------- 설정 (세이브와 따로 저장: 테스트 모드 등) ----------
const SETTINGS_KEY = 'racingManager.settings';

/** 미니게임 설정 이름 (모두 기본은 켜짐): 스타트 신호, 피트스톱, 예선 마지막 랩, 드라이버 모드 Q3 직접 달리기 (5단계-31) */
export const MINI_GAMES = ['startGame', 'pitGame', 'qualiGame', 'qualiDrive'];

/** 설정 읽기. 없거나 망가졌으면 기본값 */
export function loadSettings() {
  const s = storage();
  const base = { testMode: false, autoPause: true, keyRacesOnly: true };
  for (const k of MINI_GAMES) base[k] = true;
  if (!s) return base;
  try {
    const raw = JSON.parse(s.getItem(SETTINGS_KEY) || '{}');
    const out = { ...base, testMode: raw.testMode === true, autoPause: raw.autoPause !== false, keyRacesOnly: raw.keyRacesOnly !== false };
    for (const k of MINI_GAMES) out[k] = raw[k] !== false;
    return out;
  } catch (err) {
    return base;
  }
}

/** 설정 저장. 성공하면 true */
export function saveSettings(settings) {
  const s = storage();
  if (!s) return false;
  try {
    s.setItem(SETTINGS_KEY, JSON.stringify(settings));
    return true;
  } catch (err) {
    return false;
  }
}
