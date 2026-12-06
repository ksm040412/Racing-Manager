// 시즌 진행: 포인트 계산과 드라이버/컨스트럭터 순위 집계.
// 화면(DOM)을 건드리지 않는다.

/** 순위에 따른 포인트 (리타이어·실격은 0점) */
export function pointsFor(world, position, status = 'finished') {
  if (status !== 'finished') return 0;
  return world.season.points[position - 1] ?? 0;
}

/**
 * 레이스 결과 목록으로 순위표를 만든다.
 * results: getRaceResult 결과 배열 (라운드 순서)
 * 돌려주는 값: { drivers: [...], constructors: [...] } 1위부터
 */
export function computeStandings(world, results) {
  const drivers = new Map();
  const constructors = new Map();

  const driverEntry = (driverId, teamId) => {
    if (!drivers.has(driverId)) drivers.set(driverId, { driverId, teamId, points: 0, wins: 0, podiums: 0, finishes: [] });
    const entry = drivers.get(driverId);
    entry.teamId = teamId; // 시즌 중 이적하면 마지막 소속 팀
    return entry;
  };
  const teamEntry = (teamId) => {
    if (!constructors.has(teamId)) constructors.set(teamId, { teamId, points: 0, wins: 0, podiums: 0, finishes: [] });
    return constructors.get(teamId);
  };

  // 아직 레이스를 안 했어도 모든 팀과 드라이버가 순위표에 나오게
  for (const team of world.teams) {
    teamEntry(team.id);
    for (const d of team.driverIds) driverEntry(d, team.id);
  }

  for (const result of results) {
    for (const row of result.rows) {
      const pts = pointsFor(world, row.position, row.status);
      const finish = row.status === 'finished' ? row.position : null;
      for (const entry of [driverEntry(row.driverId, row.teamId), teamEntry(row.teamId)]) {
        entry.points += pts;
        if (finish === 1) entry.wins += 1;
        if (finish !== null && finish <= 3) entry.podiums += 1;
        if (finish !== null) entry.finishes.push(finish);
      }
    }
  }

  return {
    drivers: rank([...drivers.values()]),
    constructors: rank([...constructors.values()]),
  };
}

/** 포인트 → 우승 횟수 → 더 좋은 순위를 많이 한 쪽 순으로 정렬하고 순위를 매긴다 */
function rank(list) {
  list.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.wins !== a.wins) return b.wins - a.wins;
    const fa = [...a.finishes].sort((x, y) => x - y);
    const fb = [...b.finishes].sort((x, y) => x - y);
    for (let i = 0; i < Math.max(fa.length, fb.length); i++) {
      const x = fa[i] ?? Infinity;
      const y = fb[i] ?? Infinity;
      if (x !== y) return x - y;
    }
    return 0;
  });
  return list.map((entry, i) => ({ ...entry, position: i + 1 }));
}

// ---------- 시즌 진행 ----------

/**
 * 이번 시즌의 시드. 첫 시즌은 세이브 시드 그대로(예전 세이브와 같은 결과), 다음 시즌부터는 시즌 번호를 붙인다.
 * 레이스 주말·개발 같은 시즌 안의 난수는 모두 이 값으로 만든다.
 */
export function seasonSeed(save) {
  return save.seasonNo > 1 ? `${save.seed}:s${save.seasonNo}` : save.seed;
}

/** 라운드마다 쓰는 레이스 주말 시드. 같은 세이브·라운드면 예선과 결승 결과가 같다. (seed: seasonSeed 값) */
export function weekendSeed(seed, round) {
  return `${seed}:r${round}`;
}

// 결과 저장용 번호는 한 글자(0-9, a-z)로 적는다. 그래서 드라이버·팀은 각각 36명/36팀까지.
const CODE_CHARS = 36;
export const MAX_RESULT_ENTRIES = CODE_CHARS;

function encodeIndexes(list) {
  return list.map((i) => {
    if (!Number.isInteger(i) || i < 0 || i >= CODE_CHARS) throw new Error('결과를 저장할 수 없는 번호예요');
    return i.toString(36);
  }).join('');
}

function decodeIndexes(text) {
  return String(text).split('').map((ch) => parseInt(ch, 36));
}

/**
 * 레이스 결과를 세이브에 넣을 짧은 형태로 바꾼다 (세이브 코드가 너무 길어지지 않게).
 * { r: 라운드(1부터), c: 서킷 id, d: 완주 순서대로 드라이버 번호 글자, t: 같은 순서의 팀 번호 글자,
 *   x: 실격 바로 앞의 리타이어 수(있을 때만), q: 맨 뒤에서부터 실격 수(있을 때만), f: 가장 빠른 랩 드라이버 번호 글자 }
 * 순서는 완주 → 리타이어 → 실격. x는 3단계-1에서 추가 (예전 세이브에는 없어서 0으로 읽는다)
 * 번호는 world.json의 drivers / teams 목록 순서다. (그래서 그 목록 순서는 바꾸지 않고 뒤에 추가만 한다)
 */
export function compactResult(world, result, round) {
  const driverIndex = new Map(world.drivers.map((d, i) => [d.id, i]));
  const teamIndex = new Map(world.teams.map((t, i) => [t.id, i]));
  const rows = [...result.rows].sort((a, b) => a.position - b.position);
  const compact = {
    r: round,
    c: result.circuitId,
    d: encodeIndexes(rows.map((row) => driverIndex.get(row.driverId))),
    t: encodeIndexes(rows.map((row) => teamIndex.get(row.teamId))),
  };
  const dnf = rows.filter((row) => row.status === 'dnf').length;
  const dsq = rows.filter((row) => row.status === 'dsq').length;
  if (dnf) compact.x = dnf;
  if (dsq) compact.q = dsq;
  if (result.fastestLap) compact.f = encodeIndexes([driverIndex.get(result.fastestLap.driverId)]);
  return compact;
}

/** 짧은 결과가 올바른 모양인지 (세이브 검사용) */
export function isValidCompactResult(world, compact) {
  if (!compact || typeof compact.c !== 'string' || typeof compact.d !== 'string' || typeof compact.t !== 'string') return false;
  const d = decodeIndexes(compact.d);
  const t = decodeIndexes(compact.t);
  if (![compact.x, compact.q].every((v) => v === undefined || (Number.isInteger(v) && v >= 0))) return false;
  const tail = (compact.x || 0) + (compact.q || 0);
  return d.length === t.length && d.length > 0 && tail <= d.length &&
    d.every((i) => i >= 0 && i < world.drivers.length) &&
    t.every((i) => i >= 0 && i < world.teams.length);
}

/** 짧은 결과를 다시 읽기 쉬운 형태로: { round, circuitId, fastestDriverId, rows: [{ position, driverId, teamId, status('finished'|'dnf'|'dsq') }] } */
export function expandResult(world, compact) {
  const d = decodeIndexes(compact.d);
  const t = decodeIndexes(compact.t);
  const dsq = compact.q || 0;
  const dnf = compact.x || 0;
  const rows = d.map((di, i) => {
    const driver = world.drivers[di];
    const team = world.teams[t[i]];
    if (!driver || !team) throw new Error(`라운드 ${compact.r} 결과에 없는 드라이버나 팀이 있어요`);
    return {
      position: i + 1,
      driverId: driver.id,
      teamId: team.id,
      status: i >= d.length - dsq ? 'dsq' : i >= d.length - dsq - dnf ? 'dnf' : 'finished',
    };
  });
  const fastest = compact.f !== undefined ? world.drivers[decodeIndexes(compact.f)[0]] : null;
  return { round: compact.r, circuitId: compact.c, fastestDriverId: fastest ? fastest.id : null, rows };
}

/** 세이브의 결과들로 지금 순위표를 만든다 */
export function seasonStandings(world, save) {
  return computeStandings(world, save.results.map((c) => expandResult(world, c)));
}

/**
 * 한 레이스를 한 팀 입장에서 요약: 모든 행의 포인트, 우승자, 그 팀 드라이버들의 순위와 포인트.
 * result: expandResult 결과 또는 getRaceResult 결과
 */
export function raceSummary(world, result, teamId) {
  const rows = result.rows.map((row) => ({ ...row, points: pointsFor(world, row.position, row.status) }));
  const mine = rows.filter((row) => row.teamId === teamId);
  return {
    rows, // 모든 행 + points
    winner: rows.find((row) => row.position === 1 && row.status === 'finished') || null,
    mine,
    teamPoints: mine.reduce((sum, row) => sum + row.points, 0),
  };
}

/** 시즌 24라운드를 모두 끝냈는지 */
export function isSeasonOver(world, save) {
  return save.round >= world.circuits.length;
}

/**
 * 이사회 목표 달성 여부.
 * constructorPosition: 컨스트럭터 target위 이내 / pointsFinishes: 포인트를 딴 레이스(드라이버 한 명당 1번) target회 이상
 * 돌려주는 값: { text, type, target, value, achieved }
 */
export function boardGoalStatus(world, save, standings = seasonStandings(world, save)) {
  const team = world.teams.find((t) => t.id === save.playerTeamId);
  const goal = (save.board && save.board.goal) || team.boardGoal; // 2시즌부터는 시즌마다 정한 목표 (js/sim/board.js)
  let value;
  if (goal.type === 'constructorPosition') {
    value = standings.constructors.find((c) => c.teamId === team.id).position;
    return { text: goal.text, type: goal.type, target: goal.target, value, achieved: value <= goal.target };
  }
  value = 0;
  for (const compact of save.results) {
    const result = expandResult(world, compact);
    value += result.rows.filter((r) => r.teamId === team.id && pointsFor(world, r.position, r.status) > 0).length;
  }
  return { text: goal.text, type: goal.type, target: goal.target, value, achieved: value >= goal.target };
}
