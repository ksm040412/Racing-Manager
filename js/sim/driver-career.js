// 드라이버 모드(선수 키우기) 계산 (5단계). 화면(DOM)을 건드리지 않는다. 난수는 시드 기반(random.js)만 쓴다.
// 감독 모드 커리어(시즌 넘기기, 계약 시장)는 career.js에 이미 있어서, 드라이버 모드 계산은 이 파일에 따로 둔다.
//
// 지금(5단계-1)은 틀만 있다: 함수 이름과 받는 값·돌려주는 값만 정해 두고, 실제 계산은 다음 단계에서 채운다.
// 세이브의 playerDriver 모양 (docs/PRD.md "선수 키우기 모드"):
//   { name, nationality, age, stats: { pace, consistency, overtaking, defending, tyreManagement },
//     potential: { 같은 5개 }, xp, trainingPoints, trust, reputation, contract: { teamId, untilYear } | null, records: [] }

/** 능력치 5개 (속도, 일관성, 추월, 방어, 타이어 관리). 모두 0~100 */
export const DRIVER_STATS = ['pace', 'consistency', 'overtaking', 'defending', 'tyreManagement'];

/** 이 나이부터 은퇴한다 (PRD: 38세 이후 은퇴) */
export const RETIRE_AGE = 38;

/**
 * 새 드라이버를 만든다 (18세). input: { name, nationality, stats(분배한 능력치) }, seed: 숨은 잠재력용 시드
 * 돌려주는 값: playerDriver (위 모양). 아직 틀: 받은 능력치를 그대로 쓰고 잠재력은 100
 */
export function createDriver(world, input, seed) {
  const stats = {};
  const potential = {};
  for (const k of DRIVER_STATS) {
    stats[k] = clamp(input?.stats?.[k] ?? 50);
    potential[k] = 100;
  }
  return {
    name: String(input?.name ?? ''),
    nationality: String(input?.nationality ?? ''),
    age: 18,
    stats,
    potential,
    xp: 0,
    trainingPoints: 0,
    trust: 50,
    reputation: 0,
    contract: null,
    records: [],
  };
}

/**
 * 팀 제안 목록 (평판이 높을수록 좋은 팀). 돌려주는 값: [{ teamId, years, salary, goal }]. 아직 틀: 빈 목록
 */
export function generateOffers(world, save, seed) {
  return [];
}

/**
 * 레이스 결과를 드라이버에 반영한다 (포인트, 경험치, 팀 신뢰도, 평판). result: race.js getRaceResult 결과
 * 돌려주는 값: 정산 { xp, trust, reputation } (바뀐 양). 아직 틀: 바뀌는 것 없음
 */
export function applyRaceResult(world, save, result) {
  return { xp: 0, trust: 0, reputation: 0 };
}

/**
 * 훈련 포인트 1점을 능력치 하나에 쓴다 (올릴수록 비용 증가, 잠재력 한도까지).
 * 돌려주는 값: 썼으면 true. 아직 틀: 늘 false
 */
export function spendTrainingPoint(world, driver, stat) {
  return false;
}

/**
 * 시즌 끝 평가 (시즌 목표, 나이 변화, 계약 만료 시 제안). 돌려주는 값: { goalMet, offers }. 아직 틀: 목표 미평가, 제안 없음
 */
export function endSeasonReview(world, save) {
  return { goalMet: null, offers: [] };
}

/** 은퇴할 때인지 (38세부터). 다음 단계에서 성적·평판도 함께 본다 */
export function shouldRetire(driver) {
  return !!driver && driver.age >= RETIRE_AGE;
}

function clamp(n) {
  return Math.max(0, Math.min(100, Math.round(Number(n) || 0)));
}
