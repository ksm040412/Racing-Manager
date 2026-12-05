// 시즌 진행: 포인트 계산과 드라이버/컨스트럭터 순위 집계.
// 화면(DOM)을 건드리지 않는다.

/** 순위에 따른 포인트 (실격은 0점) */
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
