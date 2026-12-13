// 게임 데이터(data/world.json)를 불러오고, 값이 올바른지 검사한다.
// 화면(DOM)을 건드리지 않는다.

import { carScore } from './sim/race.js';
import { MAX_RESULT_ENTRIES } from './sim/season.js';
import { TRAITS } from './sim/career.js';
import { PERK_IDS, validPerks } from './sim/perks.js';

export { carScore };

const WORLD_URL = new URL('../data/world.json', import.meta.url).href;

const TIERS = ['strong', 'midfield', 'backmarker'];
const EXPECTED_TEAMS = 11;
const EXPECTED_TIER_COUNT = { strong: 4, midfield: 4, backmarker: 3 };
const CIRCUIT_TYPES = ['고속', '시가지', '테크니컬', '밸런스'];
const BOARD_GOAL_TYPES = ['constructorPosition', 'pointsFinishes'];
const CAR_STATS = ['powerUnit', 'aero', 'chassis', 'reliability'];
const DRIVER_STATS = ['speed', 'consistency', 'overtaking', 'defending', 'tyreManagement'];

/** world.json을 불러온다. 실패하면 이유가 담긴 오류를 던진다. */
export async function loadWorld() {
  let response;
  try {
    response = await fetch(WORLD_URL, { cache: 'no-cache' });
  } catch (err) {
    throw new Error(`게임 데이터를 불러오지 못했어요 (인터넷 연결 확인): ${err.message}`);
  }
  if (!response.ok) {
    throw new Error(`게임 데이터를 불러오지 못했어요 (응답 ${response.status})`);
  }
  try {
    return await response.json();
  } catch (err) {
    throw new Error(`게임 데이터 형식이 잘못됐어요: ${err.message}`);
  }
}

/**
 * 데이터를 검사한다.
 * errors: 게임이 제대로 돌지 않을 문제, warnings: 돌아가지만 확인이 필요한 것.
 * summary: 개수와 밸런스 추정치.
 */
export function validateWorld(world) {
  const errors = [];
  const warnings = [];
  const err = (msg) => errors.push(msg);
  const warn = (msg) => warnings.push(msg);

  if (!world || typeof world !== 'object') {
    return { errors: ['데이터가 비어 있어요'], warnings, summary: null };
  }

  for (const key of ['teams', 'drivers', 'cars', 'circuits']) {
    if (!Array.isArray(world[key])) err(`"${key}" 목록이 없어요`);
  }
  if (errors.length) return { errors, warnings, summary: null };

  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
  const isText = (v) => typeof v === 'string' && v.trim() !== '';
  const checkRange = (label, v, min, max) => {
    if (!isNum(v)) err(`${label}: 숫자가 아니에요 (${JSON.stringify(v)})`);
    else if (v < min || v > max) err(`${label}: ${v}은(는) 범위(${min}~${max}) 밖이에요`);
  };
  const indexById = (list, kind) => {
    const map = new Map();
    list.forEach((item, i) => {
      if (!isText(item?.id)) { err(`${kind} ${i + 1}번째: id가 없어요`); return; }
      if (map.has(item.id)) err(`${kind} id "${item.id}"가 중복돼요`);
      map.set(item.id, item);
    });
    return map;
  };

  const teamsById = indexById(world.teams, '팀');
  const driversById = indexById(world.drivers, '드라이버');
  const carsById = indexById(world.cars, '차량');
  indexById(world.circuits, '서킷');

  // 시즌
  const points = world.season?.points;
  if (!Array.isArray(points) || points.length !== 10 || !points.every(isNum)) {
    err('season.points: 1~10위 포인트 10개가 필요해요');
  }
  if (!isNum(world.season?.startYear)) err('season.startYear: 시작 연도가 없어요');
  if (!isNum(world.balance?.carSecondsPerPoint) || world.balance.carSecondsPerPoint <= 0) {
    err('balance.carSecondsPerPoint: 0보다 큰 숫자가 필요해요');
  }

  // 밸런스 수치와 타이어
  for (const key of ['driverSecondsPerPoint', 'setupSd', 'formSd', 'lapNoiseBase', 'lapNoisePerPoint', 'fuelStartPenalty', 'pitServiceMin', 'pitServiceMax']) {
    if (!isNum(world.balance?.[key]) || world.balance[key] < 0) err(`balance.${key}: 0 이상의 숫자가 필요해요`);
  }
  const lg = world.balance?.qualifying?.lapGame;
  if (!lg) err('balance.qualifying.lapGame: 예선 마지막 랩 미니게임 수치가 필요해요');
  else {
    if (!Number.isInteger(lg.corners) || lg.corners < 1) err('balance.qualifying.lapGame.corners: 1 이상 정수가 필요해요');
    for (const k of ['lapSeconds', 'brakeLead', 'perfect', 'good', 'missAfter']) if (!isNum(lg[k]) || lg[k] <= 0) err(`balance.qualifying.lapGame.${k}: 0보다 큰 숫자가 필요해요`);
    for (const k of ['perfect', 'good', 'early', 'late', 'miss']) if (!isNum(lg.grades?.[k])) err(`balance.qualifying.lapGame.grades.${k}: 숫자가 필요해요`);
  }
  const dq = world.balance?.qualifying?.drive;
  const GR = ['perfect', 'good', 'early', 'late', 'miss'];
  if (!dq || !Number.isInteger(dq.corners) || dq.corners < 1 || !(dq.timeScale > 0 && dq.timeScale <= 1) || !(dq.maxGain >= 0) || !(dq.maxLoss >= 0) ||
    !['brake', 'throttle'].every((k) => dq[k] && dq[k].perfect > 0 && dq[k].good >= dq[k].perfect && GR.every((x) => isNum(dq.grades?.[k]?.[x])))) {
    err('balance.qualifying.drive: corners, timeScale(0~1), brake·throttle { perfect, good }, grades { brake, throttle }, maxGain, maxLoss가 필요해요');
  }
  for (const c of world.circuits || []) {
    if (!Array.isArray(c.map) || c.map.length < 6) err(`circuits.${c.id}.map: 점이 6개 이상 필요해요`);
  }
  const pg = world.balance?.pitGame;
  if (!pg) err('balance.pitGame: 피트스톱 미니게임 수치가 필요해요');
  else {
    if (!Number.isInteger(pg.wheels) || pg.wheels < 1) err('balance.pitGame.wheels: 1 이상 정수가 필요해요');
    if (!Array.isArray(pg.sweepSeconds) || pg.sweepSeconds.length < pg.wheels || !pg.sweepSeconds.every((x) => isNum(x) && x > 0)) err('balance.pitGame.sweepSeconds: 타이어 수만큼 0보다 큰 숫자가 필요해요');
    for (const k of ['zoneWidth', 'perfectWithin', 'timeout']) if (!isNum(pg[k]) || pg[k] <= 0) err(`balance.pitGame.${k}: 0보다 큰 숫자가 필요해요`);
    for (const k of ['perfect', 'good', 'ok', 'miss']) if (!isNum(pg.grades?.[k])) err(`balance.pitGame.grades.${k}: 숫자가 필요해요`);
  }
  const rc = world.balance?.racecraft;
  if (!rc) err('balance.racecraft: 더티에어·DRS·스타트·실수 수치가 필요해요');
  else {
    for (const key of ['window', 'dirtyAirLoss', 'dirtyAirWear', 'slipGain', 'slipPassBonus', 'drsFromLap', 'drsGain', 'drsPassBonus', 'drsZoneBase', 'drsZoneStep', 'drsWetLimit', 'backOffGap', 'startBase', 'startSd', 'startPerPoint', 'badStartChance', 'badStartWetFactor', 'badStartLossMin', 'badStartLossMax', 'firstLapPassFactor', 'lightsStep', 'lightsHoldMin', 'lightsHoldMax', 'reactionMin', 'reactionRef', 'reactionPerSecond', 'reactionMaxGain', 'reactionMaxLoss', 'jumpStartPenalty', 'mistakeBase', 'mistakeWetFactor', 'mistakePressureFactor', 'mistakeLossMin', 'mistakeLossMax', 'lateBrakeLossMin', 'lateBrakeLossMax']) {
      if (!isNum(rc[key]) || rc[key] < 0) err(`balance.racecraft.${key}: 0 이상의 숫자가 필요해요`);
    }
    for (const key of ['startModePace', 'badStartModeFactor', 'mistakeModeFactor', 'lateBrakeBonus', 'lateBrakeFail']) {
      if (!['attack', 'normal', 'save'].every((m) => isNum(rc[key]?.[m]))) err(`balance.racecraft.${key}: attack, normal, save 숫자가 필요해요`);
    }
  }
  for (const mode of ['attack', 'normal', 'save']) {
    const m = world.balance?.paceModes?.[mode];
    if (!m || !isNum(m.pace) || !isNum(m.wear) || m.wear <= 0) err(`balance.paceModes.${mode}: pace, wear 숫자가 필요해요`);
  }
  const qc = world.balance?.qualifying;
  if (!qc || !Array.isArray(qc.sessions) || !qc.sessions.length) {
    err('balance.qualifying.sessions: 예선 단계 목록이 필요해요');
  } else {
    let prev = Infinity;
    qc.sessions.forEach((sess, i) => {
      const last = i === qc.sessions.length - 1;
      if (!isText(sess.name) || !Number.isInteger(sess.advance)) err(`예선 ${i + 1}단계: name과 advance(정수)가 필요해요`);
      else if (last ? sess.advance !== 0 : !(sess.advance > 0 && sess.advance < prev)) err(`예선 ${sess.name}: advance는 단계마다 줄어야 하고 마지막은 0이어야 해요`);
      if (!last) prev = sess.advance;
    });
    if (Number.isFinite(prev) && prev >= EXPECTED_TEAMS * 2) err('예선 첫 단계 advance가 출전 인원보다 많아요');
    if (!Number.isInteger(qc.maxRuns) || qc.maxRuns < 1) err('balance.qualifying.maxRuns: 1 이상의 정수가 필요해요');
    if (!Number.isInteger(qc.newSoftSets) || qc.newSoftSets < 1) err('balance.qualifying.newSoftSets: 1 이상의 정수가 필요해요');
    for (const key of ['usedTyrePenalty', 'trackEvolutionPerRun', 'mistakeLossMin', 'mistakeLossMax']) {
      if (!isNum(qc[key]) || qc[key] < 0) err(`balance.qualifying.${key}: 0 이상의 숫자가 필요해요`);
    }
    if (!isNum(qc.mistakeDeleteShare) || qc.mistakeDeleteShare < 0 || qc.mistakeDeleteShare > 1) err('balance.qualifying.mistakeDeleteShare: 0~1 숫자가 필요해요');
    for (const mode of ['safe', 'normal', 'attack']) {
      const m = qc.pushModes?.[mode];
      if (!m || !isText(m.name) || !isNum(m.pace) || !isNum(m.mistake) || m.mistake < 0 || m.mistake > 1) {
        err(`balance.qualifying.pushModes.${mode}: name, pace, mistake(0~1)가 필요해요`);
      }
    }
  }
  const compounds = world.tyres?.compounds ?? {};
  for (const c of ['soft', 'medium', 'hard', 'intermediate', 'wet']) {
    const t = compounds[c];
    if (!t || !isText(t.name) || !isNum(t.pace) || !isNum(t.wearPerLap) || t.wearPerLap <= 0) {
      err(`tyres.compounds.${c}: name, pace, wearPerLap가 필요해요`);
    }
  }
  for (const c of ['intermediate', 'wet']) {
    const t = compounds[c];
    if (t && !['wetMin', 'wetMax', 'offPacePerPoint', 'dryWearPerPoint'].every((k) => isNum(t[k]))) {
      err(`tyres.compounds.${c}: wetMin, wetMax, offPacePerPoint, dryWearPerPoint 숫자가 필요해요`);
    }
  }
  const wx = world.balance?.weather;
  const WX_KEYS = ['forecastMin', 'forecastMax', 'maxChance', 'wetStartShare', 'durationMin', 'durationMaxShare', 'heavyShare',
    'lightTarget', 'heavyTarget', 'wetApproach', 'wetStartFactor', 'dryPerLap', 'dryTyreWetPenalty', 'wetNoiseFactor', 'aiCallMin', 'aiCallMax',
    'radarRange', 'radarError', 'radarExactLaps', 'radarFullErrorLaps', 'adviceCrashCost'];
  if (!wx) err('balance.weather: 날씨 수치가 필요해요');
  else {
    for (const k of WX_KEYS) if (!isNum(wx[k]) || wx[k] < 0) err(`balance.weather.${k}: 0 이상의 숫자가 필요해요`);
    const rh = wx.rainHold;
    if (!rh || !['lookahead', 'maxWear', 'requestFactor'].every((k) => isNum(rh[k]) && rh[k] >= 0)) err('balance.weather.rainHold: lookahead·maxWear·requestFactor 숫자가 필요해요');
  }
  const kr = world.balance?.keyRaces;
  const KR_KEYS = ['target', 'min', 'max', 'strongScore', 'minGap', 'maxGap', 'deciderRounds', 'titleGap', 'battleTop', 'battleGap', 'mateGap', 'teamGap'];
  if (!kr || !KR_KEYS.every((k) => isNum(kr[k]) && kr[k] >= 0) || !(kr.min <= kr.target && kr.target <= kr.max)) err('balance.keyRaces: 중요한 레이스 수치(min ≤ target ≤ max)가 필요해요');
  else if (!['decider', 'title', 'battle', 'mate', 'teamBattle', 'rain', 'street', 'rival'].every((k) => isNum(kr.score?.[k]))) err('balance.keyRaces.score: 이유별 점수가 필요해요');
  const ic = world.balance?.incidents;
  const IC_KEYS = ['mechanicalPerPoint', 'crashBase', 'wetCrashFactor', 'slickOnWetPerPoint', 'firstLapFactor', 'underSafetyCarFactor',
    'safetyCarLapsMin', 'safetyCarLapsMax', 'scLapFactor', 'scGapClose', 'scMinGap',
    'scPitLossFactor', 'scWearFactor', 'aiScPitWindow', 'aiVscPitWindow', 'yellowLoss', 'yellowPassFactor', 'vscLapsMin', 'vscLapsMax',
    'vscLapFactor', 'vscPitLossFactor', 'vscWearFactor', 'redRestartGap', 'redMinLapsLeft', 'redRainWetness', 'redRainChance'];
  if (!ic) err('balance.incidents: 고장·사고·세이프티카 수치가 필요해요');
  else {
    for (const k of IC_KEYS) if (!isNum(ic[k]) || ic[k] < 0) err(`balance.incidents.${k}: 0 이상의 숫자가 필요해요`);
    for (const mode of ['attack', 'normal', 'save']) {
      if (!isNum(ic.crashModeFactor?.[mode])) err(`balance.incidents.crashModeFactor.${mode}: 숫자가 필요해요`);
    }
    for (const key of ['responseAfterCrash', 'responseAfterFailure']) {
      const r = ic[key];
      const ks = ['yellow', 'vsc', 'sc', 'red'];
      if (!r || !ks.every((k) => isNum(r[k]) && r[k] >= 0) || ks.reduce((a, k) => a + r[k], 0) > 1) err(`balance.incidents.${key}: 황색기·VSC·세이프티카·적색기 비율(합 1 이하)이 필요해요`);
    }
    const ct = ic.contact;
    if (!ct) err('balance.incidents.contact: 차끼리 충돌 수치가 필요해요');
    else {
      for (const k of ['base', 'wetFactor', 'firstLapFactor', 'defendFactor', 'attackerOutShare', 'penaltyChance', 'penalty']) {
        if (!isNum(ct[k]) || ct[k] < 0) err(`balance.incidents.contact.${k}: 0 이상의 숫자가 필요해요`);
      }
      if (!['attack', 'normal', 'save'].every((m) => isNum(ct.modeFactor?.[m]))) err('balance.incidents.contact.modeFactor: 공격·보통·절약 배율이 필요해요');
      const oc = ct.outcome;
      if (!oc || !['damage', 'oneOut', 'bothOut'].every((k) => isNum(oc[k]) && oc[k] >= 0) || Math.abs(oc.damage + oc.oneOut + oc.bothOut - 1) > 0.001) err('balance.incidents.contact.outcome: damage·oneOut·bothOut 비율(합 1)이 필요해요');
    }
    // 사고 종류 (5단계-38)
    const dm = ic.damage;
    if (!dm) err('balance.incidents.damage: 사고 종류 수치가 필요해요');
    else {
      const share = (o, ks) => o && ks.every((k) => isNum(o[k]) && o[k] >= 0) && Math.abs(ks.reduce((a, k) => a + o[k], 0) - 1) < 0.001;
      if (!share(dm.solo, ['heavy', 'spin', 'wing', 'puncture']) || !(dm.solo.heavy > 0)) err('balance.incidents.damage.solo: heavy(0보다 큼)·spin·wing·puncture 비율(합 1)이 필요해요');
      if (!share(dm.contact, ['spin', 'wing', 'puncture', 'touch'])) err('balance.incidents.damage.contact: spin·wing·puncture·touch 비율(합 1)이 필요해요');
      for (const k of ['spinLossMin', 'spinLossMax', 'spinWear', 'wingHitMin', 'wingHitMax', 'wingLapLossMin', 'wingLapLossMax', 'wingBoxMinLaps', 'wingPlanWindow', 'noseChangeMin', 'noseChangeMax', 'punctureLossMin', 'punctureLossMax', 'touchLossMin', 'touchLossMax']) {
        if (!isNum(dm[k]) || dm[k] < 0) err(`balance.incidents.damage.${k}: 0 이상의 숫자가 필요해요`);
      }
    }
  }
  const eco = world.economy;
  if (!eco || !Array.isArray(eco.prizeByPosition) || !eco.prizeByPosition.every((x) => isNum(x) && x >= 0)) {
    err('economy.prizeByPosition: 순위별 상금 목록이 필요해요');
  }
  const dv = eco?.development;
  if (!dv) err('economy.development: 개발 수치가 필요해요');
  else {
    for (const a of ['powerUnit', 'aero', 'chassis', 'reliability']) {
      if (!dv.areas?.[a] || !isText(dv.areas[a].name) || !Number.isInteger(dv.areas[a].delay) || dv.areas[a].delay < 1) {
        err(`economy.development.areas.${a}: name, delay(1 이상 정수)가 필요해요`);
      }
    }
    for (const p of ['small', 'medium', 'large']) {
      const pk = dv.packages?.[p];
      if (!pk || !isText(pk.name) || !isNum(pk.cost) || pk.cost <= 0 || !isNum(pk.gain) || pk.gain <= 0) {
        err(`economy.development.packages.${p}: name, cost, gain(0보다 큼)이 필요해요`);
      }
    }
    for (const k of ['maxStat', 'headroomBase', 'headroomMin', 'headroomMax', 'repeatFactor', 'resultSpread', 'lateSeasonRound', 'backmarkerLateBonus']) {
      if (!isNum(dv[k]) || dv[k] < 0) err(`economy.development.${k}: 0 이상의 숫자가 필요해요`);
    }
  }
  const ms = eco?.missions;
  for (const t of ['easy', 'medium', 'hard']) {
    if (!isNum(ms?.tiers?.[t]?.reward) || ms.tiers[t].reward < 0) err(`economy.missions.tiers.${t}.reward: 0 이상의 숫자가 필요해요`);
    const kinds = Object.keys(ms?.kinds || {}).filter((k) => isNum(ms.kinds[k][t]));
    if (kinds.length < 1) err(`economy.missions.kinds: ${t} 미션이 하나 이상 필요해요`);
  }
  for (const k of ['oneTop', 'bothTop', 'qualiTop', 'gain', 'bothFinish', 'beatRival']) {
    if (ms?.kinds?.[k] && Object.values(ms.kinds[k]).some((v) => !isNum(v))) err(`economy.missions.kinds.${k}: 숫자가 필요해요`);
  }
  if (ms?.kinds && Object.keys(ms.kinds).some((k) => !['oneTop', 'bothTop', 'qualiTop', 'gain', 'bothFinish', 'beatRival'].includes(k))) {
    err('economy.missions.kinds: 모르는 미션 종류가 있어요 (oneTop, bothTop, qualiTop, gain, bothFinish, beatRival)');
  }
  for (const k of ['pole', 'fastestLap', 'mover', 'driverOfDay']) {
    if (!isNum(eco?.bonuses?.[k]) || eco.bonuses[k] < 0) err(`economy.bonuses.${k}: 0 이상의 숫자가 필요해요`);
  }
  for (const k of ['reserve', 'paceRounds', 'strongLateSkip', 'reliabilityWeight']) {
    if (!isNum(eco?.ai?.[k]) || eco.ai[k] < 0) err(`economy.ai.${k}: 0 이상의 숫자가 필요해요`);
  }
  const cr = world.career;
  for (const k of ['carCarry', 'budgetCarry', 'sponsorBest', 'sponsorWorst', 'salaryCapShare', 'maxOfferSalary', 'maxContractYears', 'valueBase', 'valueFactor', 'eliteRating', 'eliteAmbition', 'statMin', 'statMax']) {
    if (!isNum(cr?.[k]) || cr[k] < 0) err(`career.${k}: 0 이상의 숫자가 필요해요`);
  }
  for (const k of TRAITS) {
    const tr = cr?.traits?.[k];
    if (!tr || !isText(tr.name) || !isText(tr.note) || !isNum(tr.ambition) || !isNum(tr.greed)) err(`career.traits.${k}: name, note, ambition, greed가 필요해요`);
  }
  const rk = cr?.rookies;
  if (!rk || !['min', 'max', 'ageMin', 'ageMax', 'statMin', 'statMax', 'salary'].every((k) => isNum(rk[k])) || rk.min > rk.max) {
    err('career.rookies: min, max, ageMin, ageMax, statMin, statMax, salary가 필요해요');
  }
  for (const k of ['first', 'last', 'nationalities']) {
    if (!Array.isArray(cr?.names?.[k]) || cr.names[k].length < 5 || !cr.names[k].every(isText)) err(`career.names.${k}: 이름 목록(5개 이상)이 필요해요`);
  }
  const dm = world.driverMode;
  const dsp = dm?.strategyPitch;
  if (!dsp || !Number.isInteger(dsp.maxStops) || dsp.maxStops < 1 || !Number.isInteger(dsp.minStint) || dsp.minStint < 1 ||
    !['agreeChance', 'closeSeconds', 'perSecond', 'minChance'].every((k) => isNum(dsp[k]) && dsp[k] >= 0)) {
    err('driverMode.strategyPitch: maxStops, minStint, agreeChance, closeSeconds, perSecond, minChance가 필요해요');
  }
  const dc = dm?.create;
  if (!dc || !['age', 'total', 'min', 'max'].every((k) => isNum(dc[k])) || dc.min > dc.max || dc.total < dc.min * 5 || dc.total > dc.max * 5) {
    err('driverMode.create: age, total, min, max가 필요해요 (total은 min×5 ~ max×5)');
  }
  const dp = dm?.potential;
  if (!dp || !['headroomMin', 'headroomMax', 'statSpread'].every((k) => isNum(dp[k])) || !Array.isArray(dp.stars) || dp.stars.length !== 4 || !dp.stars.every(isNum)) {
    err('driverMode.potential: headroomMin, headroomMax, statSpread, stars(숫자 4개)가 필요해요');
  }
  const doff = dm?.offers;
  if (!doff || !['count', 'minRank', 'salaryNoiseMin', 'salaryNoiseMax'].every((k) => isNum(doff[k])) || !Array.isArray(doff.goals) || !doff.goals.length ||
    !doff.goals.every((g) => isNum(g.maxRank) && ['podiums', 'pointsFinishes', 'beatTeammate'].includes(g.type) && isNum(g.target) && isText(g.text)) ||
    doff.goals[doff.goals.length - 1].maxRank < world.teams.length) {
    err('driverMode.offers: count, minRank, salaryNoiseMin, salaryNoiseMax, goals가 필요해요 (마지막 goal의 maxRank는 팀 수 이상)');
  }
  if (!isNum(dm?.start?.trust) || !isNum(dm?.start?.reputation)) err('driverMode.start: trust, reputation이 필요해요');
  // 인터뷰·랜덤 이벤트 (5단계-30)
  const okEff = (e) => e && typeof e === 'object' && ['trust', 'rep', 'money', 'tp', 'xp'].every((k) => e[k] === undefined || isNum(e[k])) &&
    (e.injury === undefined || (Array.isArray(e.injury) && e.injury.length === 2 && e.injury.every((v) => Number.isInteger(v) && v > 0)));
  const iv = dm?.interview;
  if (!iv || !isText(iv.pre?.question?.rival) || !isText(iv.pre?.question?.mate) || !Array.isArray(iv.pre.answers) || !iv.pre.answers.length ||
    !iv.pre.answers.every((a) => isText(a.id) && isText(a.text) && typeof a.hint === 'string' && okEff(a.kept) && okEff(a.broken))) err('driverMode.interview.pre: question { rival, mate }, answers [{ id, text, hint, kept, broken }]가 필요해요');
  for (const k of ['win', 'podium', 'points', 'noPoints', 'crash', 'mechanical', 'collision']) {
    const q = iv?.post?.[k];
    if (!q || !isText(q.question) || !Array.isArray(q.answers) || !q.answers.length || !q.answers.every((a) => isText(a.text) && okEff(a))) err(`driverMode.interview.post.${k}: question, answers [{ text, trust, rep }]가 필요해요`);
  }
  const evc = dm?.events;
  const CONDS = ['any', 'rival', 'goodForm', 'poorForm', 'rich', 'mateClose', 'notInjured'];
  if (!evc || !(evc.chance >= 0 && evc.chance <= 1) || !['minGap', 'richFrom', 'mateCloseGap'].every((k) => isNum(evc[k]) && evc[k] >= 0) || !Array.isArray(evc.list) || !evc.list.length) err('driverMode.events: chance(0~1), minGap, richFrom, mateCloseGap, list가 필요해요');
  const evIds = new Set();
  for (const ev of evc?.list || []) {
    if (!isText(ev.id) || evIds.has(ev.id) || !CONDS.includes(ev.cond || 'any') || !isText(ev.title) || !isText(ev.text) || !Array.isArray(ev.choices) || ev.choices.length < 2 ||
      !ev.choices.every((c) => isText(c.text) && okEff(c) && (c.risk === undefined || (c.risk.chance > 0 && c.risk.chance < 1 && okEff(c.risk.fail))))) err(`driverMode.events: 이벤트 ${ev.id} (id 겹침 없이, cond, title, text, choices 2개 이상)`);
    evIds.add(ev.id);
  }
  const ng = dm?.negotiation;
  if (!ng || !['salary', 'years', 'lead'].every((k) => isNum(ng.base?.[k])) || !['repFrom', 'repWeight', 'trustWeight', 'otherOffers', 'leadMatePenalty', 'min', 'max', 'salaryUp'].every((k) => isNum(ng[k]) && ng[k] >= 0) ||
    !(ng.walkAway >= 0 && ng.walkAway <= 1) || ng.min > ng.max) err('driverMode.negotiation: base { salary, years, lead }, repFrom, repWeight, trustWeight, otherOffers, leadMatePenalty, min ≤ max, walkAway(0~1), salaryUp이 필요해요');
  if (!['rankWeight', 'beat', 'season', 'keyGap'].every((k) => isNum(dm?.rival?.[k]) && dm.rival[k] >= 0)) err('driverMode.rival: rankWeight, beat, season, keyGap(0 이상)이 필요해요');
  if (!['window', 'delay', 'agreeWear', 'maxWear'].every((k) => isNum(dm?.noPit?.[k]) && dm.noPit[k] >= 0)) err('driverMode.noPit: window, delay, agreeWear, maxWear(0 이상)가 필요해요');
  const rep = dm?.reputation;
  for (const k of ['win', 'podium', 'aboveExpected', 'poorFrom', 'poor', 'softZone', 'fade', 'seasonPoorFrom', 'seasonPoor']) {
    if (!isNum(rep?.[k])) err(`driverMode.reputation.${k}: 숫자가 필요해요`);
  }
  if (!(rep?.softZone > 0) || !Array.isArray(rep?.season) || !rep.season.every((x) => Array.isArray(x) && x.length === 2 && x.every(isNum))) {
    err('driverMode.reputation: softZone(0보다 큼), season([[순위, 평판], ...])이 필요해요');
  }
  const con = dm?.contracts;
  for (const k of ['margin', 'noise', 'repWeight', 'topRank', 'topBar', 'topPlace', 'topReputation', 'renewMargin', 'trustWeight', 'lastChanceSalary']) {
    if (!isNum(con?.[k])) err(`driverMode.contracts.${k}: 숫자가 필요해요`);
  }
  if (!Array.isArray(con?.form) || !con.form.every((x) => Array.isArray(x) && x.length === 2 && x.every(isNum))) err('driverMode.contracts.form: [[순위, 가산], ...]이 필요해요');
  const leg = dm?.legacy;
  if (!leg || !['perScore', 'champion', 'win', 'podium'].every((k) => isNum(leg.coins?.[k]) && leg.coins[k] >= 0)) err('driverMode.legacy.coins: perScore, champion, win, podium(0 이상)이 필요해요');
  for (const k of ['points', 'maxStat', 'potential', 'reputation']) {
    const u = leg?.upgrades?.[k];
    if (!u || !(u.step > 0) || !Number.isInteger(u.perm?.max) || u.perm.max < 0 || !(u.perm.cost > 0) || !isNum(u.perm.costStep) || u.perm.costStep < 0 ||
      !Number.isInteger(u.once?.max) || u.once.max < 0 || !(u.once.cost > 0)) {
      err(`driverMode.legacy.upgrades.${k}: step, perm { max, cost, costStep }, once { max, cost }가 필요해요`);
    }
  }
  const care = dm?.care;
  if (!care || !(care.cost > 0) || !Number.isInteger(care.max) || care.max < 0 || !(care.share >= 0 && care.share <= 1)) err('driverMode.care: cost, max, share(0~1)가 필요해요');
  const brk = dm?.breakthrough;
  if (!brk || !['cost', 'costStep', 'max', 'perStat'].every((k) => isNum(brk[k]) && brk[k] >= 0)) err('driverMode.breakthrough: cost, costStep, max, perStat이 필요해요');
  const col = dm?.collect;
  const colIds = new Set();
  if (!col || !Array.isArray(col.sets) || !col.sets.length) err('driverMode.collect.sets: 세트 목록이 필요해요');
  for (const st of col?.sets || []) {
    if (!isText(st.id) || !isText(st.name) || !isText(st.icon) || !Array.isArray(st.items) || !st.items.length) err(`driverMode.collect: 세트 ${st.id}의 id, name, icon, items가 필요해요`);
    for (const it of st.items || []) {
      if (!isText(it.id) || colIds.has(it.id) || !isText(it.name) || !isText(it.icon) || !(it.price > 0) ||
        (it.need !== undefined && !Object.entries(it.need).every(([k, n]) => ['wins', 'podiums', 'championships'].includes(k) && Number.isInteger(n) && n > 0))) {
        err(`driverMode.collect: 수집품 ${it.id} (id는 겹치면 안 됨, price > 0, need는 wins·podiums·championships)`);
      }
      colIds.add(it.id);
    }
  }
  const ret = dm?.retire;
  if (!ret || !['age', 'forceAge', 'statDrop'].every((k) => isNum(ret[k])) || ret.age > ret.forceAge) err('driverMode.retire: age, forceAge, statDrop이 필요해요 (age ≤ forceAge)');
  for (const k of ['xpBase', 'xpPerPlace', 'xpPerTrainingPoint', 'trainingPerWeekend', 'costBase', 'costFrom', 'costPerPoint']) {
    if (!isNum(dm?.growth?.[k]) || dm.growth[k] < 0) err(`driverMode.growth.${k}: 0 이상의 숫자가 필요해요`);
  }
  if (!(dm?.growth?.xpPerTrainingPoint > 0)) err('driverMode.growth.xpPerTrainingPoint: 0보다 커야 해요');
  const tr = dm?.trust;
  for (const k of ['beatMate', 'loseMate', 'mateOut', 'aboveExpected', 'crash', 'mechanical', 'dsq', 'mistake', 'mistakeMax', 'goalDone', 'drift', 'softZone', 'maxChange', 'acceptMin', 'acceptMax', 'obeyOrder', 'ignoreOrder', 'collisionFault']) {
    if (!isNum(tr?.[k])) err(`driverMode.trust.${k}: 숫자가 필요해요`);
  }
  if (!Array.isArray(tr?.accept) || tr.accept.length !== 2 || !tr.accept.every((x) => Array.isArray(x) && x.length === 2 && x.every(isNum)) || tr.accept[0][0] === tr.accept[1][0]) {
    err('driverMode.trust.accept: [[신뢰도, 확률], [신뢰도, 확률]]가 필요해요');
  }
  if (!isNum(tr?.scShare) || tr.scShare < 0 || tr.scShare > 1) err('driverMode.trust.scShare: 0~1 숫자가 필요해요');
  if (!isNum(tr?.agreeGain)) err('driverMode.trust.agreeGain: 숫자가 필요해요');
  const rcl = dm?.radioCalls;
  for (const k of ['max', 'gap', 'closeGap', 'tyreDiff', 'obeyTrust', 'refuseTrust', 'swapLoss', 'defendGap', 'defendPassFactor', 'defendLoss', 'defendWear', 'letByWearSave', 'planBMinLaps', 'undercutGap', 'undercutWorth', 'extendWear', 'extendLaps', 'pushLaps', 'pushGap']) {
    if (!isNum(rcl?.[k])) err(`driverMode.radioCalls.${k}: 숫자가 필요해요`);
  }
  if (!Array.isArray(dm?.nationalities) || dm.nationalities.length < 2 || !dm.nationalities.every(isText)) err('driverMode.nationalities: 국적 목록이 필요해요');
  const st = world.staff;
  const staffFields = { technicalDirector: ['salary', 'delayFactor'], raceEngineer: ['salary', 'pitSave'], facility: ['cost', 'gainBonus'] };
  for (const kind of Object.keys(staffFields)) {
    const s = st?.[kind];
    if (!s || !isText(s.name) || !isText(s.note) || !Array.isArray(s.levels) || s.levels.length < 2 ||
      !s.levels.every((lv) => isText(lv.name) && staffFields[kind].every((k) => isNum(lv[k]) && lv[k] >= 0))) {
      err(`staff.${kind}: name, note, levels(name, ${staffFields[kind].join(', ')})가 필요해요`);
    }
  }
  for (const k of ['badMissPlaces', 'fireAfter', 'pointsGoalFromRank', 'offers']) {
    if (!isNum(world.board?.[k]) || world.board[k] < 1) err(`board.${k}: 1 이상의 숫자가 필요해요`);
  }
  const tm = world.tyres?.model;
  if (!tm || !isNum(tm.wearPenaltyPer100) || !isNum(tm.cliffStart) || !isNum(tm.cliffFactor)) {
    err('tyres.model: wearPenaltyPer100, cliffStart, cliffFactor가 필요해요');
  }
  if (errors.length) return { errors, warnings, summary: null };

  // 팀
  const driverOwner = new Map();
  const carOwner = new Map();
  const tierCount = { strong: 0, midfield: 0, backmarker: 0 };
  for (const t of world.teams) {
    const label = `팀 "${t.name ?? t.id}"`;
    if (!isText(t.name)) err(`${label}: 이름이 없어요`);
    if (!/^#[0-9a-fA-F]{6}$/.test(t.color ?? '')) err(`${label}: 색상은 #RRGGBB 형식이어야 해요 (${t.color})`);
    if (t.color2 !== undefined && !/^#[0-9a-fA-F]{6}$/.test(t.color2)) err(`${label}: 두 번째 색상은 #RRGGBB 형식이어야 해요 (${t.color2})`);
    if (!TIERS.includes(t.tier)) err(`${label}: 등급은 ${TIERS.join('/')} 중 하나여야 해요 (${t.tier})`);
    else tierCount[t.tier] += 1;
    checkRange(`${label} 예산`, t.budget, 1, 1000);
    checkRange(`${label} 스폰서 수입`, t.sponsor, 0, 1000);

    if (!carsById.has(t.carId)) err(`${label}: 없는 차량 "${t.carId}"를 가리켜요`);
    else if (carOwner.has(t.carId)) err(`${label}: 차량 "${t.carId}"를 "${carOwner.get(t.carId)}" 팀과 같이 써요`);
    else carOwner.set(t.carId, t.id);

    if (!Array.isArray(t.driverIds) || t.driverIds.length !== 2) {
      err(`${label}: 드라이버는 정확히 2명이어야 해요`);
    } else {
      for (const d of t.driverIds) {
        if (!driversById.has(d)) err(`${label}: 없는 드라이버 "${d}"를 가리켜요`);
        else if (driverOwner.has(d)) err(`${label}: 드라이버 "${d}"가 "${driverOwner.get(d)}" 팀에도 있어요`);
        else driverOwner.set(d, t.id);
      }
    }

    const g = t.boardGoal;
    if (!g || !BOARD_GOAL_TYPES.includes(g.type) || !isNum(g.target) || !isText(g.text)) {
      err(`${label}: 이사회 목표(type, target, text)가 잘못됐어요`);
    }
  }
  if (world.teams.length !== EXPECTED_TEAMS) err(`팀은 ${EXPECTED_TEAMS}개여야 해요 (지금 ${world.teams.length}개)`);
  for (const tier of TIERS) {
    if (tierCount[tier] !== EXPECTED_TIER_COUNT[tier]) {
      warn(`${tier} 등급 팀이 ${tierCount[tier]}개예요 (계획: ${EXPECTED_TIER_COUNT[tier]}개)`);
    }
  }

  // 차량
  for (const c of world.cars) {
    for (const s of CAR_STATS) checkRange(`차량 "${c.id}" ${s}`, c[s], 0, 100);
    if (!carOwner.has(c.id)) warn(`차량 "${c.id}"를 쓰는 팀이 없어요`);
  }

  // 드라이버 특기 (5단계-40)
  const pk = world.perks;
  if (!pk || !isNum(pk.wetFrom) || !isNum(pk.rookieChance) || !pk.list) err('perks: wetFrom, rookieChance, list가 필요해요');
  else for (const id of PERK_IDS) if (!pk.list[id] || !isText(pk.list[id].name) || !isText(pk.list[id].desc)) err(`perks.list.${id}: name, desc가 필요해요`);

  // 드라이버
  for (const d of world.drivers) {
    const label = `드라이버 "${d.name ?? d.id}"`;
    if (!isText(d.name)) err(`${label}: 이름이 없어요`);
    if (!isText(d.nationality)) err(`${label}: 국적이 없어요`);
    checkRange(`${label} 나이`, d.age, 17, 45);
    for (const s of DRIVER_STATS) checkRange(`${label} ${s}`, d[s], 0, 100);
    checkRange(`${label} 연봉`, d.salary, 0, 100);
    if (!TRAITS.includes(d.trait)) err(`${label}: 성향(trait)은 ${TRAITS.join('/')} 중 하나여야 해요 (${d.trait})`);
    if (d.perks !== undefined && !validPerks(d.perks)) err(`${label}: 특기(perks)는 ${PERK_IDS.join('/')} 중 겹치지 않게 2개까지예요`);
    if (!Number.isInteger(d.contractEnd) || d.contractEnd < (world.season?.startYear ?? 0)) {
      err(`${label}: 계약 만료 시즌이 잘못됐어요 (${d.contractEnd})`);
    }
  }
  const reserves = world.drivers.filter((d) => !driverOwner.has(d.id));
  if (world.drivers.length - reserves.length !== EXPECTED_TEAMS * 2) err(`팀에 소속된 드라이버는 ${EXPECTED_TEAMS * 2}명이어야 해요`);
  if (reserves.length < 1) warn('예비 드라이버가 없어요');
  if (world.drivers.length > MAX_RESULT_ENTRIES) err(`드라이버는 ${MAX_RESULT_ENTRIES}명까지만 넣을 수 있어요 (레이스 결과 저장 방식 때문)`);

  // 서킷
  const typeCount = Object.fromEntries(CIRCUIT_TYPES.map((t) => [t, 0]));
  for (const c of world.circuits) {
    const label = `서킷 "${c.name ?? c.id}"`;
    if (!isText(c.name)) err(`${label}: 이름이 없어요`);
    if (!CIRCUIT_TYPES.includes(c.type)) err(`${label}: 성격은 ${CIRCUIT_TYPES.join('/')} 중 하나여야 해요 (${c.type})`);
    else typeCount[c.type] += 1;
    if (!Number.isInteger(c.laps)) err(`${label}: 랩 수는 정수여야 해요`);
    checkRange(`${label} 랩 수`, c.laps, 20, 90);
    checkRange(`${label} 기본 랩타임`, c.baseLapTime, 50, 150);
    checkRange(`${label} 피트 손실 시간`, c.pitLossTime, 10, 40);
    checkRange(`${label} 추월 난이도`, c.overtakingDifficulty, 0, 100);
    checkRange(`${label} 파워 가중치`, c.powerWeight, 0, 1);
    checkRange(`${label} 공력 가중치`, c.aeroWeight, 0, 1);
    checkRange(`${label} 비 올 확률`, c.rainChance, 0, 1);
    // 서킷 맵: 직접 그린 단순한 윤곽 [x, y] 점 목록 (0~100, 첫 점이 출발선, 점 순서가 달리는 방향)
    if (!Array.isArray(c.map) || c.map.length < 8 || c.map.length > 60
      || !c.map.every((q) => Array.isArray(q) && q.length === 2 && q.every((v) => isNum(v) && v >= 0 && v <= 100))) {
      err(`${label}: 서킷 맵은 [x, y] 점(0~100) 8~60개여야 해요`);
    }
    // 온보드 보기 배경 (없으면 사막 낮)
    if (c.scene !== undefined && (!['desert', 'city', 'green', 'mountain'].includes(c.scene?.theme) || typeof c.scene.night !== 'boolean')) {
      err(`${label}: 배경(scene)은 theme(desert/city/green/mountain)과 night(true/false)가 있어야 해요`);
    }
    // 서킷 특징 (온보드 그림용): 높이 elev [맵 점, m], features (터널·뱅크·물가·성벽·네온·다리·랜드마크)
    const n = Array.isArray(c.map) ? c.map.length : 0;
    const okAt = (v) => isNum(v) && v >= 0 && v < n;
    if (c.elev !== undefined && (!Array.isArray(c.elev) || c.elev.length < 2 || !c.elev.every((e) => Array.isArray(e) && okAt(e[0]) && isNum(e[1]) && Math.abs(e[1]) <= 150))) {
      err(`${label}: 높이(elev)는 [맵 점 번호, 높이 m] 목록이어야 해요`);
    }
    for (const f of c.features || []) {
      const range = ['tunnel', 'bank', 'water', 'castle', 'neon'].includes(f.type);
      const point = ['bridge', 'landmark'].includes(f.type);
      const ok = (range && okAt(f.from) && okAt(f.to)) || (point && okAt(f.at));
      const extra = (f.type !== 'bank' || (isNum(f.deg) && f.deg > 0 && f.deg <= 30))
        && (!['water', 'landmark'].includes(f.type) || f.side === 1 || f.side === -1)
        && (f.type !== 'landmark' || ['wheel', 'tower', 'stadium', 'sphere', 'oldbank', 'dunes'].includes(f.kind));
      if (!ok || !extra) err(`${label}: 서킷 특징 ${JSON.stringify(f)}이(가) 잘못됐어요`);
    }
    if (!Number.isInteger(c.drsZones) || c.drsZones < 1 || c.drsZones > 4) err(`${label}: DRS 구간 수(drsZones)는 1~4 정수여야 해요`);
    if (c.drsAt !== undefined && (!Array.isArray(c.drsAt) || c.drsAt.length !== c.drsZones || !c.drsAt.every((v) => isNum(v) && v >= 0 && v < (Array.isArray(c.map) ? c.map.length : 0)))) err(`${label}: drsAt은 DRS 구간 수만큼의 맵 점 번호여야 해요`);
    if (isNum(c.powerWeight) && isNum(c.aeroWeight) && c.powerWeight + c.aeroWeight > 1) {
      err(`${label}: 파워+공력 가중치 합이 1을 넘어요`);
    }
    if (isNum(c.laps) && isNum(c.baseLapTime)) {
      const minutes = (c.laps * c.baseLapTime) / 60;
      if (minutes < 70 || minutes > 120) warn(`${label}: 레이스 길이가 약 ${Math.round(minutes)}분이에요 (보통 80~100분)`);
    }
  }
  if (world.circuits.length !== 24) err(`서킷은 24개여야 해요 (지금 ${world.circuits.length}개)`);

  // 밸런스 추정: 서킷마다 가장 빠른 차와 가장 느린 차의 랩타임 차이
  let lapGap = null;
  if (!errors.length) {
    const sec = world.balance.carSecondsPerPoint;
    const gaps = world.circuits.map((circuit) => {
      const scores = world.teams.map((t) => carScore(carsById.get(t.carId), circuit));
      return (Math.max(...scores) - Math.min(...scores)) * sec;
    });
    lapGap = {
      min: Math.min(...gaps),
      max: Math.max(...gaps),
      avg: gaps.reduce((a, b) => a + b, 0) / gaps.length,
    };
    if (lapGap.avg < 1 || lapGap.avg > 1.5) {
      warn(`가장 빠른 차와 느린 차의 랩당 차이가 평균 ${lapGap.avg.toFixed(2)}초예요 (목표 1~1.5초)`);
    }
  }

  return {
    errors,
    warnings,
    summary: {
      teams: world.teams.length,
      drivers: world.drivers.length - reserves.length,
      reserves: reserves.length,
      circuits: world.circuits.length,
      circuitTypes: typeCount,
      lapGap,
    },
  };
}
