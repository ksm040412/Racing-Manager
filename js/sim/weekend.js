// 레이스 주말 한 번을 처음부터 끝까지 자동으로 (테스트 모드용).
// 플레이어 팀도 추천 예선 지시와 추천 전략을 쓰고, 날씨·세이프티카에는 AI처럼 대응한다. 화면(DOM)을 건드리지 않는다.

import { createQualifying, runQualifyingToEnd, qualifyingGrid } from './qualifying.js';
import { createRace, runToEnd, getRaceResult } from './race.js';
import { recommendStrategy } from './strategy.js';
import { weekendSeed, seasonSeed } from './season.js';
import { pitCrewOf } from './economy.js';

/**
 * 세이브의 다음 라운드를 자동으로 끝까지 계산한다. (세이브는 바꾸지 않는다)
 * 돌려주는 값: getRaceResult 결과 (라운드가 남지 않았으면 null)
 */
export function autoWeekend(world, save) {
  const circuit = world.circuits[save.round];
  if (!circuit) return null;
  const seed = weekendSeed(seasonSeed(save), save.round + 1);
  const playerIds = save.teams[save.playerTeamId].driverIds;
  const q = createQualifying(world, { circuitId: circuit.id, seed, playerDriverIds: playerIds, cars: save.cars });
  runQualifyingToEnd(world, q);
  const strategies = {};
  for (const id of playerIds) {
    strategies[id] = recommendStrategy(world, circuit, world.drivers.find((d) => d.id === id));
  }
  const race = createRace(world, { circuitId: circuit.id, seed, grid: qualifyingGrid(q), strategies, playerDriverIds: playerIds, playerAuto: true, cars: save.cars, pitCrew: pitCrewOf(world, save) });
  runToEnd(world, race);
  return getRaceResult(race);
}
