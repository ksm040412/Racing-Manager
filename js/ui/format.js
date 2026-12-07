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

/** 드라이버 지갑·수집품 값 (5단계-10): 10M 아래는 소수 둘째 자리까지 ("0.05M") */
export function formatWallet(millions) {
  if (millions >= 10) return formatMoney(millions);
  return `${Math.round(millions * 100) / 100}M`;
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

/** 서킷 성격 설명 (시가지는 서킷마다 추월 난이도가 달라서 circuitNote가 따로 고른다) */
export const CIRCUIT_TYPE_NOTE = {
  고속: '직선이 길어 엔진 힘이 중요해요',
  시가지: '도로가 좁아 추월이 어렵고 예선이 중요해요',
  테크니컬: '코너가 많아 공력(다운포스)이 중요해요',
  밸런스: '엔진과 공력이 고르게 중요해요',
};

/** 서킷 한 곳의 성격 설명: 시가지는 추월 난이도(overtakingLabel과 같은 구간)와 직선(엔진 비중)에 맞춘다 */
export function circuitNote(circuit) {
  if (circuit.type !== '시가지') return CIRCUIT_TYPE_NOTE[circuit.type] || '';
  const d = circuit.overtakingDifficulty;
  const longStraight = circuit.powerWeight >= 0.55;
  if (d > 75) return '도로가 좁아 추월이 아주 어렵고 예선이 가장 중요해요';
  if (d > 55) return '시내 도로라 추월이 어려운 편이고 예선이 중요해요';
  if (d > 35) return longStraight ? '시내 도로지만 긴 직선이 있어 추월할 곳이 꽤 있어요' : '시내 도로지만 추월할 곳이 꽤 있어요. 그래도 예선이 중요해요';
  return longStraight ? '시내 도로지만 아주 긴 직선이 있어 추월이 쉬운 편이에요' : '시내 도로지만 넓어서 추월이 쉬운 편이에요';
}

/** 추월이 어려운 서킷에서 팀이 세우는 전략 한 줄 (없으면 빈 글자) */
export function trackPositionNote(world, circuit) {
  const tp = world.balance.trackPosition;
  if (!tp || circuit.overtakingDifficulty <= Math.max(55, tp.fromDifficulty)) return ''; // '어려움' 이상만 알려 준다
  const hard = circuit.overtakingDifficulty >= tp.undercutFrom;
  return `추월이 ${overtakingLabel(circuit.overtakingDifficulty).replace(/움$/, "운")} 서킷이라 팀이 피트를 되도록 적게 하는 전략을 짜요 (피트로 잃은 자리를 되찾기 어려워서).${hard ? ' 앞차에 막히면 먼저 들어가서 앞지르는 "언더컷"도 노려요.' : ''}`;
}

/** 레이스 결과 한 줄의 순위 글자: "3위" / "리타이어" / "실격" */
export function placeLabel(row) {
  if (row.status === 'dsq') return '실격';
  if (row.status === 'dnf') return '리타이어';
  return `${row.position}위`;
}

/** 리타이어 이유 */
export const RETIRE_REASON = { mechanical: '고장', crash: '사고', collision: '충돌' };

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

/** 스폰서 미션 난이도 이름 */
export const MISSION_TIER_NAME = { easy: '쉬움', medium: '보통', hard: '어려움' };

/** 특별 보너스 이름 */
export const BONUS_NAME = { pole: '폴포지션', fastestLap: '최고 랩', mover: '가장 많이 올라온 드라이버', driverOfDay: '오늘의 드라이버 (팬 투표)' };

/** 스폰서 미션 설명 한 줄 (sim/sponsor.js weekendMissions 결과) */
export function missionText(world, m) {
  switch (m.kind) {
    case 'oneTop': return m.n === 1 ? '한 명이 우승하기' : `한 명 이상 ${m.n}위 안에 완주하기`;
    case 'bothTop': return `두 명 모두 ${m.n}위 안에 완주하기`;
    case 'qualiTop': return m.n === 1 ? '예선에서 폴포지션 잡기' : `예선에서 한 명 이상 ${m.n}위 안에 들기`;
    case 'gain': return `한 명이 출발 순위보다 ${m.n}계단 이상 올라와서 완주하기`;
    case 'bothFinish': return '두 명 모두 완주하기 (리타이어·실격 없이)';
    case 'beatRival': {
      const rival = teamById(world, m.rival);
      const name = rival ? rival.name : '라이벌 팀';
      return m.tier === 'hard' ? `두 명 모두 ${name} 두 차보다 앞에서 완주하기` : `한 명 이상 ${name} 두 차보다 앞에서 완주하기`;
    }
    default: return '';
  }
}

/** 드라이버 능력치 이름 (화면용) */
export const DRIVER_STAT_LABELS = [
  ['speed', '속도'],
  ['consistency', '일관성'],
  ['overtaking', '추월'],
  ['defending', '방어'],
  ['tyreManagement', '타이어 관리'],
];

/** 잠재력 별 (1~5) → "★★★☆☆" */
export function starText(n) {
  return '★'.repeat(n) + '☆'.repeat(5 - n);
}

/** 한국어 조사: 마지막 글자에 받침이 있으면 withB(예: '이'), 없으면 without(예: '가')를 붙인다 */
export function josa(word, withB, without) {
  const ch = String(word).charCodeAt(String(word).length - 1);
  if (!(ch >= 0xac00 && ch <= 0xd7a3)) return `${word}${without}`;
  return `${word}${(ch - 0xac00) % 28 ? withB : without}`;
}
