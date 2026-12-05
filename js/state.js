// 세이브 만들기, 브라우저 저장·불러오기, 세이브 코드 내보내기·불러오기.
// 화면(DOM)은 건드리지 않는다. (localStorage, 브라우저 기능만 쓴다)

import { hashSeed } from './sim/random.js';
import { compactResult, isValidCompactResult } from './sim/season.js';

export const SAVE_VERSION = 1;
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
    seed,
    playerTeamId,
    seasonYear: world.season.startYear,
    round: 0, // 끝낸 라운드 수 (0이면 아직 1라운드 전)
    createdAt: now,
    updatedAt: now,
    // 시즌 중 바뀌는 현재 상태 (예산, 드라이버 구성, 차량 수치)
    teams: Object.fromEntries(
      world.teams.map((t) => [t.id, { budget: t.budget, driverIds: [...t.driverIds], carId: t.carId }]),
    ),
    cars: Object.fromEntries(
      world.cars.map((c) => [c.id, { powerUnit: c.powerUnit, aero: c.aero, chassis: c.chassis, reliability: c.reliability }]),
    ),
    results: [],
  };
}

// ---------- 검사와 버전 변환 ----------

/** 예전 버전 세이브를 지금 버전으로 바꾼다. 버전이 오를 때마다 여기에 단계를 추가한다. */
export function migrateSave(save) {
  const s = save;
  // 예: if (s.version === 1) { ...바꾸기...; s.version = 2; }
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
  const save = migrateSave(JSON.parse(JSON.stringify(raw)));
  if (!world.teams.some((t) => t.id === save.playerTeamId)) throw new Error('세이브에 있는 팀을 찾을 수 없어요');
  if (!Number.isInteger(save.round) || save.round < 0 || save.round > world.circuits.length) {
    throw new Error('세이브의 라운드 정보가 잘못됐어요');
  }
  if (typeof save.seed !== 'string' && typeof save.seed !== 'number') throw new Error('세이브의 시드 정보가 없어요');
  if (!save.teams || !save.cars || !Array.isArray(save.results)) throw new Error('세이브 내용이 일부 빠져 있어요');
  if (save.results.length !== save.round) throw new Error('세이브의 레이스 결과 수가 라운드와 맞지 않아요');
  if (!save.results.every((r) => isValidCompactResult(world, r))) throw new Error('세이브의 레이스 결과가 망가졌어요');
  return save;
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

/** 세이브를 복사할 수 있는 글자(세이브 코드)로 바꾼다 */
export function exportSaveCode(save) {
  const json = JSON.stringify(save);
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
  return checkSave(world, raw);
}

// ---------- 시즌 진행 ----------

/**
 * 끝난 레이스 결과를 세이브에 넣고 다음 라운드로 넘어간다.
 * 결과는 짧은 형태(compactResult)로 저장한다. 저장(saveGame)은 부른 쪽에서 한다.
 */
export function applyRaceResult(world, save, result) {
  const circuit = world.circuits[save.round];
  if (!circuit || circuit.id !== result.circuitId) throw new Error('이번 라운드의 레이스 결과가 아니에요');
  save.results.push(compactResult(world, result, save.round + 1));
  save.round += 1;
  return save;
}

// ---------- 설정 (세이브와 따로 저장: 테스트 모드 등) ----------
const SETTINGS_KEY = 'racingManager.settings';

/** 설정 읽기. 없거나 망가졌으면 기본값 */
export function loadSettings() {
  const s = storage();
  const base = { testMode: false };
  if (!s) return base;
  try {
    const raw = JSON.parse(s.getItem(SETTINGS_KEY) || '{}');
    return { ...base, testMode: raw.testMode === true };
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
