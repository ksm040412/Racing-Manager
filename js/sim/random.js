// 시드 기반 난수. 같은 시드면 언제나 같은 순서의 숫자가 나온다.
// 상태(state)가 숫자 하나라서 세이브에 그대로 저장했다가 이어서 쓸 수 있다.
// 화면(DOM)을 건드리지 않는다. Math.random은 쓰지 않는다.

/** 문자열이나 숫자를 32비트 시드로 바꾼다. */
export function hashSeed(value) {
  const text = String(value);
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * 난수 생성기를 만든다 (mulberry32).
 * @param {number|string} seed
 * @param {number} [state] 저장해 둔 상태에서 이어서 시작할 때
 */
export function createRng(seed, state) {
  let s = state ?? hashSeed(seed);

  const rng = {
    /** 0 이상 1 미만 */
    next() {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    /** min 이상 max 미만 실수 */
    range(min, max) {
      return min + (max - min) * rng.next();
    },
    /** min 이상 max 이하 정수 */
    int(min, max) {
      return min + Math.floor(rng.next() * (max - min + 1));
    },
    /** 확률 p로 true */
    chance(p) {
      return rng.next() < p;
    },
    /** 평균 0, 표준편차 sd인 정규분포 (박스-뮬러) */
    normal(sd = 1) {
      const u = 1 - rng.next();
      const v = rng.next();
      return sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    },
    /** 배열에서 하나 고르기 */
    pick(list) {
      return list[Math.floor(rng.next() * list.length)];
    },
    /** 가중치에 따라 하나 고르기. weights는 list와 같은 길이 */
    weightedPick(list, weights) {
      const total = weights.reduce((a, b) => a + b, 0);
      let r = rng.next() * total;
      for (let i = 0; i < list.length; i++) {
        r -= weights[i];
        if (r < 0) return list[i];
      }
      return list[list.length - 1];
    },
    /** 세이브용 현재 상태 */
    get state() {
      return s;
    },
  };
  return rng;
}
