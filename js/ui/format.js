// 화면에 숫자·이름을 보여주는 형식. 계산은 하지 않는다.

export const TIER_LABEL = { strong: '강팀', midfield: '중위권', backmarker: '하위권' };

export const CAR_STATS = [
  ['powerUnit', '파워유닛'],
  ['aero', '공력'],
  ['chassis', '섀시'],
  ['reliability', '신뢰성'],
];

/** 예산(백만 단위)을 "1억 5천만" 대신 짧게: 150 → "150M" */
export function formatMoney(millions) {
  const n = Math.round(millions * 10) / 10;
  return `${n}M`;
}

export function teamById(world, id) {
  return world.teams.find((t) => t.id === id);
}

export function driverById(world, id) {
  return world.drivers.find((d) => d.id === id);
}

/** 세이브의 현재 상태로 팀의 드라이버·차량 수치를 읽는다 (없으면 기본 데이터) */
export function teamView(world, save, teamId) {
  const base = teamById(world, teamId);
  const live = save && save.teams ? save.teams[teamId] : null;
  const carId = live ? live.carId : base.carId;
  const car = (save && save.cars && save.cars[carId]) || world.cars.find((c) => c.id === carId);
  return {
    ...base,
    budget: live ? live.budget : base.budget,
    drivers: (live ? live.driverIds : base.driverIds).map((id) => driverById(world, id)),
    car,
  };
}
