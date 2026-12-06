// 이사회: 시즌 목표, 만족도, 시즌 끝 평가(경고·경질), 경질된 뒤 다른 팀 제안.
// 화면(DOM)을 건드리지 않는다. 난수는 시드 기반(random.js)만 쓴다. 규칙 숫자는 world.json의 board에 있다.
//
// 세이브에 쓰는 것 (세이브 버전 4)
//   save.board = { goal: { type, target, text }, warnings: 연속으로 크게 못 채운 시즌 수 }
//   첫 시즌 목표는 world.json 팀의 boardGoal, 2시즌부터는 시즌 시작 때 팀 수준(예상 순위)으로 정한다.

import { createRng } from './random.js';
import { carScore } from './pace.js';
import { seasonStandings, expandResult, pointsFor, seasonSeed } from './season.js';

/** 이번 시즌 이사회 목표 { type, target, text } */
export function currentGoal(world, save) {
  if (save.board && save.board.goal) return save.board.goal;
  return world.teams.find((t) => t.id === save.playerTeamId).boardGoal;
}

/** 목표 글 */
export function goalText(goal) {
  if (goal.type === 'pointsFinishes') return `포인트 ${goal.target}회 이상`;
  return goal.target === 1 ? '컨스트럭터 챔피언' : `컨스트럭터 ${goal.target}위 이내`;
}

/**
 * 팀 수준 순위 (시즌 시작 때 예상): 서킷 평균 차량 점수 + 드라이버 능력. Map(팀 id → 순위)
 * world: 세이브에 맞춘 세계(드라이버 구성), cars: save.cars
 */
export function expectedRanks(world, cars) {
  const rows = world.teams.map((t) => {
    const car = cars[t.carId] || world.cars.find((c) => c.id === t.carId);
    const carAvg = world.circuits.reduce((sum, c) => sum + carScore(car, c), 0) / world.circuits.length;
    const ds = t.driverIds.map((id) => world.drivers.find((d) => d.id === id)).filter(Boolean);
    const speed = ds.length ? ds.reduce((sum, d) => sum + d.speed, 0) / ds.length : 80;
    // 차 1점과 드라이버 속도 1점은 랩타임에서 대략 비슷한 무게
    const ratio = world.balance.driverSecondsPerPoint / world.balance.carSecondsPerPoint;
    return { id: t.id, score: carAvg + speed * ratio };
  });
  rows.sort((a, b) => b.score - a.score);
  return new Map(rows.map((r, i) => [r.id, i + 1]));
}

/** 팀 수준에 맞는 새 시즌 목표 (예상 순위 기준, 중위권부터는 한 계단 여유) */
export function seasonGoal(world, cars, teamId) {
  const b = world.board;
  const rank = expectedRanks(world, cars).get(teamId);
  if (rank >= b.pointsGoalFromRank) {
    const goal = { type: 'pointsFinishes', target: rank === b.pointsGoalFromRank ? 3 : 1 };
    return { ...goal, text: goalText(goal) };
  }
  const target = rank <= 2 ? rank : Math.min(9, rank + 1);
  const goal = { type: 'constructorPosition', target };
  return { ...goal, text: goalText(goal) };
}

/** 지금까지 포인트를 딴 횟수 (드라이버 한 명당 1번) */
function pointsFinishes(world, save, teamId) {
  let value = 0;
  for (const compact of save.results) {
    const result = expandResult(world, compact);
    value += result.rows.filter((r) => r.teamId === teamId && pointsFor(world, r.position, r.status) > 0).length;
  }
  return value;
}

/**
 * 시즌 끝 평가 (시즌 종료 화면, 시즌 넘기기에서 씀).
 * 돌려주는 값: { goal, value, status: 'ok' 달성 | 'miss' 조금 못 채움 | 'bad' 크게 못 채움, warnings: 평가 뒤 연속 경고 수, fired }
 */
export function boardVerdict(world, save, standings = seasonStandings(world, save)) {
  const b = world.board;
  const goal = currentGoal(world, save);
  const before = (save.board && save.board.warnings) || 0;
  let value;
  let status;
  if (goal.type === 'constructorPosition') {
    value = standings.constructors.find((c) => c.teamId === save.playerTeamId).position;
    status = value <= goal.target ? 'ok' : value - goal.target >= b.badMissPlaces ? 'bad' : 'miss';
  } else {
    value = pointsFinishes(world, save, save.playerTeamId);
    status = value >= goal.target ? 'ok' : (value === 0 || value <= goal.target - 2) ? 'bad' : 'miss';
  }
  const warnings = status === 'bad' ? before + 1 : 0;
  return { goal, value, status, warnings, fired: warnings >= b.fireAfter };
}

/**
 * 시즌 중 이사회 만족도 0~100과 한 줄 설명 (홈 표시용).
 * 시즌 초반에는 덜 흔들리고, 지난 시즌 경고가 있으면 낮게 시작한다.
 */
export function boardSatisfaction(world, save, standings = seasonStandings(world, save)) {
  const goal = currentGoal(world, save);
  const total = world.circuits.length;
  const progress = save.round / total;
  // 목표에 딱 맞으면 72점, 한 계단 위·아래마다 12점
  let score = 60;
  let now = null;
  if (save.round > 0) {
    if (goal.type === 'constructorPosition') {
      now = standings.constructors.find((c) => c.teamId === save.playerTeamId).position;
      score = 72 + (goal.target - now) * 12;
    } else {
      now = pointsFinishes(world, save, save.playerTeamId);
      const projected = (now / save.round) * total;
      score = (projected >= goal.target ? 72 : 48) + ((projected - goal.target) / Math.max(1, goal.target)) * 24;
    }
  }
  const weight = Math.min(1, 0.35 + progress);
  const warnings = (save.board && save.board.warnings) || 0;
  const value = Math.max(0, Math.min(100, Math.round(60 + (score - 60) * weight - warnings * 15)));
  const label = value >= 80 ? '매우 만족' : value >= 60 ? '만족' : value >= 40 ? '불안' : value >= 20 ? '불만' : '매우 불만';
  return { value, label, goal, now, warnings };
}

/** 경질된 뒤 제안하는 다른 팀 (지난 시즌 순위 하위 절반에서, 지금 팀 빼고) */
export function fireOffers(world, save, standings = seasonStandings(world, save)) {
  const order = standings.constructors.map((c) => c.teamId).filter((id) => id !== save.playerTeamId);
  const pool = order.slice(Math.floor(order.length / 2));
  const rng = createRng(`offers:${seasonSeed(save)}`);
  const list = [...pool];
  const picks = [];
  while (list.length && picks.length < world.board.offers) picks.push(list.splice(rng.int(0, list.length - 1), 1)[0]);
  return picks.sort((a, b) => order.indexOf(a) - order.indexOf(b));
}
