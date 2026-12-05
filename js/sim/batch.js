// 밸런스 점검용: 레이스를 여러 번 돌려 팀별 성적을 모은다.
// 화면(DOM)을 건드리지 않는다.

import { simulateRace } from './race.js';

/**
 * 서킷을 돌아가며 count번 레이스를 돌린다.
 * 돌려주는 값: { count, teams: [{ teamId, tier, wins, podiums, avgFinish, points }], totals, extras }
 */
export function runBatch(world, count, baseSeed = 1) {
  const stats = new Map(
    world.teams.map((t) => [t.id, { teamId: t.id, tier: t.tier, wins: 0, podiums: 0, finishSum: 0, finishes: 0, points: 0 }]),
  );
  const tierOf = new Map(world.teams.map((t) => [t.id, t.tier]));
  const totals = {
    strong: { wins: 0, podiums: 0 },
    midfield: { wins: 0, podiums: 0 },
    backmarker: { wins: 0, podiums: 0 },
  };
  let stopsSum = 0;
  let overtakes = 0;
  let poleWins = 0;
  let dsq = 0;
  let winGapSum = 0;

  for (let i = 0; i < count; i++) {
    const circuit = world.circuits[i % world.circuits.length];
    const { race, result } = simulateRace(world, circuit.id, `${baseSeed}-${i}`);
    for (const row of result.rows) {
      const s = stats.get(row.teamId);
      const tier = tierOf.get(row.teamId);
      if (row.status === 'finished') {
        if (row.position === 1) { s.wins += 1; totals[tier].wins += 1; }
        if (row.position <= 3) { s.podiums += 1; totals[tier].podiums += 1; }
        s.points += world.season.points[row.position - 1] ?? 0;
      } else {
        dsq += 1;
      }
      s.finishSum += row.position;
      s.finishes += 1;
      stopsSum += row.pitStops.length;
    }
    overtakes += race.events.filter((e) => e.type === 'overtake').length;
    if (result.rows[0].gridPosition === 1) poleWins += 1;
    winGapSum += result.rows[1].gap;
  }

  return {
    count,
    teams: [...stats.values()].map((s) => ({
      teamId: s.teamId,
      tier: s.tier,
      wins: s.wins,
      podiums: s.podiums,
      points: s.points,
      avgFinish: s.finishSum / s.finishes,
    })),
    totals,
    extras: {
      avgStops: stopsSum / (count * world.teams.length * 2),
      avgOvertakes: overtakes / count,
      poleWinRate: poleWins / count,
      avgWinMargin: winGapSum / count,
      dsq,
    },
  };
}
