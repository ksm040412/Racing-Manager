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

/** 초를 "1:23.456" 형태로 (1시간이 넘으면 "1:21:35.231") */
export function formatTime(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec - h * 3600) / 60);
  const s = (sec - h * 3600 - m * 60).toFixed(3).padStart(6, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** 추월 난이도(0~100)를 말로 */
export function overtakingLabel(difficulty) {
  if (difficulty <= 35) return '쉬움';
  if (difficulty <= 55) return '보통';
  if (difficulty <= 75) return '어려움';
  return '매우 어려움';
}

/** 서킷 성격 설명 */
export const CIRCUIT_TYPE_NOTE = {
  고속: '직선이 길어 엔진 힘이 중요해요',
  시가지: '도로가 좁아 추월이 어렵고 예선이 중요해요',
  테크니컬: '코너가 많아 공력(다운포스)이 중요해요',
  밸런스: '엔진과 공력이 고르게 중요해요',
};

/** 레이스 결과 한 줄의 순위 글자: "3위" / "리타이어" / "실격" */
export function placeLabel(row) {
  if (row.status === 'dsq') return '실격';
  if (row.status === 'dnf') return '리타이어';
  return `${row.position}위`;
}

/** 리타이어 이유 */
export const RETIRE_REASON = { mechanical: '고장', crash: '사고' };

/** 예보 하늘 */
export const SKY = {
  sunny: { icon: '☀', label: '맑음' },
  cloudy: { icon: '☁', label: '흐림' },
  rain: { icon: '🌧', label: '비 예상' },
};

/** 예보를 한 줄로: "☁ 흐림 · 비 가능성 25%" */
export function forecastText(forecast) {
  const sky = SKY[forecast.sky] || SKY.sunny;
  return `${sky.icon} ${sky.label} · 비 가능성 ${Math.round(forecast.chance * 100)}%`;
}

/** 레이스 중 지금 날씨 표시: { icon, label } (now: weatherNow 결과, sky: 예보 하늘) */
export function weatherNowLabel(now, sky) {
  if (now.rain >= 2) return { icon: '🌧', label: '강한 비' };
  if (now.rain === 1) return { icon: '🌦', label: '약한 비' };
  if (now.wetness > 0) return { icon: '☁', label: '젖은 노면' };
  if (sky === 'sunny') return { icon: '☀', label: '맑음' };
  return { icon: '☁', label: '흐림' };
}

/** 노면에 맞는 타이어 종류 이름 */
export const TYRE_KIND_NAME = { dry: '마른 타이어', intermediate: '인터미디어트', wet: '웨트' };
