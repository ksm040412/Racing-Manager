// 드라이버 모드 레이스 화면의 "온보드 보기" (5단계-12): 내 차 바로 뒤에서 보는 화면.
// 도로는 world.json 서킷 map(직접 그린 단순한 윤곽 점)의 꺾이는 각도로 만든 커브와 언덕이다.
// 순위·간격·피트·세이프티카·리타이어는 sim(js/sim/race.js)이 계산한 결과를 그대로 보여 주기만 한다.
// 이 파일 안의 규칙(앞차를 뚫고 지나가지 않기, 나란히 달릴 때 옆 간격, 추월 줄 지키기, 부드러운 줄 바꾸기)은
// 그림을 자연스럽게 보이게 하는 것일 뿐 레이스 결과를 바꾸지 않는다. 화면 속 속도(km/h)도 보여 주기용이다.
// 차 그림은 팀 색(color)과 두 번째 색(color2)으로만 칠한다. 로고·스폰서 없음 (CLAUDE.md 저작권 규칙).
import { onboardArt } from './onboard-art.js';
import { el, box } from './dom.js';
import { teamById } from './format.js';
import { getLiveStandings, neutralState } from '../sim/race.js';
import { weatherNow } from '../sim/weather.js';
const FLAG_CHIP = { red: 'RED', sc: 'SC', vsc: 'VSC', yellow: 'YELLOW' };
const FLAG_NAME = { red: '적색기 · 레이스 중단', sc: '세이프티카', vsc: '가상 세이프티카', yellow: '황색기 · 추월 금지' };
const FLAG_TOAST = { red: '적색기! 피트 레인으로', sc: '세이프티카 출동', vsc: 'VSC · 모두 속도를 줄여요', yellow: '황색기 · 사고 지점 조심' };
const FLAG_SLOW = { red: 0.4, sc: 0.55, vsc: 0.68, yellow: 0.93 };
import { sceneFor, placeScenery, drawBackdrop, drawSceneSprite, tone } from './onboard-scene.js';

const SEG = 200; // 도로 한 구간 길이
const ROAD = 2000; // 도로 반폭
const DRAW = 230; // 앞으로 그리는 구간 수
const CAMH = 1000; // 카메라 높이
const CAM_DEPTH = 1 / Math.tan((50 * Math.PI) / 180);
const CAR_W = 760; // 차 폭 (도로 반폭 기준)
const PER_UNIT = 2.8; // 지도 1칸 = 구간 수
const CAM_BACK = (CAM_DEPTH * CAR_W) / 0.72; // 카메라와 내 차 사이 거리
const MAX = SEG * 42; // 화면 속 최고 속도 (1초에 가는 거리)
const GAP_TO_Z = MAX * 0.9; // 간격 1초 = 화면 거리
const CAR_LEN = SEG * 2.4; // 앞뒤 최소 간격 (차 길이 + 여유)
const CAR_SIDE = 0.48; // 나란히 달릴 때 최소 옆 간격 (도로 반폭 기준)
const LANE_MAX = 0.78; // 도로 안쪽 한계
const JUMP = 30; // 한 랩에 간격이 이보다(초) 크게 바뀌면 달려가지 않고 바로 옮긴다 (피트인한 차는 따로 피트 레인으로 빠졌다 나온다)
const PIT_SIDE = 1.32; // 다른 차가 피트로 빠지고 나오는 길 (도로 오른쪽 밖)
const PIT_OUT = 0.46; // 피트로 빠지는 차가 사라지는 때 (이번 랩 움직임의 비율). 그 뒤 새 자리 피트 출구에서 나온다
const MIN_FWD = 0.35; // 앞차가 줄어드는 간격을 따라 뒤로 가 보이지 않게: 화면 속 최저 속도 (내 속도 대비)
const SNAP_BACK = 8; // 목표보다 이만큼(초) 넘게 앞서 있으면 그냥 옮긴다 (랩 다운 차 자리 옮기기 등)
const MAX_LAG = 0.8; // 앞차에 막혀 계산 결과보다 뒤처져 보여도 되는 한계 (초). 넘으면 결과대로 지나간다
const GRID_GAP = 0.11; // 출발 대기 때 그리드 앞뒤 간격 (초, 한 칸 약 8m)
const GRID_CAM_H = CAMH * 4.5; // 출발 대기 때 카메라 높이 (그리드 전체가 보이게)
const CAM_MOVE = 1.6; // 출발하면 카메라가 내 차 뒤로 내려오는 시간 (초)
const KMH = 318; // 화면 속 최고 속도 표시
const PASS_SPEED = 1.15; // 미리 정한 추월 때 옆으로 움직이는 속도 한계 (보통 0.7)
// 피트 레인 자리 (도로 반폭 기준, 오른쪽): 피트 벽 | 빠른 줄 | 정비 줄(박스) | 차고
const PIT = { wall: 1.5, fast: 1.95, split: 2.3, box: 2.64, outer: 3.05, garage: 3.12 };
const PIT_KMH = 80; // 피트 레인 제한 속도 (보여 주기용)
const GARAGE_LEN = CAR_LEN * 1.9; // 차고 한 칸 길이
// 피트 장면 단계 (전체 0~1): 들어가기 → 피트 레인 → 박스로 → 정비 → 박스에서 나오기 → 피트 레인 → 코스 합류
const PP = { lane: 0.12, brake: 0.36, stop: 0.44, go: 0.7, back: 0.76, exit: 0.9 };
const smooth = (a, b, p) => { const k = Math.max(0, Math.min(1, (p - a) / (b - a))); return k * k * (3 - 2 * k); };

/** 피트 장면 속 내 차 속도(1초에 가는 거리)·간 거리·잃은 시간 비율(0~1). v0: 들어갈 때 속도, dur: 장면 시간(ms) */
function pitProfile(v0, dur) {
  const VL = (MAX * PIT_KMH) / KMH, VX = MAX * 0.55;
  const v = (p) => (p < PP.lane ? v0 + (VL - v0) * smooth(0, PP.lane, p)
    : p < PP.brake ? VL
    : p < PP.stop ? VL * (1 - smooth(PP.brake, PP.stop, p))
    : p < PP.go ? 0
    : p < PP.back ? VL * smooth(PP.go, PP.back, p)
    : p < PP.exit ? VL
    : VL + (VX - VL) * smooth(PP.exit, 1, p));
  const n = 240, dt = dur / 1000 / n;
  const D = [0], L = [0];
  for (let i = 1; i <= n; i++) {
    const vv = v((i - 0.5) / n);
    D.push(D[i - 1] + vv * dt);
    L.push(L[i - 1] + Math.max(0, v0 - vv) * dt);
  }
  const lt = L[n] || 1;
  const at = (arr, p) => { const x = Math.max(0, Math.min(1, p)) * n, i = Math.min(n - 1, Math.floor(x)); return arr[i] + (arr[i + 1] - arr[i]) * (x - i); };
  return { v, D: (p) => at(D, p), G: (p) => at(L, p) / lt };
}
/** 피트 장면 속 내 차 옆 자리: 피트 레인 빠른 줄 → 박스 → 빠른 줄 → 코스 */
function pitOffset(p, o0) {
  if (p < PP.lane) return o0 + (PIT.fast - o0) * smooth(0.01, PP.lane, p);
  if (p < PP.go) return PIT.fast + (PIT.box - PIT.fast) * smooth(PP.brake - 0.03, PP.stop, p);
  if (p < PP.exit) return PIT.box + (PIT.fast - PIT.box) * smooth(PP.go, PP.back + 0.03, p);
  return PIT.fast + (0.45 - PIT.fast) * smooth(PP.exit, 1, p);
}

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const clampLane = (x) => clamp(x, -LANE_MAX, LANE_MAX);
const ease = (k) => k * k * (3 - 2 * k);
function hex(c) { return [parseInt(c.substr(1, 2), 16), parseInt(c.substr(3, 2), 16), parseInt(c.substr(5, 2), 16)]; }

const ELEV_K = 70; // 높이 1m = 화면 속 거리 단위
/** 서킷 특징을 구간에 적는다 (그림용. 계산 결과와 상관없다) */
function placeFeatures(circuit, segs, segOf) {
  const N = segs.length;
  const range = (f, fn) => {
    const a = segOf(f.from);
    let b = segOf(f.to);
    if (b <= a) b += N;
    for (let i = a; i <= b; i++) fn(segs[i % N], (i - a) / Math.max(1, b - a), i % N);
  };
  for (const f of circuit.features || []) {
    if (f.type === 'tunnel') {
      range(f, (s) => { s.tunnel = true; s.fence = 0; s.sprites = s.sprites.filter((sp) => sp.type === 'board'); });
      segs[segOf(f.from)].tunnelIn = true;
    } else if (f.type === 'bank') {
      let sum = 0;
      range(f, (s) => { sum += s.curve; });
      const sg = sum >= 0 ? 1 : -1, t = Math.tan((f.deg * Math.PI) / 180);
      range(f, (s, u) => { s.bank = sg * t * smooth(0, 0.2, u) * (1 - smooth(0.8, 1, u)); });
    } else if (f.type === 'water') {
      range(f, (s, u, i) => {
        s.water = (s.water || 0) | (f.side > 0 ? 2 : 1);
        s.sprites = s.sprites.filter((sp) => !(sp.offset * f.side > 1.6) || sp.type === 'board');
        if (s.fence === f.side) s.fence = 0;
        if (i % 11 === 4) s.sprites.push({ type: 'yacht', offset: f.side * (3.1 + (i % 3) * 0.9), v: i % 3 });
      });
    } else if (f.type === 'castle') {
      range(f, (s, u, i) => {
        s.castle = true;
        s.sprites = s.sprites.filter((sp) => Math.abs(sp.offset) < 1.1);
        if (i % 2 === 0) s.sprites.push({ type: 'castle', offset: -1.55, v: 0 }, { type: 'castle', offset: 1.55, v: 1 });
      });
    } else if (f.type === 'neon') {
      range(f, (s, u, i) => {
        s.sprites = s.sprites.filter((sp) => sp.type !== 'building');
        if (i % 4 === 0) s.sprites.push({ type: 'neon', offset: -(2.6 + (i % 3) * 0.3), h: 3200 + ((i * 37) % 6) * 900, v: i % 4 });
        if (i % 4 === 2) s.sprites.push({ type: 'neon', offset: 2.6 + (i % 5) * 0.2, h: 3000 + ((i * 53) % 7) * 800, v: (i + 2) % 4 });
      });
    } else if (f.type === 'bridge') {
      segs[segOf(f.at)].sprites.push({ type: 'bridge', style: f.style || 'road', offset: 0 });
    } else if (f.type === 'landmark') {
      const at = segOf(f.at);
      const far = { stadium: 3.9, dunes: 4.2, oldbank: 3.4 }[f.kind] || 5.5; // 그림 반 폭 + 1.5 (도로·연석·벽을 덮지 않게)
      // 앞쪽 길가 건물·관중석에 가리지 않게 그쪽 큰 물건을 치운다
      for (let j = at - 70; j <= at; j++) {
        const sj = segs[((j % N) + N) % N];
        sj.sprites = sj.sprites.filter((sp) => !(sp.offset * f.side > 1.6 && ['building', 'stand', 'billboard', 'tree', 'neon'].includes(sp.type)));
      }
      segs[at].sprites.push({ type: 'landmark', kind: f.kind, offset: f.side * far });
    }
  }
}

/** 가장 긴 직선 count개 → DRS 구간 [시작 구간, 끝 구간] (끝이 N을 넘을 수 있다) */
function pickDrsZones(segs, N, count, atSegs) {
  if (!count) return [];
  const straight = (i) => Math.abs(segs[((i % N) + N) % N].curve) < 1.2; // 살짝 휘는 곳(풀 스로틀)도 직선으로 본다
  let o = 0;
  while (o < N && straight(o)) o++;
  if (o >= N) return [[Math.round(N * 0.1), Math.round(N * 0.6)]];
  const runs = [];
  let i = o;
  while (i < o + N) {
    if (!straight(i)) { i++; continue; }
    const a = i;
    while (i < o + N && straight(i)) i++;
    runs.push([a, i - 1]);
  }
  // 출발선(0번 구간)으로 들어오는 메인 직선은 늘 DRS 구간 (실제 서킷도 거의 모두 그렇다), 나머지는 긴 직선부터.
  // 메인 직선이 휘어 있어 직선으로 안 잡히면 (모나코) 출발선 바로 앞 짧은 구간
  const zone = ([a, b]) => [a + Math.min(10, Math.round((b - a) * 0.12)), b - Math.min(18, Math.round((b - a) * 0.2))];
  // world.json drsAt (맵 점 번호)으로 직접 정한 서킷: 그 점이 있는 직선, 직선이 아니면 그 점 바로 앞 짧은 구간
  if (atSegs) {
    return atSegs.map((q) => {
      const r = runs.find(([a, b]) => b - a >= 20 && ((q >= a && q <= b) || (q + N >= a && q + N <= b)));
      return r ? zone(r) : [q - 26 + N, q - 2 + N];
    }).sort((x, y) => (x[0] % N) - (y[0] % N));
  }
  const near0 = (i) => { const q = ((i % N) + N) % N; return Math.min(q, N - q) <= 25; };
  const isMain = (r) => (r[0] <= N && r[1] >= N) || r[0] === 0 || near0(r[0]) || near0(r[1]);
  const long = runs.filter(([a, b]) => b - a >= 20);
  const mainRun = long.filter(isMain).sort((x, y) => (y[1] - y[0]) - (x[1] - x[0]))[0];
  const rest = long.filter((r) => r !== mainRun).sort((x, y) => (y[1] - y[0]) - (x[1] - x[0]));
  const out = [mainRun ? zone(mainRun) : [N - 32, N - 4]];
  return out.concat(rest.slice(0, count - 1).map(zone))
    .sort((x, y) => (x[0] % N) - (y[0] % N));
}

/** 서킷 map 점 → 도로 구간 목록 (커브 세기·언덕·연석·표지판). 서킷마다 한 번 만들어 둔다 */
const trackCache = new Map();
export function buildTrack(circuit) {
  if (trackCache.has(circuit.id)) return trackCache.get(circuit.id);
  const MAP = circuit.map;
  const segs = [];
  const n = MAP.length;
  const edges = [];
  for (let i = 0; i < n; i++) {
    const a = MAP[i], b = MAP[(i + 1) % n];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    edges.push({ a, b, len: Math.sqrt(dx * dx + dy * dy), head: Math.atan2(dy, dx) });
  }
  const starts = [];
  for (let i = 0; i < n; i++) {
    const e = edges[i];
    const cnt = Math.max(6, Math.round(e.len * PER_UNIT));
    starts.push(segs.length);
    for (let k = 0; k < cnt; k++) segs.push({ index: segs.length, curve: 0, sprites: [], cars: [], p1: {}, p2: {} });
  }
  const N = segs.length;
  // 맵 점 번호(소수 가능) → 구간 번호
  const segOf = (at) => {
    const k = Math.floor(at) % n;
    const cnt = (k + 1 < n ? starts[k + 1] : N) - starts[k];
    return (starts[k] + Math.round((at - Math.floor(at)) * cnt)) % N;
  };
  // 언덕: 서킷에 높이(elev: [맵 점, m])가 있으면 그대로(부드럽게 이어서), 없으면 작은 기본 언덕. 한 바퀴 돌면 처음 높이로 돌아온다
  let hill;
  if (circuit.elev && circuit.elev.length > 1) {
    const keys = circuit.elev.map(([at, m]) => [segOf(at), m * ELEV_K]).sort((a, b) => a[0] - b[0]);
    const Hs = new Float32Array(N);
    keys.forEach(([a, ha], q) => {
      const [b0, hb] = keys[(q + 1) % keys.length];
      const b = q + 1 < keys.length ? b0 : b0 + N;
      for (let i = a; i < b; i++) Hs[i % N] = ha + ((hb - ha) * (1 - Math.cos((Math.PI * (i - a)) / (b - a)))) / 2;
    });
    hill = (i) => {
      const f = Math.floor(i), u = i - f;
      const a = Hs[((f % N) + N) % N], b = Hs[(((f + 1) % N) + N) % N];
      return a + (b - a) * u;
    };
  } else {
    const k1 = Math.max(1, Math.round(N / (2 * Math.PI * 95)));
    const k2 = Math.max(2, Math.round(N / (2 * Math.PI * 31)));
    hill = (i) => Math.sin((2 * Math.PI * k1 * i) / N) * 600 + Math.sin((2 * Math.PI * k2 * i) / N + 1) * 160;
  }
  for (let i = 0; i < n; i++) {
    const prev = edges[(i - 1 + n) % n], cur = edges[i];
    let d = cur.head - prev.head;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    const deg = (d * 180) / Math.PI;
    if (Math.abs(deg) < 4) continue;
    const span = Math.max(10, Math.min(34, Math.round(Math.min(prev.len, cur.len) * PER_UNIT * 0.9)));
    const per = clamp((deg / span) * 2.4, -9, 9);
    // 커브 세기를 한꺼번에 주지 않고 들어갈 때 점점 세게, 나올 때 점점 약하게 (합은 같다)
    let wsum = 0;
    const ws = [];
    for (let k = 0; k < span; k++) { const wv = Math.sin((Math.PI * (k + 0.5)) / span) ** 2; ws.push(wv); wsum += wv; }
    for (let k = 0; k < span; k++) segs[(starts[i] - Math.floor(span / 2) + k + N) % N].curve += (per * span * ws[k]) / wsum;
    // 브레이크 구간 타이어 자국
    if (Math.abs(deg) > 25) {
      const dir = deg > 0 ? 1 : -1;
      for (let k = 0; k < 30; k++) segs[(starts[i] - Math.floor(span / 2) - 30 + k + N) % N].skid = -0.12 * dir + (dir * 0.45 * k) / 30;
    }
    // 큰 커브 앞 거리 표지판 (3 · 2 · 1)
    if (Math.abs(deg) > 40) {
      const side = deg > 0 ? -1 : 1;
      [3, 2, 1].forEach((m) => {
        const at = (starts[i] - Math.floor(span / 2) - m * 9 + N) % N;
        segs[at].sprites.push({ type: 'board', num: m, offset: side * 1.55 });
      });
    }
  }
  for (let i = 0; i < N; i++) {
    const s = segs[i];
    s.y1 = hill(i);
    s.y2 = hill(i + 1);
    s.kerb = Math.abs(s.curve) > 1.2;
  }
  // 길가 물건 (서킷 배경에 따라: 광고판·나무·건물·가로등·관중석)
  placeScenery(segs, sceneFor(circuit));
  // 서킷 특징 (world.json features): 터널·뱅크·물가·성벽·다리·랜드마크·코너 이름
  placeFeatures(circuit, segs, segOf);
  // DRS 구간 (서킷 drsZones개): 가장 긴 직선들. 직선 시작 조금 뒤에서 열리고 브레이킹 전에 끝난다
  const drsZones = pickDrsZones(segs, N, circuit.drsZones || 0, circuit.drsAt ? circuit.drsAt.map(segOf) : null);
  drsZones.forEach(([a, b], zi) => {
    for (let i = a; i <= b; i++) segs[i % N].drs = zi + 1;
    segs[a % N].sprites.push({ type: 'drs', offset: -1.5 }, { type: 'drs', offset: 1.5 });
    segs[a % N].drsLine = true;
  });
  // 구간 번호(소수 가능) → 맵 점 자리 [x, y] (미니맵에 쓴다)
  const pointAt = (s) => {
    const q = ((s % N) + N) % N;
    let k = n - 1;
    while (k > 0 && starts[k] > q) k--;
    const cnt = (k + 1 < n ? starts[k + 1] : N) - starts[k];
    const u = (q - starts[k]) / cnt, A = MAP[k], B = MAP[(k + 1) % n];
    return [A[0] + (B[0] - A[0]) * u, A[1] + (B[1] - A[1]) * u];
  };
  const t = { segs, N, hill, segOf, pointAt, drsZones };
  trackCache.set(circuit.id, t);
  return t;
}

// ---------- 차 그림: 팀 색마다 한 번 크게 그려 두고 크기만 바꿔 쓴다 (여러 레이스에서 같이 쓴다) ----------
const SPR_W = 640, SPR_H = 384;
const sprites = new Map();
function shade(c, k) {
  const a = hex(c);
  const ch = (v) => Math.max(0, Math.min(255, Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k)));
  return `rgb(${ch(a[0])},${ch(a[1])},${ch(a[2])})`;
}
function carSprite(color, color2, me, brake, drs) {
  var key = color + color2 + (me ? '!' : '') + (brake ? 'b' : '') + (drs ? 'd' : '');
  if (sprites.has(key)) return sprites.get(key);
  var cv = document.createElement('canvas');
  cv.width = SPR_W; cv.height = SPR_H;
  var g = cv.getContext('2d');
  var X = function (u) { return u * SPR_W; }, Y = function (v) { return v * SPR_H; };
  var acc = color2 || '#111111';
  var OUT = 'rgba(0,0,0,0.7)', OW = 0.0022 * SPR_W;
  var BODY = function (k) { return shade(color, k); };
  g.lineJoin = 'round'; g.lineCap = 'round';
  function shape(path, fill, outline) {
    g.beginPath(); path(); if (fill) { g.fillStyle = fill; g.fill(); }
    if (outline !== false) { g.lineWidth = OW; g.strokeStyle = OUT; g.stroke(); }
  }
  function rrect(x1, y1, x2, y2, r) {
    return function () {
      var x = X(x1), y = Y(y1), w = X(x2) - x, h = Y(y2) - y, rr = Math.min(r * SPR_W, w / 2, h / 2);
      g.moveTo(x + rr, y); g.lineTo(x + w - rr, y); g.quadraticCurveTo(x + w, y, x + w, y + rr);
      g.lineTo(x + w, y + h - rr); g.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
      g.lineTo(x + rr, y + h); g.quadraticCurveTo(x, y + h, x, y + h - rr);
      g.lineTo(x, y + rr); g.quadraticCurveTo(x, y, x + rr, y); g.closePath();
    };
  }
  function poly(pts) { return function () { g.moveTo(X(pts[0][0]), Y(pts[0][1])); for (var i = 1; i < pts.length; i++) g.lineTo(X(pts[i][0]), Y(pts[i][1])); g.closePath(); }; }
  function lin(x1, y1, x2, y2, stops) { var gr = g.createLinearGradient(X(x1), Y(y1), X(x2), Y(y2)); stops.forEach(function (s) { gr.addColorStop(s[0], s[1]); }); return gr; }
  function stroke(pts, w, col, curve) {
    g.beginPath(); g.moveTo(X(pts[0][0]), Y(pts[0][1]));
    if (curve) g.quadraticCurveTo(X(pts[1][0]), Y(pts[1][1]), X(pts[2][0]), Y(pts[2][1]));
    else for (var i = 1; i < pts.length; i++) g.lineTo(X(pts[i][0]), Y(pts[i][1]));
    g.lineWidth = w * SPR_W; g.strokeStyle = col; g.stroke();
  }
  var M = function (f, u) { return f ? 1 - u : u; };
  var SIDES = [false, true];
  // 탄소(카본) 색
  var C0 = '#060607', C1 = '#141518', C2 = '#24262b', C3 = '#3a3d44';

  // 무광 타이어 (원통 그림자 + 거친 표면 + 옆면 글자 자리)
  function tyre(x1, y1, x2, y2, r, outerLeft, sidewall) {
    var p = rrect(x1, y1, x2, y2, r);
    var stops = outerLeft
      ? [[0, '#050505'], [0.12, '#1d1e20'], [0.45, '#2c2d30'], [0.8, '#1a1b1d'], [1, '#070708']]
      : [[0, '#070708'], [0.2, '#1a1b1d'], [0.55, '#2c2d30'], [0.88, '#1d1e20'], [1, '#050505']];
    shape(p, lin(x1, 0, x2, 0, stops));
    g.save(); g.beginPath(); p(); g.clip();
    g.fillStyle = lin(0, y1, 0, y2, [[0, 'rgba(0,0,0,0.6)'], [0.14, 'rgba(0,0,0,0)'], [0.82, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.55)']]);
    g.fillRect(X(x1), Y(y1), X(x2 - x1), Y(y2 - y1));
    // 고무 알갱이
    for (var i = 0; i < 70; i++) {
      var u = x1 + ((i * 0.6180339) % 1) * (x2 - x1), v = y1 + ((i * 0.4142135) % 1) * (y2 - y1);
      g.fillStyle = i % 3 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.25)';
      g.fillRect(X(u), Y(v), X(0.004), Y(0.004));
    }
    if (sidewall) {
      // 바깥 옆면: 살짝 밝은 띠와 흰 글자 자리(글자 없이 짧은 줄)
      var sx = outerLeft ? x1 : x2 - 0.022;
      g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(X(sx), Y(y1), X(0.022), Y(y2 - y1));
      g.fillStyle = 'rgba(235,235,235,0.55)';
      for (var k = 0; k < 3; k++) g.fillRect(X(sx + 0.008), Y(y1 + 0.18 + k * 0.05), X(0.006), Y(0.03));
      g.fillStyle = '#ffd400'; g.fillRect(X(sx + 0.007), Y(y1 + 0.38), X(0.008), Y(0.12));
    }
    g.restore();
  }

  // 1) 앞바퀴 (뒤바퀴 위로 윗부분만 보인다)
  SIDES.forEach(function (f) {
    var a = M(f, 0.065), b = M(f, 0.215);
    tyre(Math.min(a, b), 0.27, Math.max(a, b), 0.6, 0.045, !f, false);
  });
  // 바닥판·기어박스 (차체 뒤 어두운 덩어리: 틈으로 배경이 보이지 않게)
  shape(function () {
    g.moveTo(X(0.2), Y(0.45)); g.lineTo(X(0.8), Y(0.45)); g.lineTo(X(0.8), Y(0.94)); g.lineTo(X(0.2), Y(0.94)); g.closePath();
  }, lin(0, 0.45, 0, 0.94, [[0, '#1b1c20'], [1, '#050506']]), false);
  shape(rrect(0.43, 0.55, 0.57, 0.72, 0.01), lin(0, 0.55, 0, 0.72, [[0, '#2a2c31'], [1, '#0c0c0e']]));
  // 2) 사이드미러 (날개 양옆 위)
  SIDES.forEach(function (f) {
    stroke([[M(f, 0.22), 0.215], [M(f, 0.3), 0.27]], 0.006, C2);
    shape(rrect(Math.min(M(f, 0.17), M(f, 0.235)), 0.19, Math.max(M(f, 0.17), M(f, 0.235)), 0.235, 0.012), C2);
    shape(rrect(Math.min(M(f, 0.178), M(f, 0.227)), 0.197, Math.max(M(f, 0.178), M(f, 0.227)), 0.226, 0.008), lin(0, 0.197, 0, 0.226, [[0, '#b9c4cf'], [1, '#4d5661']]), false);
  });
  // 3) 헬멧·에어박스·T 카메라 (날개 위로 보인다)
  shape(function () { g.ellipse(X(0.5), Y(0.175), X(0.04), Y(0.06), 0, 0, Math.PI * 2); },
    lin(0.45, 0, 0.55, 0, me ? [[0, '#a37b00'], [0.5, '#ffd84a'], [1, '#8a6600']] : [[0, shade(acc, -0.3)], [0.5, shade(acc, 0.25)], [1, shade(acc, -0.4)]]));
  shape(function () { g.ellipse(X(0.5), Y(0.13), X(0.026), Y(0.03), 0, Math.PI, Math.PI * 2); }, BODY(-0.35));
  shape(rrect(0.494, 0.03, 0.506, 0.095, 0.003), C1);
  shape(rrect(0.44, 0.015, 0.56, 0.042, 0.006), me ? '#ffd400' : C1);
  // 4) 차체 (사이드포드 어깨 → 가운데로 좁아지는 코크병 모양)
  var body = function () {
    g.moveTo(X(0.235), Y(0.64));
    g.bezierCurveTo(X(0.23), Y(0.5), X(0.25), Y(0.38), X(0.33), Y(0.35));
    g.bezierCurveTo(X(0.4), Y(0.33), X(0.6), Y(0.33), X(0.67), Y(0.35));
    g.bezierCurveTo(X(0.75), Y(0.38), X(0.77), Y(0.5), X(0.765), Y(0.64));
    g.lineTo(X(0.62), Y(0.6)); g.lineTo(X(0.38), Y(0.6)); g.closePath();
  };
  shape(body, lin(0.235, 0, 0.765, 0, [[0, BODY(-0.75)], [0.15, BODY(-0.35)], [0.3, BODY(-0.05)], [0.5, BODY(0.08)], [0.7, BODY(-0.05)], [0.85, BODY(-0.35)], [1, BODY(-0.75)]]));
  g.save(); g.beginPath(); body(); g.clip();
  // 어깨 빛
  g.fillStyle = lin(0, 0.33, 0, 0.42, [[0, 'rgba(255,255,255,0.22)'], [1, 'rgba(255,255,255,0)']]); g.fillRect(0, Y(0.33), SPR_W, Y(0.09));
  // 팀 두 번째 색 무늬 (글자·로고 없이 곡선만)
  SIDES.forEach(function (f) {
    stroke([[M(f, 0.27), 0.5], [M(f, 0.33), 0.39], [M(f, 0.43), 0.37]], 0.012, acc, true);
    stroke([[M(f, 0.28), 0.56], [M(f, 0.34), 0.46], [M(f, 0.42), 0.44]], 0.005, acc, true);
  });
  // 코크병 안쪽 그늘 (배기구 양옆이 깊게 파여 어둡다)
  SIDES.forEach(function (f) {
    g.beginPath();
    g.moveTo(X(M(f, 0.33)), Y(0.62)); g.quadraticCurveTo(X(M(f, 0.36)), Y(0.45), X(M(f, 0.44)), Y(0.42));
    g.lineTo(X(M(f, 0.47)), Y(0.47)); g.lineTo(X(M(f, 0.46)), Y(0.62)); g.closePath();
    g.fillStyle = 'rgba(0,0,0,0.55)'; g.fill();
  });
  // 아래쪽 그늘
  g.fillStyle = lin(0, 0.52, 0, 0.64, [[0, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.7)']]); g.fillRect(0, Y(0.52), SPR_W, Y(0.12));
  g.restore();
  // 엔진 커버 꼬리 (가운데로 모여 배기구로)
  var tail = function () {
    g.moveTo(X(0.43), Y(0.34)); g.bezierCurveTo(X(0.45), Y(0.42), X(0.475), Y(0.48), X(0.478), Y(0.52));
    g.lineTo(X(0.522), Y(0.52)); g.bezierCurveTo(X(0.525), Y(0.48), X(0.55), Y(0.42), X(0.57), Y(0.34)); g.closePath();
  };
  shape(tail, lin(0.43, 0, 0.57, 0, [[0, BODY(-0.5)], [0.45, BODY(0.18)], [1, BODY(-0.55)]]));
  g.save(); g.beginPath(); tail(); g.clip();
  g.beginPath(); g.ellipse(X(0.488), Y(0.4), X(0.007), Y(0.06), -0.15, 0, Math.PI * 2); g.fillStyle = 'rgba(255,255,255,0.3)'; g.fill();
  g.restore();

  // 5) 서스펜션 팔 (얇고 어둡게)
  SIDES.forEach(function (f) {
    stroke([[M(f, 0.23), 0.6], [M(f, 0.43), 0.58]], 0.006, C2);
    stroke([[M(f, 0.23), 0.66], [M(f, 0.42), 0.63]], 0.006, C2);
  });
  // 6) 날개 끝판 지지대 (날개 끝에서 안쪽 아래 디퓨저로 비스듬히)
  SIDES.forEach(function (f) {
    shape(poly([[M(f, 0.185), 0.2], [M(f, 0.215), 0.2], [M(f, 0.29), 0.62], [M(f, 0.265), 0.64]]), lin(M(f, 0.185), 0, M(f, 0.29), 0, [[0, C1], [1, C3]]));
    stroke([[M(f, 0.205), 0.24], [M(f, 0.275), 0.6]], 0.003, BODY(0.1));
  });
  // 7) 브레이크 덕트 날개 (바퀴 안쪽에 겹겹이)
  SIDES.forEach(function (f) {
    for (var i = 0; i < 6; i++) {
      var v = 0.66 + i * 0.045, a = M(f, 0.232), b = M(f, 0.29);
      shape(rrect(Math.min(a, b), v, Math.max(a, b), v + 0.016, 0.003), lin(0, v, 0, v + 0.016, [[0, C3], [1, C0]]));
    }
  });
  // 8) 배기구 (큰 둥근 관) + 뒷날개 기둥
  shape(rrect(0.495, 0.3, 0.505, 0.5, 0.003), C1);
  shape(function () { g.arc(X(0.5), Y(0.535), X(0.036), 0, Math.PI * 2); }, lin(0.46, 0.5, 0.54, 0.57, [[0, '#4a4e56'], [0.5, '#1d1f23'], [1, '#0b0b0c']]));
  var ex = g.createRadialGradient(X(0.5), Y(0.535), 0, X(0.5), Y(0.535), X(0.025));
  ex.addColorStop(0, '#000'); ex.addColorStop(0.7, '#0b0b0c'); ex.addColorStop(1, '#2a2c31');
  g.beginPath(); g.arc(X(0.5), Y(0.535), X(0.025), 0, Math.PI * 2); g.fillStyle = ex; g.fill();
  // 9) 빔 윙 (가운데로 꺾여 내려가는 갈매기 모양, 두 장)
  [[0.56, 0.645, 0.02], [0.6, 0.685, 0.016]].forEach(function (w) {
    var top = function () {
      g.moveTo(X(0.27), Y(w[0])); g.quadraticCurveTo(X(0.42), Y(w[0] + 0.01), X(0.5), Y(w[1]));
      g.quadraticCurveTo(X(0.58), Y(w[0] + 0.01), X(0.73), Y(w[0]));
      g.lineTo(X(0.73), Y(w[0] + w[2])); g.quadraticCurveTo(X(0.58), Y(w[0] + w[2] + 0.01), X(0.5), Y(w[1] + w[2]));
      g.quadraticCurveTo(X(0.42), Y(w[0] + w[2] + 0.01), X(0.27), Y(w[0] + w[2])); g.closePath();
    };
    shape(top, lin(0, w[0], 0, w[1] + w[2], [[0, C3], [1, C0]]));
  });
  // 10) 디퓨저 (넓고 깊은 탄소 터널 + 세로 칸막이)
  var diff = function () {
    g.moveTo(X(0.255), Y(0.975)); g.lineTo(X(0.255), Y(0.73));
    g.quadraticCurveTo(X(0.5), Y(0.68), X(0.745), Y(0.73));
    g.lineTo(X(0.745), Y(0.975)); g.closePath();
  };
  shape(diff, lin(0, 0.7, 0, 0.975, [[0, '#2b2d32'], [0.35, '#101113'], [1, '#030303']]));
  g.save(); g.beginPath(); diff(); g.clip();
  [0.33, 0.4, 0.6, 0.67].forEach(function (u) {
    g.fillStyle = lin(0, 0.72, 0, 0.97, [[0, 'rgba(120,125,135,0.55)'], [1, 'rgba(60,62,68,0.1)']]); g.fillRect(X(u), Y(0.7), X(0.006), Y(0.28));
  });
  // 터널 아치
  [0.36, 0.5, 0.64].forEach(function (u) {
    g.beginPath(); g.ellipse(X(u), Y(0.98), X(0.06), Y(0.17), 0, Math.PI, Math.PI * 2);
    g.fillStyle = 'rgba(0,0,0,0.45)'; g.fill();
  });
  g.restore();
  // 11) 후미등 (네모 LED 판)
  shape(rrect(0.468, 0.665, 0.532, 0.775, 0.01), '#0a0a0b');
  g.lineWidth = 0.004 * SPR_W; g.strokeStyle = brake ? '#ff6b4a' : '#5b6068'; g.beginPath(); rrect(0.468, 0.665, 0.532, 0.775, 0.01)(); g.stroke();
  for (var r = 0; r < 4; r++) for (var c = 0; c < 3; c++) {
    g.beginPath(); g.arc(X(0.482 + c * 0.018), Y(0.683 + r * 0.025), X(0.0055), 0, Math.PI * 2);
    g.fillStyle = brake ? '#ff3b26' : '#3d0a06'; g.fill();
    if (brake) { g.beginPath(); g.arc(X(0.481 + c * 0.018), Y(0.681 + r * 0.025), X(0.002), 0, Math.PI * 2); g.fillStyle = '#ffd2c4'; g.fill(); }
  }
  // 12) 뒷날개 (넓은 판, 가운데가 아래로 휘는 숟가락 모양)
  var wing = function () {
    g.moveTo(X(0.19), Y(0.175)); g.quadraticCurveTo(X(0.5), Y(0.19), X(0.81), Y(0.175));
    g.lineTo(X(0.81), Y(0.285)); g.quadraticCurveTo(X(0.5), Y(0.4), X(0.19), Y(0.285)); g.closePath();
  };
  var wingFill = lin(0, 0.175, 0, 0.36, [[0, C3], [0.15, C2], [0.6, C1], [1, C0]]);
  if (!drs) shape(wing, wingFill);
  else {
    // DRS 열림: 위쪽 플랩이 들려 올라가 틈으로 뒤가 보인다
    g.save(); g.beginPath(); g.rect(0, Y(0.228), SPR_W, SPR_H); g.clip(); shape(wing, wingFill); g.restore();
    shape(rrect(0.195, 0.128, 0.805, 0.152, 0.004), lin(0, 0.128, 0, 0.152, [[0, C3], [1, C1]]));
  }
  g.save(); g.beginPath(); wing(); g.clip();
  if (drs) { g.beginPath(); g.rect(0, Y(0.228), SPR_W, SPR_H); g.clip(); }
  // 플랩 이음매, 위쪽 반사, 팀 색 줄(날개 아랫단)
  g.beginPath(); g.moveTo(X(0.19), Y(0.225)); g.quadraticCurveTo(X(0.5), Y(0.245), X(0.81), Y(0.225));
  g.lineWidth = 0.003 * SPR_W; g.strokeStyle = 'rgba(0,0,0,0.8)'; g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(0, Y(0.178), SPR_W, Y(0.012));
  g.beginPath(); g.moveTo(X(0.19), Y(0.278)); g.quadraticCurveTo(X(0.5), Y(0.392), X(0.81), Y(0.278));
  g.lineWidth = 0.006 * SPR_W; g.strokeStyle = BODY(0); g.stroke();
  g.restore();
  // 날개 끝 판
  SIDES.forEach(function (f) {
    var a = M(f, 0.178), b = M(f, 0.2);
    shape(rrect(Math.min(a, b), drs ? 0.12 : 0.16, Math.max(a, b), 0.3, 0.004), lin(Math.min(a, b), 0, Math.max(a, b), 0, [[0, C1], [1, C3]]));
  });
  // 13) 뒷바퀴 (가장 앞, 크고 넓다)
  tyre(0.0, 0.385, 0.232, 0.985, 0.07, true, true);
  tyre(0.768, 0.385, 1.0, 0.985, 0.07, false, true);
  // 14) 브레이크 등 빛 번짐
  if (brake) {
    var bg = g.createRadialGradient(X(0.5), Y(0.72), 0, X(0.5), Y(0.72), X(0.11));
    bg.addColorStop(0, 'rgba(255,60,40,0.5)'); bg.addColorStop(1, 'rgba(255,60,40,0)');
    g.fillStyle = bg; g.beginPath(); g.arc(X(0.5), Y(0.72), X(0.11), 0, Math.PI * 2); g.fill();
  }
  sprites.set(key, cv);
  return cv;
}

// ---------- 스핀용 옆모습·앞모습 (개발자 요청 2026-12) ----------
// 차가 제자리에서 돌 때 뒷모습만 기울이면 옆으로 넘어지는 것처럼 보인다.
// 그래서 도는 각도에 따라 옆모습(길이 방향)과 끝면(뒷모습·앞모습)을 줄였다 늘였다 하며 겹쳐 그린다.
const SIDE_W = 640, SIDE_H = 220;
/** 옆모습: 코가 오른쪽. 높이·길이 비율은 뒷모습(SPR)과 바퀴 크기가 맞게 */
function sideSprite(color, color2, me) {
  const key = 'side' + color + color2 + (me ? '!' : '');
  if (sprites.has(key)) return sprites.get(key);
  const cv = document.createElement('canvas');
  cv.width = SIDE_W; cv.height = SIDE_H;
  const g = cv.getContext('2d');
  const X = (u) => u * SIDE_W, Y = (v) => v * SIDE_H;
  const acc = color2 || '#111111';
  const OUT = 'rgba(0,0,0,0.7)';
  g.lineJoin = 'round'; g.lineCap = 'round';
  const fill = (path, style, outline = true) => {
    g.beginPath(); path(); g.fillStyle = style; g.fill();
    if (outline) { g.lineWidth = 2; g.strokeStyle = OUT; g.stroke(); }
  };
  const vgrad = (y1, y2, stops) => { const gr = g.createLinearGradient(0, Y(y1), 0, Y(y2)); stops.forEach(([o, c]) => gr.addColorStop(o, c)); return gr; };
  const poly = (pts) => () => { g.moveTo(X(pts[0][0]), Y(pts[0][1])); for (const [x, y] of pts.slice(1)) g.lineTo(X(x), Y(y)); g.closePath(); };
  // 바닥판 (검은 판, 앞뒤 바퀴 사이)
  fill(poly([[0.1, 0.84], [0.86, 0.84], [0.86, 0.9], [0.1, 0.9]]), '#111214', false);
  // 뒷날개 (왼쪽 끝): 끝판 + 위 날개
  fill(poly([[0.015, 0.1], [0.12, 0.1], [0.13, 0.5], [0.03, 0.56]]), vgrad(0.1, 0.56, [[0, '#2a2c31'], [1, '#0b0b0d']]));
  fill(poly([[0.005, 0.08], [0.135, 0.08], [0.135, 0.16], [0.005, 0.16]]), shade(color, -0.25));
  // 차체: 엔진 커버 → 사이드포드 → 콕핏 → 가늘어지는 코
  const body = () => {
    g.moveTo(X(0.11), Y(0.72));
    g.lineTo(X(0.12), Y(0.5));
    g.bezierCurveTo(X(0.22), Y(0.42), X(0.34), Y(0.2), X(0.43), Y(0.2)); // 에어박스 뒤 경사
    g.lineTo(X(0.47), Y(0.2));
    g.lineTo(X(0.49), Y(0.42)); // 콕핏 뒤
    g.lineTo(X(0.62), Y(0.42));
    g.bezierCurveTo(X(0.72), Y(0.44), X(0.86), Y(0.55), X(0.97), Y(0.66)); // 코
    g.lineTo(X(0.97), Y(0.72));
    g.lineTo(X(0.62), Y(0.78));
    g.lineTo(X(0.2), Y(0.8));
    g.closePath();
  };
  fill(body, vgrad(0.2, 0.8, [[0, shade(color, 0.05)], [0.45, shade(color, -0.25)], [1, shade(color, -0.7)]])); // 뒷모습처럼 어둡게
  g.save(); g.beginPath(); body(); g.clip();
  // 팀 두 번째 색 띠 (글자·로고 없이)
  g.strokeStyle = acc; g.lineWidth = Y(0.05);
  g.beginPath(); g.moveTo(X(0.16), Y(0.66)); g.quadraticCurveTo(X(0.5), Y(0.56), X(0.96), Y(0.7)); g.stroke();
  // 사이드포드 입구 그늘
  fill(poly([[0.5, 0.5], [0.56, 0.5], [0.56, 0.68], [0.52, 0.7]]), 'rgba(0,0,0,0.55)', false);
  g.restore();
  // 헤일로·헬멧
  g.beginPath(); g.ellipse(X(0.535), Y(0.36), X(0.03), Y(0.09), 0, 0, Math.PI * 2);
  g.fillStyle = me ? '#ffd84a' : shade(acc, 0.15); g.fill(); g.lineWidth = 2; g.strokeStyle = OUT; g.stroke();
  g.fillStyle = 'rgba(20,24,30,0.85)'; g.fillRect(X(0.548), Y(0.33), X(0.018), Y(0.05)); // 바이저
  g.strokeStyle = '#1a1b1e'; g.lineWidth = Y(0.035);
  g.beginPath(); g.moveTo(X(0.49), Y(0.43)); g.quadraticCurveTo(X(0.53), Y(0.22), X(0.62), Y(0.38)); g.stroke();
  // 앞날개 (오른쪽 아래)
  fill(poly([[0.86, 0.78], [0.995, 0.78], [0.995, 0.88], [0.86, 0.88]]), vgrad(0.78, 0.88, [[0, shade(color, -0.1)], [1, '#0c0c0e']]));
  // 바퀴 (뒤 크고 앞 조금 작게) + 휠 커버
  const wheel = (cx, r) => {
    g.beginPath(); g.arc(X(cx), Y(0.72), Y(r), 0, Math.PI * 2);
    const gr = g.createRadialGradient(X(cx), Y(0.72), Y(r * 0.3), X(cx), Y(0.72), Y(r));
    gr.addColorStop(0, '#2e3034'); gr.addColorStop(0.7, '#1a1b1e'); gr.addColorStop(1, '#060607');
    g.fillStyle = gr; g.fill(); g.lineWidth = 2; g.strokeStyle = OUT; g.stroke();
    g.beginPath(); g.arc(X(cx), Y(0.72), Y(r * 0.55), 0, Math.PI * 2); g.fillStyle = '#3a3d44'; g.fill();
    g.beginPath(); g.arc(X(cx), Y(0.72), Y(r * 0.66), -0.5, 0.9); g.strokeStyle = '#ffd400'; g.lineWidth = Y(0.02); g.stroke(); // 타이어 옆 노란 줄
  };
  wheel(0.2, 0.27);
  wheel(0.77, 0.25);
  sprites.set(key, cv);
  return cv;
}

/** 앞모습: 차가 반 바퀴 돌았을 때 보이는 얼굴 (뒷모습과 같은 크기) */
function frontSprite(color, color2, me) {
  const key = 'front' + color + color2 + (me ? '!' : '');
  if (sprites.has(key)) return sprites.get(key);
  const cv = document.createElement('canvas');
  cv.width = SPR_W; cv.height = SPR_H;
  const g = cv.getContext('2d');
  const X = (u) => u * SPR_W, Y = (v) => v * SPR_H;
  const acc = color2 || '#111111';
  const OUT = 'rgba(0,0,0,0.7)';
  const box = (x1, y1, x2, y2, style) => { g.fillStyle = style; g.fillRect(X(x1), Y(y1), X(x2 - x1), Y(y2 - y1)); g.lineWidth = 2; g.strokeStyle = OUT; g.strokeRect(X(x1), Y(y1), X(x2 - x1), Y(y2 - y1)); };
  // 뒷바퀴 (안쪽 위로 조금 보인다) → 앞바퀴
  [[0.04, 0.22], [0.78, 0.96]].forEach(([a, b]) => box(a, 0.3, b, 0.86, '#141518'));
  [[0.1, 0.25], [0.75, 0.9]].forEach(([a, b]) => box(a, 0.42, b, 0.9, '#1d1e21'));
  // 사이드포드·차체
  g.beginPath();
  g.moveTo(X(0.27), Y(0.7)); g.bezierCurveTo(X(0.27), Y(0.48), X(0.36), Y(0.4), X(0.5), Y(0.4));
  g.bezierCurveTo(X(0.64), Y(0.4), X(0.73), Y(0.48), X(0.73), Y(0.7)); g.closePath();
  g.fillStyle = shade(color, -0.15); g.fill(); g.lineWidth = 2; g.strokeStyle = OUT; g.stroke();
  // 헬멧·헤일로·에어박스
  g.beginPath(); g.ellipse(X(0.5), Y(0.3), X(0.045), Y(0.07), 0, 0, Math.PI * 2); g.fillStyle = me ? '#ffd84a' : shade(acc, 0.15); g.fill(); g.stroke();
  g.fillStyle = 'rgba(20,24,30,0.85)'; g.fillRect(X(0.465), Y(0.28), X(0.07), Y(0.035));
  g.strokeStyle = '#1a1b1e'; g.lineWidth = Y(0.03);
  g.beginPath(); g.moveTo(X(0.42), Y(0.42)); g.quadraticCurveTo(X(0.5), Y(0.17), X(0.58), Y(0.42)); g.stroke();
  // 코 (가운데로 내려온다)
  g.beginPath(); g.moveTo(X(0.44), Y(0.42)); g.lineTo(X(0.56), Y(0.42)); g.lineTo(X(0.53), Y(0.78)); g.lineTo(X(0.47), Y(0.78)); g.closePath();
  g.fillStyle = shade(color, 0.15); g.fill(); g.lineWidth = 2; g.strokeStyle = OUT; g.stroke();
  // 앞날개 (넓고 낮다) + 두 번째 색 줄
  box(0.03, 0.78, 0.97, 0.88, shade(color, -0.05));
  g.fillStyle = acc; g.fillRect(X(0.05), Y(0.83), X(0.9), Y(0.02));
  box(0.02, 0.7, 0.05, 0.9, '#141518'); box(0.95, 0.7, 0.98, 0.9, '#141518'); // 날개 끝판
  sprites.set(key, cv);
  return cv;
}

/**
 * 온보드 보기. 돌려주는 값: { node, refresh(race, durationMs), setActive(on), wake() }
 * - refresh: 랩이 끝날 때마다 부른다. durationMs 동안 차들이 새 간격으로 달려간다.
 * - running(): 레이스가 진행 중인지 (일시정지면 화면도 멈춘다)
 */
// 둥근 번짐 그림 (물보라·불빛). 한 번 그려 두고 크기·투명도만 바꿔 쓴다 (프레임마다 그라데이션을 만들면 느리다)
const blobCache = new Map();
function blob(rgb, core = 0) {
  const key = rgb + core;
  let c = blobCache.get(key);
  if (!c) {
    c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    rg.addColorStop(0, `rgba(${rgb},1)`);
    if (core) rg.addColorStop(core, `rgba(${rgb},0.5)`);
    rg.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = rg; g.fillRect(0, 0, 64, 64);
    blobCache.set(key, c);
  }
  return c;
}

// 세이프티카 그림 (뒤에서 본 은색 쿠페, 지붕 경광등은 그릴 때 깜빡인다). 로고 없음
let scSpriteCache = null;
function scSprite() {
  if (scSpriteCache) return scSpriteCache;
  const c = document.createElement('canvas');
  c.width = SPR_W; c.height = SPR_H;
  const g = c.getContext('2d');
  const X = (u) => u * SPR_W, Y = (v) => v * SPR_H;
  const poly = (pts, fill) => { g.fillStyle = fill; g.beginPath(); g.moveTo(X(pts[0][0]), Y(pts[0][1])); pts.slice(1).forEach(([u, v]) => g.lineTo(X(u), Y(v))); g.closePath(); g.fill(); };
  const rect = (x1, y1, x2, y2, fill) => { g.fillStyle = fill; g.fillRect(X(x1), Y(y1), X(x2 - x1), Y(y2 - y1)); };
  rect(0.08, 0.62, 0.24, 0.99, '#151515');
  rect(0.76, 0.62, 0.92, 0.99, '#151515');
  const body = g.createLinearGradient(0, Y(0.45), 0, Y(0.92));
  body.addColorStop(0, '#e9edf2'); body.addColorStop(0.5, '#b9c0c9'); body.addColorStop(1, '#8a929c');
  poly([[0.03, 0.9], [0.97, 0.9], [0.98, 0.62], [0.9, 0.45], [0.1, 0.45], [0.02, 0.62]], body);
  rect(0.12, 0.83, 0.88, 0.93, '#2a2d33');
  rect(0.03, 0.69, 0.97, 0.725, '#f2c230');
  rect(0.07, 0.57, 0.3, 0.635, '#c8161c');
  rect(0.7, 0.57, 0.93, 0.635, '#c8161c');
  poly([[0.18, 0.47], [0.82, 0.47], [0.72, 0.23], [0.28, 0.23]], '#a3abb5');
  poly([[0.24, 0.45], [0.76, 0.45], [0.68, 0.27], [0.32, 0.27]], '#1d232b');
  rect(0.3, 0.19, 0.7, 0.235, '#30343a');
  g.fillStyle = '#20242a';
  g.font = `bold ${Math.round(SPR_H * 0.07)}px sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('SAFETY CAR', X(0.5), Y(0.775));
  scSpriteCache = c;
  return c;
}

/**
 * opts.drive (5단계-31, 드라이버 모드 Q3 직접 달리기): 레이스 계산 없이 내 차 혼자 한 바퀴. 속도는 drive가 정한다.
 *   { want(z, speed, autoWant, MAX) → 목표 속도, braking() → 브레이크 등, wide() → 옆으로 밀리는 양, timeScale, startZ, startSpeed }
 */
export function onboardView(world, circuit, myIds, race, running, opts = {}) {
  const drive = opts.drive || null;
  const { segs, N, hill, segOf, pointAt, drsZones } = buildTrack(circuit);
  const scene = sceneFor(circuit);
  const FOG = hex(scene.fog);
  const fogCache = new Map();
  // 멀수록 안개 색에 섞는다 (밤이면 어두운 색). 같은 색·거리는 다시 계산하지 않는다
  function fogged(c, f) {
    const key = c + Math.round(f * 50);
    let v = fogCache.get(key);
    if (!v) {
      const a = hex(c), q = Math.round(f * 50) / 50;
      v = `rgb(${Math.round(a[0] + (FOG[0] - a[0]) * q)},${Math.round(a[1] + (FOG[1] - a[1]) * q)},${Math.round(a[2] + (FOG[2] - a[2]) * q)})`;
      fogCache.set(key, v);
    }
    return v;
  }
  const dim = (c) => (scene.night ? tone(c, -0.35) : c);
  const segAt = (z) => segs[((Math.floor(z / SEG) % N) + N) % N];
  const curveAhead = (z, from, to) => {
    const base = Math.floor(z / SEG);
    let m = 0;
    for (let j = from; j < to; j++) m = Math.max(m, Math.abs(segs[(((base + j) % N) + N) % N].curve));
    return m;
  };
  const lineAhead = (z) => {
    const base = Math.floor(z / SEG);
    let sum = 0;
    for (let j = 4; j < 28; j++) sum += segs[(((base + j) % N) + N) % N].curve;
    return sum / 24;
  };
  const targetSpeed = (z) => MAX * (1 - Math.min(0.45, curveAhead(z, 0, 18) * 0.06));

  // ---------- 화면 ----------
  const canvas = el('canvas', 'onboard-canvas');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', `${circuit.name} 온보드 화면 (내 차 뒤에서 보기)`);
  const ctx = canvas.getContext('2d');
  // 5단계-36: 중계 화면 띠 (순위 · 깃발 · 앞/뒤 간격), 아래 타이어·속도 띠
  const posText = el('span', 'ob-pos num', 'P-');
  const aheadText = el('span', 'ob-ahead num', '');
  const behindText = el('span', 'ob-behind num', '');
  const tyreRing = el('span', 'ob-tyre-ring num', '?');
  const tyreText = el('span', 'ob-tyre-text num', '');
  const wearFill = el('span', 'ob-wear-fill');
  const speedText = el('span', 'ob-speed num', '0');
  const scText = el('span', 'ob-sc num', 'SC');
  const toast = el('div', 'ob-toast');
  const drsChip = el('div', 'ob-chip ob-drs ob-drs-none', 'DRS');
  const mini = el('canvas', 'ob-mini');
  mini.setAttribute('aria-hidden', 'true');
  const mctx = mini.getContext('2d');
  const node = box('onboard',
    canvas,
    box('ob-hud',
      box('ob-tl', box('ob-strip', posText, scText, box('ob-gaps', aheadText, behindText)), drsChip),
      box('ob-tr', mini),
      box('ob-bl', box('ob-tyrebar', tyreRing, box('ob-tyre-col', tyreText, box('ob-wear', wearFill)))),
      box('ob-br', box('ob-speedbar', speedText, el('span', 'ob-kmh num', 'KM/H'))),
      toast));
  node.setAttribute('aria-hidden', 'false');

  // ---------- 차들 ----------
  const cars = new Map();
  race.cars.forEach((c, i) => {
    const t = teamById(world, c.teamId);
    cars.set(c.driverId, {
      id: c.driverId, teamId: c.teamId, color: t.color, color2: t.color2, me: c.driverId === myIds[0],
      rel: 0, from: 0, to: 0, prevRel: 0, rv: 0, offset: 0, vx: 0, z: 0, tz: 0,
      bias: ((i * 0.137) % 0.3) - 0.15, passCar: null, passSide: 1, brake: false, visible: true, lag: 0, alpha: 1, pitGo: null,
    });
  });
  const me = cars.get(myIds[0]);
  const monaco = circuit.id === 'monaco';
  const art = onboardArt(monaco, wake);
  const myCar = race.cars.find((c) => c.driverId === myIds[0]);
  const myTeamIdx = Math.max(0, world.teams.findIndex((t) => myCar && t.id === myCar.teamId));
  let camZ = 0; // 내 차가 있어야 할 자리 (계속 앞으로 간다)
  let speed = 0;
  let steer = 0;
  let camXs = 0;
  let bgX = 0;
  let anim = null; // { t0, dur }
  let lastLap = null;
  let lastPos = null;
  let scOn = false;
  let drsRace = false; // 레이스 전체로 DRS를 쓸 수 있는지 (3랩 전·세이프티카·젖은 노면이면 꺼짐)
  let drsShown = ''; // HUD DRS 표시 상태 (바뀔 때만 글자를 바꾼다)
  let flagOn = null; // 지금 깃발: 'red' | 'sc' | 'vsc' | 'yellow' | null (5단계-22)
  let started = false;
  const stats = { jumps: 0, held: 0 }; // 확인용: 앞차를 못 지나 결과대로 건너뛴 횟수, 막혀 있던 프레임 수
  let camBlend = race.lap > 0 ? 1 : 0; // 0 = 그리드 전체를 높이서 보기, 1 = 내 차 뒤
  let grid = null; // 출발 그리드 표시 (칸·출발선·신호등 자리)
  let pit = null; // 내 차 피트 장면 { t0, dur, loss, prof, z0, o0, p, phase, tyre, newColor, oldColor, service }
  let pitLane = null; // 피트 레인 그림 자리 { e0 입구, w0~w1 피트 벽, x1 출구 끝, boxZ, garages } (장면이 끝나도 지나갈 때까지 그린다)
  let mySpeed = 0; // 화면에 보이는 내 차 속도
  let leaderV = null; // 선두 차 (세이프티카가 그 앞을 달린다)
  let safety = null; // 세이프티카 { sc, z, offset, alpha, leaving, t, visible }
  let flag = null; // 체커기 { t0, pos }
  let wet = 0; // 화면 속 노면 젖음 0~1 (계산 결과 쪽으로 천천히 바뀐다)
  let wetTarget = 0;
  let rainK = 0; // 화면 속 비 세기 0~1 (약한 비 0.55, 강한 비 1)
  let rainTarget = 0;
  let lastRain = null;
  const drops = []; // 빗줄기 (화면 좌표)
  const lens = []; // 카메라에 맺힌 물방울
  let toastT = 0;
  let wrecks = []; // 사고·충돌로 멈춘 차: 도로 옆에 돌아간 채 서 있다 (5단계-24)
  // 사고 장면 (5단계-37, 보여 주기만): 보이는 차는 랩 중간에 미끄러지며 부딪히고, 안 보이는 앞쪽 사고는 지나갈 자리에 부서진 차와 마셜
  let fx = []; // 불꽃·파편·연기 조각 (도로 좌표: z, x=옆 자리, h=높이)
  let skids = []; // 사고 스키드 자국 { z0, z1, x0, x1 }
  let crashQ = []; // 곧 보여 줄 사고 { v, at, kind, otherId, fatal }
  let meCrash = null; // 내 차 사고·고장 { t0, v0, side, kind } (리타이어)
  let meSmoke = 0; // 내 차 연기 끝나는 때 (부딪히고 계속 달릴 때)
  let outRun = 0; // 내 차가 멈춘 뒤 다른 차들이 앞으로 지나가는 거리
  let testRepair = null; // 확인용: 다음 피트를 노즈 교체로 보여 준다
  let meSpin = null; // 내 차 스핀 (5단계-38) { t0, v0, side, x0, x }
  let shakeT = 0; // 내 차가 부딪혔을 때 화면 흔들림 (초)
  let roll = 0; // 뱅크 코너에서 화면이 기우는 정도 (라디안)
  let tunK = 0; // 터널 안 어두움 0~1
  let miniLap = circuit.baseLapTime; // 미니맵: 간격(초)을 한 바퀴 비율로 바꿀 때 쓰는 랩 시간
  let miniT = 0;
  let miniBase = null; // 미니맵 서킷 윤곽 (크기가 바뀔 때만 다시 그린다) { canvas, size, fit }
  let active = true;
  let raf = 0;
  let last = 0;
  const puffs = [];
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

  function showToast(text) {
    toast.textContent = text;
    toast.className = 'ob-toast on';
    toastT = 1.8;
  }

  // ---------- 사고 장면 (5단계-37) ----------
  /** 화면에 보이는 자리인지 (카메라 바로 뒤 ~ 먼 안개 앞) */
  function inSight(v) {
    return v.z - me.z > -CAM_BACK * 0.5 && v.z - me.z < SEG * DRAW * 0.8;
  }
  /** 사고를 이번 랩 화면의 어느 순간에 보여 줄지 (ms): 랩 시간의 30% 쯤, 너무 늦지 않게 */
  function crashDelay(durationMs) {
    return clamp(durationMs * 0.3, 0, 1400);
  }
  /** 조각 뿌리기. kind: spark(불꽃) | debris(파편) | smoke(연기) */
  function burst(z, x, n, kind, color, vz = 0) {
    for (let i = 0; i < n && fx.length < 160; i++) {
      const a = rnd() * Math.PI * 2;
      if (kind === 'spark') fx.push({ kind, z, offset: x, h: 0.05 + rnd() * 0.12, vz: vz * (0.6 + rnd() * 0.5) + (rnd() - 0.4) * SEG * 8, vx: Math.cos(a) * (0.4 + rnd() * 0.9), vh: 0.3 + rnd() * 0.9, life: 0, max: 0.35 + rnd() * 0.35, size: 0.025 + rnd() * 0.02, color: rnd() < 0.6 ? '255,196,70' : '255,245,200' });
      else if (kind === 'debris') fx.push({ kind, z, offset: x, h: 0.08 + rnd() * 0.15, vz: vz * (0.4 + rnd() * 0.6) + (rnd() - 0.3) * SEG * 10, vx: Math.cos(a) * (0.3 + rnd() * 0.8), vh: 0.4 + rnd() * 1.1, life: 0, max: 6 + rnd() * 3, size: 0.035 + rnd() * 0.05, rot: rnd() * 6, vr: (rnd() - 0.5) * 18, color: rnd() < 0.65 ? '#1d1f24' : color });
      else fx.push({ kind, z: z + (rnd() - 0.5) * SEG * 0.6, offset: x + (rnd() - 0.5) * 0.12, h: 0.05 + rnd() * 0.1, vz: vz * 0.3, vx: (rnd() - 0.5) * 0.1, vh: 0.18 + rnd() * 0.12, life: 0, max: 1.4 + rnd() * 1.2, size: 0.18 + rnd() * 0.12, color });
    }
  }
  /** 부딪히는 순간: 미끄러지며 도로 밖으로 (내 차가 아니면 부서진 차 그림으로 바뀐다) */
  function startCrash(q, now) {
    const v = q.v;
    const other = q.otherId ? cars.get(q.otherId) : null;
    if (q.minor) { startMinor(q, now, other); return; }
    if (q.kind === 'bump') {
      // 내 차가 부딪히고 계속 달린다: 크게 흔들리고 불꽃·파편, 잠깐 연기
      shakeT = 1.1;
      speed *= 0.72;
      burst(me.z + CAR_LEN * 0.35, me.offset, 22, 'spark', null, speed);
      burst(me.z + CAR_LEN * 0.35, me.offset, 12, 'debris', me.color, speed);
      meSmoke = now + 3200;
      if (other && other.visible) other.wobble = now;
      showToast(q.text);
      return;
    }
    const side = v.offset >= 0 ? 1 : -1;
    if (v === me) {
      meCrash = { t0: now, v0: speed, side, kind: q.kind, x0: me.offset };
      if (q.kind !== 'mech') {
        shakeT = 1.3;
        burst(me.z + CAR_LEN * 0.3, me.offset, 26, 'spark', null, speed);
        burst(me.z + CAR_LEN * 0.3, me.offset, 16, 'debris', me.color, speed);
        skids.push({ z0: me.z, z1: me.z + speed * 0.55, x0: me.offset, x1: side * (LANE_MAX + 0.55) });
        showToast(q.kind === 'collision' ? '충돌 · 리타이어' : '사고 · 리타이어');
      } else showToast('고장 · 리타이어');
      return;
    }
    const vel = speed + (v.rv || 0) * GAP_TO_Z;
    const w = { ...v, wreck: true, z0: v.z, z: v.z, v0: Math.max(MAX * 0.3, vel), x0: v.offset, x1: side * (LANE_MAX + 0.45 + rnd() * 0.2), spin: side * (0.6 + rnd() * 0.5), rot: 0, t0: now, born: lastLap, visible: true, alpha: 1, drsOpen: false, brake: true, smokeUntil: now + 5000 };
    wrecks.push(w);
    v.visible = false;
    skids.push({ z0: v.z, z1: v.z + w.v0 * 0.5, x0: v.offset, x1: w.x1 });
    burst(v.z + CAR_LEN * 0.2, v.offset, 20, 'spark', null, w.v0);
    burst(v.z + CAR_LEN * 0.2, v.offset, 14, 'debris', v.color, w.v0);
    if (other && other.visible && other !== me) other.wobble = now;
    if (other === me) { shakeT = 1.1; meSmoke = now + 2500; }
  }
  /** 안 보이는 앞쪽에서 난 사고: 내가 지나갈 자리에 부서진 차 + 노란 깃발 마셜 + 도로 위 파편 */
  function sceneAhead(v) {
    const side = v.offset >= 0 ? 1 : -1;
    const z = me.z + SEG * DRAW * 0.55;
    wrecks.push({ ...v, wreck: true, z0: z, z, v0: 0, x0: side * (LANE_MAX + 0.55), x1: side * (LANE_MAX + 0.55), offset: side * (LANE_MAX + 0.55), spin: side * 0.9, rot: side * 0.9, t0: 0, born: lastLap, visible: true, alpha: 1, drsOpen: false, brake: false, smokeUntil: Infinity, marshal: { z: z - SEG * 6, x: -side * (LANE_MAX + 0.75) } });
    for (let i = 0; i < 10; i++) fx.push({ kind: 'debris', z: z - SEG * (rnd() * 4), offset: side * (0.2 + rnd() * 0.6), h: 0, vz: 0, vx: 0, vh: 0, life: 0, max: 60, size: 0.03 + rnd() * 0.04, rot: rnd() * 6, vr: 0, color: rnd() < 0.7 ? '#1d1f24' : v.color });
  }
  /**
   * 작은 사고 (5단계-38, 보여 주기만): 계산에서 정한 종류대로
   * - spin: 미끄러지며 크게 돌았다가 다시 출발 (타이어 연기·스키드 자국)
   * - wing: 앞에서 불꽃, 부서진 앞날개 조각이 튀어 오른다. 바꿀 때까지 앞쪽 바닥에 가끔 불꽃
   * - puncture: 뒷바퀴 한쪽이 주저앉아 차가 기울고, 고무 조각·불꽃 (내 차는 천천히 기어간다)
   * - touch: 살짝 닿아 휘청 (내 차는 흔들림)
   */
  function startMinor(q, now, other) {
    const v = q.v, isMe = v === me;
    const side = q.side || (v.offset >= 0 ? 1 : -1);
    const vel = isMe ? speed : speed + (v.rv || 0) * GAP_TO_Z;
    if (other && other.visible && other !== me && !other.spin) other.wobble = now;
    if (q.kind === 'spin') {
      burst(v.z + CAR_LEN * 0.1, v.offset, 6, 'spark', null, vel);
      if (isMe && !pit) {
        meSpin = { t0: now, v0: Math.max(speed, MAX * 0.3), side, x0: me.offset, x: me.offset };
        shakeT = 0.7;
        skids.push({ z0: me.z, z1: me.z + speed * 0.45, x0: me.offset, x1: side * (LANE_MAX + 0.05) });
        showToast(q.otherId ? '부딪혀서 스핀!' : '스핀! 다시 출발');
      } else if (!isMe) {
        v.spin = { t0: now, side, x0: v.offset };
        skids.push({ z0: v.z, z1: v.z + vel * 0.4, x0: v.offset, x1: side * (LANE_MAX + 0.05) });
      }
      return;
    }
    if (q.kind === 'wing') {
      const fz = v.z + CAR_LEN * 0.42;
      burst(fz, v.offset, 18, 'spark', null, vel);
      burst(fz, v.offset, 6, 'debris', v.color, vel);
      // 부서진 앞날개 조각 (크고 납작한 검은 판, 팀 색 조각 하나)
      // (차와 거의 같은 속도로 날아가며 옆으로 튀어서 차 옆에 보인다)
      fx.push({ kind: 'debris', z: fz, offset: v.offset - side * 0.15, h: 0.12, vz: vel * 0.9, vx: -side * 1.7, vh: 1.5, life: 0, max: 8, size: 0.15, rot: 0, vr: side * 9, color: '#17191d' });
      fx.push({ kind: 'debris', z: fz, offset: v.offset, h: 0.1, vz: vel * 0.85, vx: side * 1.3, vh: 1.2, life: 0, max: 8, size: 0.08, rot: 1, vr: -side * 12, color: v.color });
      v.dmg = 'wing';
      if (isMe) { shakeT = Math.max(shakeT, 0.6); showToast(q.otherId ? '접촉! 앞날개 파손' : '벽에 스침! 앞날개 파손'); }
      return;
    }
    if (q.kind === 'puncture') {
      const rz = v.z + CAR_LEN * 0.05, rx = v.offset + side * 0.26;
      burst(rz, rx, 14, 'spark', null, vel);
      burst(rz, rx, 10, 'debris', '#0c0c0d', vel);
      v.flat = side;
      if (isMe) { shakeT = Math.max(shakeT, 0.8); showToast('펑크! 천천히 피트로'); }
      return;
    }
    // touch
    burst(v.z + CAR_LEN * 0.3, v.offset, 10, 'spark', null, vel);
    if (isMe) { shakeT = Math.max(shakeT, 0.7); meSmoke = now + 1200; showToast(q.text || '접촉! 계속 달려'); } else v.wobble = now;
  }
  /** 손상된 차가 달리는 동안 (앞날개: 앞쪽 바닥 불꽃, 펑크: 뒷바퀴 불꽃·고무 조각) */
  function damageFx(dt) {
    for (const v of cars.values()) {
      if (!v.visible || (!v.dmg && !v.flat) || !inSight(v)) continue;
      const vel = v === me ? speed : speed + (v.rv || 0) * GAP_TO_Z;
      if (vel < MAX * 0.08) continue;
      if (v.dmg === 'wing' && rnd() < dt * 4) burst(v.z + CAR_LEN * 0.4, v.offset + (rnd() - 0.5) * 0.2, 2, 'spark', null, vel);
      if (v.flat) {
        if (rnd() < dt * 10) burst(v.z + CAR_LEN * 0.05, v.offset + v.flat * 0.26, 2, 'spark', null, vel);
        if (rnd() < dt * 3) burst(v.z + CAR_LEN * 0.05, v.offset + v.flat * 0.26, 1, 'debris', '#0c0c0d', vel);
      }
    }
  }
  /** 사고 조각·부서진 차·내 차 사고 움직임 (한 화면마다) */
  function updateCrash(dt, now) {
    for (let i = crashQ.length - 1; i >= 0; i--) {
      if (now >= crashQ[i].at) { const q = crashQ[i]; crashQ.splice(i, 1); startCrash(q, now); }
    }
    for (const w of wrecks) {
      if (w.v0 > 0) {
        const t = (now - w.t0) / 1000;
        w.z = w.z0 + w.v0 * 0.5 * (1 - Math.exp(-t / 0.5));
        const e = 1 - (1 - clamp(t / 1.1, 0, 1)) ** 3;
        w.offset = w.x0 + (w.x1 - w.x0) * e;
        w.rot = w.spin * e;
        w.hop = t < 0.5 ? Math.sin((t / 0.5) * Math.PI) * 0.06 : 0;
      }
      if (now < w.smokeUntil && w.z - me.z < SEG * DRAW * 0.9 && rnd() < dt * 9) burst(w.z, w.offset, 1, 'smoke', '150,150,150');
    }
    if (meSmoke > now && rnd() < dt * 14) burst(me.z + CAR_LEN * 0.1, me.offset, 1, 'smoke', '170,170,170', speed * 0.9);
    // 스핀 (5단계-38): 한쪽으로 미끄러지며 크게 돌았다가 제자리로 돌아와 다시 출발
    const spinPose = (sp, t) => {
      const k = clamp(t / 1.9, 0, 1);
      const out = Math.sin(Math.PI * Math.min(1, t / 2.4)) * (t < 2.4 ? 1 : 0);
      // 한 바퀴(360도) 돈다: 처음엔 빠르게, 끝엔 천천히 멈추며 다시 앞을 본다
      return { rot: sp.side * Math.PI * 2 * (1 - Math.pow(1 - k, 2.2)), x: sp.x0 + (sp.side * (LANE_MAX + 0.05) - sp.x0) * out };
    };
    if (meSpin) {
      const t = (now - meSpin.t0) / 1000;
      if (t > 2.6 || pit || meCrash) { meSpin = null; me.rot = 0; }
      else {
        const ps = spinPose(meSpin, t);
        me.rot = ps.rot; meSpin.x = ps.x;
        if (t < 1.4 && rnd() < dt * 26) burst(me.z + CAR_LEN * 0.05, me.offset + (rnd() - 0.5) * 0.4, 1, 'smoke', '235,235,235', speed * 0.6);
      }
    }
    for (const v of cars.values()) {
      if (!v.spin) continue;
      const t = (now - v.spin.t0) / 1000;
      if (t > 2.6 || !v.visible) { v.spin = null; v.rot = 0; continue; }
      const ps = spinPose(v.spin, t);
      v.rot = ps.rot; v.spinX = ps.x;
      if (t < 1.4 && rnd() < dt * 18 && inSight(v)) burst(v.z + CAR_LEN * 0.05, v.offset + (rnd() - 0.5) * 0.4, 1, 'smoke', '235,235,235', speed * 0.6);
    }
    damageFx(dt);
    if (meCrash) {
      const t = (now - meCrash.t0) / 1000;
      if (meCrash.kind === 'mech') {
        meCrash.x = meCrash.x0 + (meCrash.side * (LANE_MAX + 0.35) - meCrash.x0) * smooth(0, 2.2, t);
        me.rot = 0;
      } else {
        const e = 1 - (1 - clamp(t / 1.2, 0, 1)) ** 3;
        meCrash.x = meCrash.x0 + (meCrash.side * (LANE_MAX - 0.1) - meCrash.x0) * e;
        me.rot = meCrash.side * 0.6 * e;
      }
      if (rnd() < dt * (meCrash.kind === 'mech' ? 10 : 7)) burst(me.z + CAR_LEN * 0.1, me.offset, 1, 'smoke', meCrash.kind === 'mech' ? '200,200,200' : '120,120,120', speed * 0.9);
      if (t > 1.6) outRun += MAX * 0.75 * dt;
    }
    for (let i = fx.length - 1; i >= 0; i--) {
      const p = fx[i];
      p.life += dt;
      if (p.life > p.max || p.z < me.z - CAM_BACK * 2) { fx.splice(i, 1); continue; }
      if (p.kind === 'smoke') { p.z += p.vz * dt; p.vz *= 1 - dt * 2; p.offset += p.vx * dt; p.h += p.vh * dt; p.size += dt * 0.22; continue; }
      if (p.h > 0 || p.vh > 0) {
        p.z += p.vz * dt; p.offset += p.vx * dt; p.h += p.vh * dt; p.vh -= 2.6 * dt;
        p.vz *= 1 - dt * 1.5; p.vx *= 1 - dt * 1.5;
        if (p.rot !== undefined) p.rot += p.vr * dt;
        if (p.h <= 0) { if (p.kind === 'spark') p.life = p.max; p.h = 0; p.vh = 0; p.vz = 0; p.vx = 0; p.vr = 0; }
      }
    }
  }

  /** 계산 결과(누적 시간)를 내 차 기준 간격(초, +면 앞)으로 바꾼다 */
  function refresh(state, durationMs = 0) {
    const flagNow = state.finished ? null : state.redFlag ? 'red' : neutralState(state)
      || (state.yellowLap > 0 && state.yellowLap >= state.lap ? 'yellow' : null);
    const sc = flagNow === 'sc';
    // 랩 다운 차를 코스 위 자리로 옮길 때 쓰는 한 바퀴 시간: 선두가 지금까지 달린 평균 랩 (세이프티카가 나와도 갑자기 바뀌지 않는다)
    const leadTime = Math.min(...state.cars.filter((c) => c.status !== 'dnf').map((c) => c.totalTime));
    const lapTime = state.lap > 0 && leadTime > 0 ? leadTime / state.lap : circuit.baseLapTime;
    miniLap = lapTime;
    const meCar = state.cars.find((c) => c.driverId === me.id);
    const run = lastLap !== null && state.lap === lastLap + 1 && durationMs > 0;
    started = state.lap > 0;
    if (pit) finishPit(); // 지난 피트 장면이 덜 끝났으면 마무리
    for (const v of cars.values()) if (v.pitGo) endPitGo(v);
    const targets = new Map();
    for (const c of state.cars) {
      const v = cars.get(c.driverId);
      if (!v) continue;
      // 이번 랩에 사고·충돌로 멈춘 차: 보이면 랩 중간에 미끄러지며 부딪히는 장면, 안 보이는 앞쪽이면 지나갈 자리에 사고 현장
      let keep = false;
      if (run && v.visible && !v.crashed && v !== me && c.status === 'dnf' && (c.retireReason === 'crash' || c.retireReason === 'collision')) {
        v.crashed = true;
        if (inSight(v)) {
          const hit = state.events.find((e) => e.lap === state.lap && e.type === 'collision' && (e.driverId === v.id || e.otherId === v.id));
          crashQ.push({ v, at: performance.now() + crashDelay(durationMs), kind: c.retireReason, otherId: hit ? (hit.driverId === v.id ? hit.otherId : hit.driverId) : null });
          keep = true;
        } else if (v.rel > 0 && v.rel < lapTime * 0.5) sceneAhead(v);
      }
      // 내 차 리타이어: 사고면 미끄러지며 돌고, 고장이면 연기 내며 도로 옆에 선다
      if (run && v === me && c.status === 'dnf' && !me.crashed) {
        me.crashed = true;
        crashQ.push({ v: me, at: performance.now() + crashDelay(durationMs), kind: c.retireReason === 'crash' || c.retireReason === 'collision' ? c.retireReason : 'mech', fatal: true });
      }
      if (c.status !== 'dnf') v.crashed = false;
      v.visible = c.status !== 'dnf' || keep || (v === me && me.crashed) || crashQ.some((q) => q.v === v);
      v.drsLap = !!(state.lap > 0 && state.drs && c.lapFx && c.lapFx.drs); // 이번 랩: 앞차 1초 안이라 DRS 구간에서 뒷날개를 연다
      let target;
      if (!started) {
        // 출발 대기: 그리드 순서대로 두 줄
        target = (meCar.position - c.position) * GRID_GAP;
        v.offset = c.position % 2 ? -0.3 : 0.3;
      } else {
        target = meCar.totalTime - c.totalTime;
        // 한 바퀴 넘게 차이 나면 (랩 다운) 가까운 쪽으로. 달리는 중에는 지금 자리에서 가까운 쪽 (반 바퀴 근처 차가 앞뒤로 튀지 않게)
        const ref = run && v.visible && v !== me ? v.rel : 0;
        target -= Math.round((target - ref) / lapTime) * lapTime;
      }
      if (crashQ.some((q) => q.v === v && v !== me)) target = v.rel; // 곧 부딪힐 차는 지금 자리 그대로 달리다가
      targets.set(v, target);
    }
    // 내 차가 이번 랩에 피트인: 다른 차들이 한꺼번에 멀어지는 만큼(피트 손실)을 피트 장면으로 보여 준다
    let loss = 0;
    if (run && meCar && meCar.pittedThisLap && meCar.status !== 'dnf') {
      // 같은 랩에 함께 피트인한 차는 빼고 잰다 (비가 그쳐 다 같이 슬릭으로 바꿀 때 손실이 0으로 보여 피트 장면이 생략되던 문제)
      const pitIds = new Set(state.cars.filter((c) => c.pittedThisLap).map((c) => c.driverId));
      const others = [...targets].filter(([v]) => v !== me && v.visible);
      const stayed = others.filter(([v]) => !pitIds.has(v.id));
      const diffs = (stayed.length ? stayed : others).map(([v, t]) => t - v.rel).sort((a, b) => a - b);
      const med = diffs.length ? diffs[Math.floor(diffs.length / 2)] : 0;
      // 새 타이어가 훨씬 빨라 손실이 거의 없어도 피트 장면은 꼭 보여 준다
      loss = Math.max(0.05, med);
    }
    const placed = [];
    const animDur = loss > 0 ? clamp(durationMs * 4.6, 2400, 6500) : durationMs;
    const sideOf = new Map(state.cars.map((c) => [c.driverId, c]));
    for (const [v, t] of targets) {
      const target = v === me ? 0 : t - loss;
      const sc0 = sideOf.get(v.id);
      if (run && v.visible && v !== me && sc0 && sc0.pittedThisLap) {
        // 다른 차 피트인: 지금 자리에서 도로 오른쪽 밖(피트 입구)으로 빠지며 사라지고, 새 자리의 피트 출구에서 나타나 합류한다
        v.pitGo = { t0: performance.now(), dur: animDur, oldRel: v.rel, newRel: target, out: false, x0: v.offset };
        v.from = v.to = v.rel;
        v.passCar = null; v.planned = false; v.yieldTo = null;
        continue;
      }
      if (run && v.visible && Math.abs(target - v.rel) <= JUMP) {
        v.from = v.rel;
        v.to = target;
      } else {
        v.rel = v.from = v.to = target;
        v.passCar = null;
        v.planned = false;
        if (run && v.visible && v !== me) placed.push(v);
      }
    }
    // 한꺼번에 옮긴 차(피트·랩 다운 차)가 다른 차 바로 위에 떨어지지 않게 빈 줄로
    for (const v of placed) {
      const z = camZ + v.rel * GAP_TO_Z;
      const hit = (x) => [...cars.values()].some((o) => o !== v && o.visible && Math.abs(o.z - z) < CAR_LEN * 1.4 && Math.abs(o.offset - x) < CAR_SIDE);
      if (!hit(v.offset)) continue;
      const free = [0, -0.6, 0.6, -0.3, 0.3, -LANE_MAX, LANE_MAX].find((x) => !hit(x));
      if (free !== undefined) { v.offset = free; v.vx = 0; }
    }
    if (run) planPasses();
    if (loss > 0) startPit(meCar, loss, animDur);
    if (run) anim = { t0: performance.now(), dur: animDur };
    else {
      // 바로 옮길 때는 그림 자리도 바로 (출발 대기·건너뛰기)
      anim = null;
      for (const v of cars.values()) { v.tz = v.z = camZ + v.rel * GAP_TO_Z; v.lag = 0; v.alpha = 1; v.pitGo = null; }
      if (!started) makeGrid();
    }
    // 알림: 추월·피트·세이프티카
    if (run && meCar) {
      if (lastPos !== null && meCar.position !== lastPos && meCar.status !== 'dnf') {
        showToast(meCar.position < lastPos ? `추월! P${lastPos} → P${meCar.position}` : `추월당함 P${lastPos} → P${meCar.position}`);
      }
      if (meCar.pittedThisLap && !pit) {
        const t = world.tyres.compounds[meCar.tyre];
        showToast(`피트인 · ${t ? t.name : ''} 타이어`);
      }
      if (flagNow !== flagOn && FLAG_TOAST[flagNow]) showToast(FLAG_TOAST[flagNow]);
      else if (!flagNow && flagOn && flagOn !== 'yellow') showToast(flagOn === 'red' ? '재출발!' : '그린 플래그 · 다시 레이스');
    }
    // 작은 사고 (5단계-38): 혼자 사고(incident)와 충돌에서 살아남은 차의 손상. 내 차는 늘, 다른 차는 보일 때만
    if (run) {
      const at = performance.now() + crashDelay(durationMs);
      for (const e of state.events) {
        if (e.lap !== state.lap) continue;
        const hits = e.type === 'incident' ? [[e.driverId, e.kind, null]]
          : e.type === 'collision' ? [e.driverId, e.otherId].filter((id) => !e.out.includes(id)).map((id) => [id, (e.damage && e.damage[id]) || 'touch', id === e.driverId ? e.otherId : e.driverId]) : [];
        for (const [id, kind, otherId] of hits) {
          const v = cars.get(id);
          if (!v || !v.visible || (v !== me && !inSight(v))) continue;
          const sc0 = sideOf.get(id);
          const text = e.type === 'collision' && id === e.driverId && e.penalty ? `충돌! ${e.penalty}초 페널티` : null;
          // 이번 랩에 피트인하는 차는 피트로 빠지기 전에 바로 보여 준다 (펑크·앞날개로 기어 들어오는 모습)
          crashQ.push({ v, at: sc0 && sc0.pittedThisLap ? performance.now() + 150 : at, kind, minor: true, otherId, text });
        }
      }
    }
    // 손상 상태: 계산 결과로 맞춘다 (피트에서 고치면 피트 장면이 끝날 때 지운다)
    for (const c of state.cars) {
      const v = cars.get(c.driverId);
      if (!v) continue;
      const wing = !!(c.damage && c.damage.wing), flat = !!(c.damage && c.damage.puncture);
      if (c.pittedThisLap && run) continue; // 이번 랩 피트: 들어가는 모습까지는 그대로
      if (crashQ.some((q) => q.v === v && q.minor)) continue;
      v.dmg = wing ? 'wing' : null;
      if (!flat) v.flat = 0;
      else if (!v.flat) v.flat = v.offset >= 0 ? 1 : -1;
    }
    wrecks = wrecks.filter((w) => state.lap - w.born <= 6 && w.z > me.z - CAM_BACK * 3);
    // 선두 차와 세이프티카: 나오면 피트 출구 쪽에서 들어와 선두 앞에 서고, 들어갈 때는 오른쪽으로 빠지며 사라진다
    const lead = state.cars.filter((c) => c.status !== 'dnf').sort((a, b) => a.position - b.position)[0];
    leaderV = lead ? cars.get(lead.driverId) : null;
    if (sc && started && (!safety || safety.leaving)) {
      const base = leaderV ? leaderV.z : camZ;
      safety = { sc: true, visible: true, z: Math.max(base + SEG * 14, safety ? safety.z : 0), offset: 1.3, alpha: 0, leaving: false, t: 0, brake: false };
    }
    if (!sc && safety && !safety.leaving) safety.leaving = true;
    if (!run && !sc) safety = null;
    // 체커기: 레이스가 끝나면 (내 차가 완주했을 때)
    if (state.finished && meCar && meCar.status !== 'dnf' && !flag) {
      flag = { t0: performance.now(), pos: meCar.position };
    }
    scOn = sc;
    drsRace = !!state.drs && state.lap > 0 && !state.finished;
    flagOn = flagNow;
    lastPos = meCar ? meCar.position : null;
    lastLap = state.lap;
    const wx = weatherNow(world, state);
    wetTarget = wx.wetness / 100;
    rainTarget = state.finished ? rainTarget : wx.rain >= 2 ? 1 : wx.rain >= 1 ? 0.55 : 0;
    if (!run) { wet = wetTarget; rainK = rainTarget; }
    // 비 알림 (비가 오기 시작·강해짐·약해짐·그침)
    if (run && lastRain !== null && wx.rain !== lastRain) {
      showToast(lastRain === 0 ? '🌧 비가 내리기 시작해요' : wx.rain === 0 ? '비가 그쳤어요' : wx.rain > lastRain ? '🌧 비가 강해졌어요' : '비가 약해졌어요');
    }
    lastRain = wx.rain;
    // 순위·간격·타이어 글
    const rows = getLiveStandings(state);
    const i = rows.findIndex((r) => r.car.driverId === me.id);
    if (i >= 0) {
      const row = rows[i];
      posText.textContent = `P${row.car.position}`;
      const next = rows[i + 1];
      aheadText.textContent = i === 0 ? 'LEADER' : started && row.interval !== null ? `▲ ${row.interval.toFixed(1)}` : '';
      behindText.textContent = next && next.interval !== null && started ? `▼ ${next.interval.toFixed(1)}` : '';
      aheadText.title = '앞차와 간격 (초)';
      behindText.title = '뒤차와 간격 (초)';
      const t = world.tyres.compounds[row.car.tyre];
      tyreRing.textContent = t ? t.short : '?';
      tyreRing.style.borderColor = t ? t.color : '#888';
      tyreText.textContent = `L${row.car.tyreLaps} · ${Math.round(row.car.wear)}%`;
      tyreText.title = `${t ? t.name : ''} ${row.car.tyreLaps}랩째 · 마모 ${Math.round(row.car.wear)}%`;
      wearFill.style.width = `${Math.min(100, Math.round(row.car.wear))}%`;
      wearFill.style.background = row.car.wear >= 70 ? '#ff6b5e' : row.car.wear >= 50 ? '#ffd43b' : '#3ddc97';
    }
    scText.style.display = flagNow ? '' : 'none';
    if (flagNow) {
      scText.textContent = FLAG_CHIP[flagNow];
      scText.title = FLAG_NAME[flagNow];
      scText.className = `ob-sc num ob-flag-${flagNow}`;
    }
    wake();
  }

  /** 내 차 피트 장면 준비: 속도 계획, 피트 레인 자리(입구·벽·박스·출구), 팀 차고 줄 */
  function startPit(meCar, loss, dur) {
    const comp = world.tyres.compounds;
    const stop = meCar.pitStops[meCar.pitStops.length - 1];
    const t = comp[meCar.tyre], old = stop && comp[stop.from];
    const prof = pitProfile(Math.max(speed, MAX * 0.6), dur);
    const z0 = me.z;
    pit = {
      t0: performance.now(), dur, loss, prof, z0, o0: me.offset, p: 0, phase: '', c0: camZ - me.z,
      tyre: t ? t.name : '', newColor: t ? t.color : '#ddd', oldColor: old ? old.color : '#999',
      service: stop && stop.service ? stop.service : null,
      repair: stop && stop.repair ? stop.repair : testRepair,
    };
    const zAt = (p) => z0 + prof.D(p);
    const L = { e0: z0 + SEG, w0: zAt(PP.lane), w1: zAt(PP.exit), x1: zAt(1) + SEG * 4, boxZ: zAt(PP.stop), garages: [] };
    world.teams.forEach((tm, k) => {
      const zc = L.boxZ + CAR_LEN * 0.35 + (k - myTeamIdx) * GARAGE_LEN;
      if (k === myTeamIdx || (zc - GARAGE_LEN / 2 > L.w0 + SEG && zc + GARAGE_LEN / 2 < L.w1 - SEG)) {
        L.garages.push({ zc, color: tm.color, color2: tm.color2 || '#ddd', mine: k === myTeamIdx });
      }
    });
    pitLane = L;
  }

  /** 출발 대기: 차마다 그리드 칸(앞 막대 + 양옆 짧은 줄), 맨 앞 출발선, 그 위 신호등 */
  function makeGrid() {
    const vis = [...cars.values()].filter((v) => v.visible);
    if (!vis.length) return;
    const front = Math.max(...vis.map((v) => v.z));
    const back = Math.min(...vis.map((v) => v.z));
    const decals = [];
    for (const v of vis) {
      decals.push({ z: v.z + CAR_LEN * 0.85, len: SEG * 0.18, x: v.offset, w: 0.22 });
      decals.push({ z: v.z - CAR_LEN * 0.05, len: CAR_LEN * 0.9, x: v.offset - 0.21, w: 0.018 });
      decals.push({ z: v.z - CAR_LEN * 0.05, len: CAR_LEN * 0.9, x: v.offset + 0.21, w: 0.018 });
    }
    const startZ = front + CAR_LEN * 1.8;
    decals.push({ z: startZ, len: SEG * 0.3, x: 0, w: 1, color: '#f4f4f4' });
    grid = { decals, startZ, back, min: back - CAR_LEN, max: startZ + SEG };
    camBlend = 0;
  }

  /**
   * 이번 랩 계산 결과로 앞뒤가 바뀌는 차끼리 미리 추월 쪽을 정한다.
   * 뒤차가 가까워지기 전부터 옆으로 비켜 가서, 막혔다가 갑자기 건너뛰는 모습이 안 나오게 한다 (보기용)
   */
  function planPasses() {
    const vis = [...cars.values()].filter((v) => v.visible && !v.pitGo);
    for (const v of vis) v.yieldTo = null;
    for (const r of vis) {
      if (pit && r === me) continue;
      let best = null;
      for (const o of vis) {
        if (o === r || (pit && o === me)) continue;
        // 지금은 뒤(또는 거의 나란히)인데 이번 랩 끝에는 앞
        if (r.rel < o.rel + 0.02 && r.to > o.to && Math.abs(o.rel) < 7 && (!best || o.rel - r.rel < best.rel - r.rel)) best = o;
      }
      if (!best) continue;
      const side = best.offset > 0.08 ? -1 : best.offset < -0.08 ? 1 : r.offset <= best.offset ? -1 : 1;
      r.passCar = best;
      r.passSide = side;
      r.planned = true;
      best.yieldTo = r;
    }
  }

  /** 피트 장면 끝: 기준점을 내 차로 옮긴다 (다른 차들은 그대로 보인다) */
  function finishPit() {
    if (!pit) return;
    // 내 차는 지금 자리에 그대로 두고, 기준점(camZ)을 내 차로 옮긴 만큼 다른 차들의 간격을 고친다.
    // (장면이 덜 끝났을 때 마무리해도 화면이 뒤로 감기지 않는다)
    const shift = (camZ - me.z) / GAP_TO_Z;
    camZ = me.z;
    for (const v of cars.values()) {
      if (v === me) continue;
      v.rel += shift; v.from += shift; v.to += shift;
    }
    me.tz = me.z;
    me.dmg = null; me.flat = 0;
    pit = null;
  }

  /** 다른 차 피트 움직임 끝: 새 자리에서 도로 안으로 */
  function endPitGo(v) {
    v.rel = v.from = v.to = v.pitGo.newRel;
    if (Math.abs(v.offset) > LANE_MAX) {
      // 아직 도로 밖이면 빈 줄로 넣는다
      const z = camZ + v.rel * GAP_TO_Z;
      const busy = (x) => [...cars.values()].some((o) => o !== v && o.visible && !o.pitGo && Math.abs(o.z - z) < CAR_LEN * 1.5 && Math.abs(o.offset - x) < CAR_SIDE + 0.02);
      v.offset = [LANE_MAX - 0.05, 0.3, -0.2, -0.6].find((x) => !busy(x)) ?? LANE_MAX - 0.05;
    }
    v.offset = clampLane(v.offset);
    v.vx = 0; v.alpha = 1; v.pitGo = null;
    v.dmg = null; v.flat = 0;
  }
  /** 다른 차 피트 움직임 (그림용): 오른쪽 밖으로 빠지며 느려지고 흐려진다 → 새 자리 피트 출구에서 흐리게 나타나 가속하며 합류 */
  function movePitGo(v, now, dt) {
    const g = v.pitGo;
    const q = clamp((now - g.t0) / g.dur, 0, 1);
    const prevO = v.offset;
    const side = scene.wall ? 1.02 : PIT_SIDE; // 시가지는 연석 바로 밖이 벽이라 연석 위로
    if (q < PIT_OUT) {
      v.rel = g.oldRel - 0.5 * smooth(0, PIT_OUT, q);
      v.offset = g.x0 + (side - g.x0) * smooth(0, PIT_OUT * 0.6, q);
      v.alpha = 1 - smooth(PIT_OUT * 0.45, PIT_OUT, q);
      v.brake = true;
    } else {
      if (!g.out) { g.out = true; v.lag = 0; }
      v.rel = g.newRel - 0.4 * (1 - smooth(PIT_OUT, 1, q));
      // 합류: 도로 오른쪽 줄이 비어 있을 때만 들어온다 (차가 있으면 옆에서 기다린다, 최대 1.5초)
      const z = camZ + v.rel * GAP_TO_Z;
      const busy = (x) => [...cars.values()].some((o) => o !== v && o.visible && !o.pitGo && Math.abs(o.z - z) < CAR_LEN * 1.5 && Math.abs(o.offset - x) < CAR_SIDE + 0.02);
      if (g.lane === undefined && q >= 0.7) g.lane = [LANE_MAX - 0.05, 0.3, -0.2].find((x) => !busy(x));
      if (q >= 0.7 && g.lane === undefined) {
        g.wait = (g.wait || 0) + dt;
        if (g.wait < 1.5) g.t0 += dt * 1000; // 기다리는 동안 시간을 멈춘다
        else g.lane = LANE_MAX - 0.05;
      }
      const lane = g.lane === undefined ? LANE_MAX - 0.05 : g.lane;
      v.offset = side + (lane - side) * smooth(0.72, 1, q);
      v.alpha = smooth(PIT_OUT, PIT_OUT + 0.25, q);
      v.brake = false;
    }
    v.from = v.to = v.rel;
    v.vx = dt > 0 ? (v.offset - prevO) / dt : 0;
    if (q >= 1) endPitGo(v);
  }

  /** 피트 장면이 끝날 때까지 남은 시간 (레이스 화면이 다음 랩을 그만큼 기다린다) */
  function holdMs() {
    return pit ? Math.max(0, pit.t0 + pit.dur - performance.now()) : 0;
  }

  // ---------- 움직임 (그림용) ----------
  const list = () => [...cars.values()].filter((c) => c.visible && !c.pitGo);
  function carAhead(r, range, all) {
    let best = null;
    let bestG = range;
    for (const o of all) {
      if (o === r) continue;
      const gz = o.z - r.z;
      if (gz > 0 && gz < bestG && Math.abs(o.offset - r.offset) < CAR_SIDE) { best = o; bestG = gz; }
    }
    return best;
  }
  function laneFree(r, x, all) {
    if (Math.abs(x) > LANE_MAX + 1e-6) return false;
    return all.every((o) => {
      if (o === r) return true;
      const gz = o.z - r.z;
      return gz < -CAR_LEN * 1.2 || gz > SEG * 5 || Math.abs(o.offset - x) >= CAR_SIDE;
    });
  }

  function update(dt, now) {
    // 1) 계산 결과 간격으로 천천히 옮겨 가기
    const k = anim ? clamp((now - anim.t0) / anim.dur, 0, 1) : 1;
    for (const c of cars.values()) {
      c.prevRel = c.rel;
      if (anim) c.rel = c.from + (c.to - c.from) * ease(k);
      c.rv = dt > 0 ? (c.rel - c.prevRel) / dt : 0;
    }
    if (anim && k >= 1) anim = null;
    // 2) 화면 속 속도 (커브 앞에서 줄고, 세이프티카 때 느리다, 출발 전엔 서 있다)
    const want = drive ? drive.want(camZ, speed, targetSpeed(camZ), MAX) : !started ? 0 : targetSpeed(camZ) * (FLAG_SLOW[flagOn] || 1);
    const slowing = want < speed - MAX * 0.02;
    speed += (want > speed ? MAX * 0.32 : -MAX * 1.3) * dt;
    if (slowing && speed < want) speed = want;
    if (!slowing && speed > want) speed = want;
    if (meSpin) {
      // 스핀: 거의 멈췄다가 다시 가속
      const t = (now - meSpin.t0) / 1000;
      if (t < 1.3) speed = meSpin.v0 * Math.exp(-t / 0.35);
    } else if (me.flat && !pit && speed > MAX * 0.4) speed = Math.max(MAX * 0.4, speed - MAX * 0.8 * dt); // 펑크: 천천히 기어간다
    if (meCrash) {
      // 내 차 리타이어: 사고는 빨리, 고장은 천천히 멈춘다
      const t = (now - meCrash.t0) / 1000;
      speed = meCrash.v0 * Math.exp(-t / (meCrash.kind === 'mech' ? 1.1 : 0.45));
      if (speed < MAX * 0.01) speed = 0;
    }
    updateCrash(dt, now);
    camZ += speed * dt;
    const all = list();
    mySpeed = speed;
    if (pit) {
      // 피트 장면: 내 차는 피트 레인 속도 계획대로 가고, 다른 차들은 내가 잃는 시간만큼 앞서 나간다
      const p = clamp((now - pit.t0) / pit.dur, 0, 1);
      const phase = p < PP.lane ? 'in' : p < PP.stop ? 'lane' : p < PP.go ? 'stop' : p < PP.exit ? 'go' : 'out';
      if (phase !== pit.phase) {
        pit.phase = phase;
        showToast({
          in: '피트인 · 피트 레인으로',
          lane: `피트 레인 · 제한 속도 ${PIT_KMH}km/h`,
          stop: `정비 중 · ${pit.repair === 'wing' ? '앞날개 교체 + ' : ''}새 ${pit.tyre}${pit.service ? ` · ${pit.service.toFixed(1)}초` : ''}`,
          go: '정비 끝 · 출발!',
          out: '피트 아웃 · 코스로',
        }[phase]);
      }
      const pr = pit.prof;
      const z = pit.z0 + pr.D(p);
      camZ = z + pit.c0 + pit.loss * pr.G(p) * GAP_TO_Z;
      speed = mySpeed = pr.v(p);
      const o = pitOffset(p, pit.o0);
      me.vx = dt > 0 ? (o - me.offset) / dt : 0;
      me.offset = o;
      me.z = z;
      me.pitBrake = (p > 0.02 && p < PP.lane) || (p > PP.brake && p < PP.go);
      pit.p = p;
      if (p >= 1) finishPit();
    }
    for (const c of all) c.tz = camZ + c.rel * GAP_TO_Z + (c !== me ? outRun : 0);
    if (pit) me.tz = me.z;
    // 피트로 빠지거나 나오는 다른 차: 다른 차들과 부딪힘 계산은 하지 않는다 (도로 밖 피트 길)
    for (const c of cars.values()) {
      if (!c.visible || !c.pitGo) continue;
      movePitGo(c, now, dt);
      c.tz = c.z = camZ + c.rel * GAP_TO_Z;
      if (!c.pitGo) { c.lag = 0; }
    }
    // 3) 옆으로 어디로 갈지 (추월 줄 지키기, 차 있는 쪽으로 꺾지 않기)
    for (const r of all) {
      if (r === me && pit) continue; // 피트 장면의 내 차는 위에서 정한 자리
      if (r === me && meCrash) { me.vx = dt > 0 ? (meCrash.x - me.offset) / dt : 0; me.offset = meCrash.x; continue; } // 사고·고장: 도로 밖으로
      if (r === me && meSpin) { me.vx = dt > 0 ? (meSpin.x - me.offset) / dt : 0; me.offset = meSpin.x; continue; } // 스핀
      if (r !== me && r.spin) { r.vx = 0; r.offset = r.spinX ?? r.offset; continue; }
      const line = clampLane(clamp(lineAhead(r.z) * 0.07, -0.4, 0.4) + r.bias);
      let tx = !started ? r.offset : line;
      if (drive && r === me) tx = clamp(line + drive.wide(), -1.25, 1.25); // 직접 달리기: 늦게 브레이크하면 바깥으로 밀린다
      if (r.passCar) {
        const pc = r.passCar;
        const ahead = pc.z - r.z;
        let x2 = clampLane(pc.offset + r.passSide * (CAR_SIDE + 0.14));
        // 정한 쪽이 벽이라 자리가 없으면 반대쪽으로
        if (r.planned && Math.abs(x2 - pc.offset) < CAR_SIDE - 0.01) {
          r.passSide = -r.passSide;
          x2 = clampLane(pc.offset + r.passSide * (CAR_SIDE + 0.14));
        }
        const far = r.planned ? SEG * 120 : SEG * 16;
        if (!pc.visible || ahead < -CAR_LEN * 1.3 || ahead > far || Math.abs(x2 - pc.offset) < CAR_SIDE - 0.01) { r.passCar = null; r.planned = false; }
        else tx = x2;
      }
      // 추월당하는 차는 반대쪽으로 살짝 비켜 준다
      const by = r.yieldTo;
      if (by && by.passCar === r && Math.abs(by.z - r.z) < SEG * 12) tx = clampLane(tx - by.passSide * 0.16);
      else if (by && by.passCar !== r) r.yieldTo = null;
      if (!r.passCar && started) {
        const a = carAhead(r, SEG * 14, all);
        if (a && (r.rv > a.rv + 0.01 || r.lag > 0.02)) {
          const sides = r.offset <= a.offset ? [-1, 1] : [1, -1];
          for (const sd of sides) {
            const x = clampLane(a.offset + sd * (CAR_SIDE + 0.12));
            if (Math.abs(x - a.offset) >= CAR_SIDE - 0.01 && laneFree(r, x, all)) { r.passCar = a; r.passSide = sd; tx = x; break; }
          }
        }
      }
      const blocked = all.some((o) => {
        if (o === r) return false;
        if (Math.abs(o.z - r.z) > CAR_LEN * 1.3) return false;
        const lo = Math.min(r.offset, tx), hi = Math.max(r.offset, tx);
        return o.offset > lo - CAR_SIDE && o.offset < hi + CAR_SIDE && Math.abs(o.offset - r.offset) >= CAR_SIDE * 0.98;
      });
      if (blocked) tx = r.offset;
      const lim = r.planned ? PASS_SPEED : 0.7;
      const wantV = clamp((tx - r.offset) * 1.8, -lim, lim);
      r.vx += (wantV - r.vx) * Math.min(1, dt * 3.5);
      r.offset = r === me && r.offset > LANE_MAX ? clamp(r.offset + r.vx * dt, -LANE_MAX, PIT.fast) : clampLane(r.offset + r.vx * dt);
    }
    // 4) 나란히면 옆으로 벌리기
    for (let it = 0; it < 3; it++) {
      for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
        const A = all[i], B = all[j];
        if ((A === me || B === me) && (pit || meCrash || meSpin || me.offset > LANE_MAX)) continue;
        if (A.spin || B.spin) continue; // 스핀하는 차는 따로 (5단계-38) // 피트 레인·사고 난 내 차는 따로
        const dxo = B.offset - A.offset;
        // 갈 자리(tz)뿐 아니라 지금 그려진 자리(z)가 겹쳐도 벌린다 (막혀 늦게 따라오는 차가 옆 차와 겹치지 않게)
        if ((Math.abs(B.tz - A.tz) >= CAR_LEN * 0.6 && Math.abs(B.z - A.z) >= CAR_LEN * 0.8) || Math.abs(dxo) >= CAR_SIDE) continue;
        const sg = dxo === 0 ? (A.bias < B.bias ? 1 : -1) : Math.sign(dxo);
        // 차 폭(0.38)보다 넓게 떨어져 있으면 천천히 벌리고, 더 가까우면 바로 벌린다 (옆으로 툭 튀지 않게)
        const need = Math.abs(dxo) < 0.44 ? (CAR_SIDE - Math.abs(dxo)) / 2 : Math.min((CAR_SIDE - Math.abs(dxo)) / 2, dt * 0.5);
        A.offset = clampLane(A.offset - sg * need);
        B.offset = clampLane(B.offset + sg * need);
        if (Math.abs(dxo) < 0.44 && Math.abs(B.offset - A.offset) < CAR_SIDE) {
          if (Math.abs(A.offset) >= LANE_MAX - 1e-6) B.offset = clampLane(A.offset + sg * CAR_SIDE);
          else A.offset = clampLane(B.offset - sg * CAR_SIDE);
        }
      }
    }
    // 부딪힌 상대 차: 잠깐 휘청인다
    for (const r of all) {
      if (!r.wobble) continue;
      const t = (now - r.wobble) / 1000;
      if (t > 0.9) { r.wobble = 0; continue; }
      r.offset = clampLane(r.offset + Math.sin(t * 22) * 0.6 * (1 - t / 0.9) * dt * 3);
    }
    // 5) 앞뒤: 같은 줄의 앞차를 뚫고 지나가지 않게 (지난 화면에서 앞에 있던 차가 먼저 자리를 잡는다)
    all.sort((a, b) => b.z - a.z);
    const placed = [];
    for (const r of all) {
      if (r === me && pit) { r.z = r.tz; r.lag = 0; r.brake = me.pitBrake; placed.push(r); continue; }
      let z = r.tz;
      // 역주행 금지: 세이프티카 등으로 간격이 갑자기 줄면 목표 자리가 뒤로 가는데, 차는 뒤로 가지 않고 천천히(내 속도의 MIN_FWD배 이상) 달리며
      // 내가 따라잡게 한다. 목표와 너무 벌어지거나 화면 밖이면 그 자리로 옮긴다
      if (started && r !== me && !r.pitGo && r.visible) {
        const minZ = r.z + Math.max(speed * MIN_FWD, MAX * 0.08) * dt;
        const inSight = r.z - me.z > -CAM_BACK && r.z - me.z < SEG * DRAW;
        if (z < minZ && inSight && r.z - z < SNAP_BACK * GAP_TO_Z) z = minZ;
      }
      let blocker = null;
      for (const p of placed) {
        // 앞차 바로 뒤에 붙는 경우만 (앞차가 한꺼번에 뒤로 옮겨졌거나 이미 한참 앞이면 막지 않는다)
        if (Math.abs(p.offset - r.offset) < CAR_SIDE && z > p.z - CAR_LEN && r.tz < p.z + MAX_LAG * 3 * GAP_TO_Z && r.z < p.z) { z = Math.min(z, p.z - CAR_LEN); blocker = p; }
      }
      // 막혔다 풀린 차는 한 번에 건너뛰지 않고 빠르게 따라붙는다
      if (r.lag > 0.02 && started && !pit) z = Math.min(z, r.z + (speed + MAX * 0.9) * dt); // 내 피트 장면 중에는 다른 차들이 빠르게 앞서 나가야 한다
      r.lag = (r.tz - z) / GAP_TO_Z;
      const inView = r.z - me.z > -CAM_BACK * 2 && r.z - me.z < SEG * DRAW;
      // 너무 오래 막히면 옆으로 비켜 나간다 (앞차를 뚫고 지나가거나 순간이동하지 않게)
      if (r.lag > 0.3 && blocker && inView) {
        // 비켜 갈 줄에 다른 차(세 대 나란히)가 있으면 그쪽으로 가지 않는다
        const sideFree = (x) => !all.some((o) => o !== r && o !== blocker && Math.abs(o.z - r.z) < CAR_LEN * 1.2 && Math.abs(o.offset - x) < CAR_SIDE);
        const sides = [1, -1].filter((sd) => Math.abs(blocker.offset + sd * (CAR_SIDE + 0.03)) <= LANE_MAX && sideFree(blocker.offset + sd * (CAR_SIDE + 0.03))).sort((x, y) => Math.abs(blocker.offset + x * (CAR_SIDE + 0.03) - r.offset) - Math.abs(blocker.offset + y * (CAR_SIDE + 0.03) - r.offset));
        if (sides.length) {
          const x = blocker.offset + sides[0] * (CAR_SIDE + 0.03);
          r.offset += clamp(x - r.offset, -dt * (r.lag > MAX_LAG ? 4 : 2), dt * (r.lag > MAX_LAG ? 4 : 2)); r.vx = 0;
          r.passCar = blocker; r.passSide = sides[0]; r.planned = true;
        }
      }
      if (r.lag > MAX_LAG * (inView ? 3 : 1)) { z = r.tz; r.lag = 0; if (inView) stats.jumps++; }
      if (r.lag > 0.02 && inView) stats.held++;
      r.z = z;
      r.brake = r.lag > 0.01 || (started && curveAhead(r.z, 1, 10) > 2.2 && Math.abs(segAt(r.z).curve) < 1.5) || (!started);
      if (drive && r === me) r.brake = drive.braking();
      placed.push(r);
    }
    // 5-1) 마지막 확인: 그래도 두 차가 겹쳐 그려지면 (한 번에 옮겨진 차 등) 내 차가 아닌 쪽을 빈 줄로, 없으면 바로 뒤로
    if (started) {
      const ok = (v) => v.visible && !v.pitGo && !v.spin && !(v === me && (pit || meCrash || meSpin || me.offset > LANE_MAX));
      const pool = all.filter(ok);
      for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) {
        const A = pool[i], B = pool[j];
        if (Math.abs(A.z - B.z) >= CAR_LEN * 0.85 || Math.abs(A.offset - B.offset) >= CAR_W / ROAD + 0.02) continue;
        const mv = A === me ? B : B === me ? A : A.z < B.z ? A : B; // 뒤차(또는 내 차가 아닌 차)가 비킨다
        const st = mv === A ? B : A;
        const clear = (x) => Math.abs(x) <= LANE_MAX && !pool.some((o) => o !== mv && Math.abs(o.z - mv.z) < CAR_LEN * 0.9 && Math.abs(o.offset - x) < CAR_SIDE);
        const cand = [st.offset - CAR_SIDE, st.offset + CAR_SIDE].filter(clear).sort((x, y) => Math.abs(x - mv.offset) - Math.abs(y - mv.offset));
        if (cand.length) { mv.offset = cand[0]; mv.vx = 0; }
        else { mv.z = mv.z <= st.z ? st.z - CAR_LEN * 0.9 : st.z + CAR_LEN * 0.9; mv.lag = (mv.tz - mv.z) / GAP_TO_Z; }
        stats.fixes = (stats.fixes || 0) + 1;
      }
    }
    // 5-1) DRS: 이번 랩 앞차 1초 안이던 차는 DRS 구간에서 뒷날개를 연다 (피트·세이프티카 때는 닫힘)
    //      화면 속 한 바퀴는 실제 한 바퀴보다 훨씬 길어서(랩 하나에 화면 트랙의 약 5%만 달림) DRS 랩인데 구간을 못 지나는 일이 많다.
    //      그래서 이번 랩에 구간을 못 지났으면 랩 뒤쪽의 직선을 이번 랩 DRS 구간으로 삼아 실제처럼 랩마다 한 번은 연다 (구간 수만큼 길게)
    {
      const lapK = anim ? clamp((performance.now() - anim.t0) / anim.dur, 0, 1) : 1;
      const share = Math.min(0.4, 0.1 + 0.06 * drsZones.length);
      for (const c of cars.values()) {
        const ok = drsRace && !scOn && c.visible && c.drsLap && !c.pitGo && !(c === me && pit);
        if (c.drsKey !== lastLap) { c.drsKey = lastLap; c.drsUsed = false; c.drsFrom = null; }
        if (!ok) { c.drsOpen = false; continue; }
        const sg = segAt(c.z);
        let open = !!sg.drs;
        if (open) c.drsUsed = true;
        else if (!c.drsUsed && anim && lapK < 1) {
          const straight = Math.abs(sg.curve) < (lapK > 0.8 ? 2.5 : 1.2);
          if (c.drsFrom === null && lapK >= 0.4 && straight) c.drsFrom = lapK;
          if (c.drsFrom !== null) {
            open = straight && lapK < c.drsFrom + share;
            if (!open) c.drsUsed = true;
          }
        }
        c.drsOpen = open;
      }
    }
    {
      const zone = !!segAt(me.z).drs;
      const st = !started ? 'none' : !drsRace ? 'off' : me.drsOpen ? 'open' : me.drsLap && !pit ? 'armed' : zone ? 'zone' : 'ready';
      if (st !== drsShown) {
        drsShown = st;
        drsChip.textContent = { none: 'DRS', off: 'DRS 꺼짐', ready: 'DRS', zone: 'DRS 구간', armed: 'DRS 가능', open: 'DRS 열림' }[st];
        drsChip.className = `ob-chip ob-drs ob-drs-${st}`;
      }
    }
    // 5-2) 세이프티카: 선두 앞 차 두 대쯤에서 같이 달린다 (그 자리에 다른 차가 있으면 그 앞으로)
    if (safety) {
      const L = leaderV && leaderV.visible ? leaderV : null;
      let want = L ? L.z + CAR_LEN * 2.3 : safety.z + speed * dt;
      for (const o of [...all].sort((a, b) => a.z - b.z)) {
        if (o !== L && Math.abs(o.z - want) < CAR_LEN * 1.1 && Math.abs(o.offset - safety.offset) < CAR_SIDE) want = o.z + CAR_LEN * 1.2;
      }
      if (safety.leaving) {
        // 들어갈 때: 오른쪽으로 빠지며 느려지고 흐려진다
        safety.t += dt;
        safety.offset += (1.35 - safety.offset) * Math.min(1, dt * 1.6);
        safety.z += speed * dt * 0.7;
        safety.alpha = Math.max(0, 1 - safety.t / 1.6);
        if (safety.t > 1.6) safety = null;
      } else {
        safety.alpha = Math.min(1, safety.alpha + dt * 1.5);
        safety.offset += (0 - safety.offset) * Math.min(1, dt * 1.2);
        // 선두와 같은 속도로 가면서 자리를 맞춘다 (따라가기만 하면 한 대쯤 뒤처진다). 선두보다 뒤로 가지 않는다
        const vel = L && safety.lz !== undefined && dt > 0 ? (L.z - safety.lz) / dt : speed;
        safety.z += vel * dt + (want - safety.z) * Math.min(1, dt * 2.5);
        if (L) safety.z = Math.max(safety.z, L.z + CAR_LEN * 1.3);
      }
      if (safety) { safety.brake = speed < MAX * 0.5; safety.lz = L ? L.z : undefined; }
    }
    // 5-3) 비·노면: 계산 결과 쪽으로 천천히 (갑자기 바뀌지 않게)
    rainK += clamp(rainTarget - rainK, -dt * 0.5, dt * 0.5);
    wet += clamp(wetTarget - wet, -dt * 0.25, dt * 0.25);
    updateRain(dt);
    // 5-4) 뱅크·터널
    const ms = segAt(me.z);
    roll += (-Math.atan(ms.bank || 0) * 0.55 * camBlend - roll) * Math.min(1, dt * 4);
    tunK += ((segAt(me.z - CAM_BACK).tunnel ? 1 : 0) - tunK) * Math.min(1, dt * 5);
    // 6) 내 차 기울기·카메라·배경
    const curve = segAt(me.z).curve;
    steer += (curve * 0.09 + me.vx * 0.7 - steer) * Math.min(1, dt * 4);
    steer = clamp(steer, -1, 1);
    // 피트 장면에서는 카메라가 내 차를 바짝 따라간다 (옆으로 크게 움직여도 화면 밖으로 나가지 않게)
    const camWant = meCrash || meSpin ? me.offset * 0.85 : me.offset; // 사고 난 내 차는 화면 옆으로 밀려나 보이게
    camXs += (camWant - camXs) * Math.min(1, dt * (pit || Math.abs(camWant - camXs) > 0.6 ? 12 : 2.5));
    bgX += curve * (speed / MAX) * dt * 60;
    me.brake = drive ? drive.braking() : me.brake || slowing;
    updatePuffs(dt);
    speedText.textContent = String(Math.round((mySpeed / MAX) * KMH));
  }

  // 빗줄기: 위에서 떨어지며, 차가 앞으로 가니 화면 가운데(소실점)에서 바깥으로 퍼진다
  function updateRain(dt) {
    const want = Math.round(170 * rainK * (W > 700 ? 1.3 : 1));
    while (drops.length < want) drops.push({ x: rnd() * W, y: rnd() * H, v: 0.8 + rnd() * 0.6, l: 0.6 + rnd() * 0.8 });
    if (drops.length > want) drops.length = want;
    const sp = speed / MAX;
    for (const d of drops) {
      const fall = H * (1.1 + sp * 0.9) * d.v;
      const out = (d.x - W / 2) * (0.5 + sp * 1.6) * d.v;
      d.x += (out - steer * W * 0.25) * dt;
      d.y += (fall + Math.abs(d.y - CY * 0.6) * sp * 0.8) * dt;
      d.dx = out * 0.045 * d.l; d.dy = fall * 0.045 * d.l;
      if (d.y > H + 20 || d.x < -40 || d.x > W + 40) { d.x = W / 2 + (rnd() - 0.5) * W * 1.1; d.y = -rnd() * H * 0.3; }
    }
    // 카메라 물방울 (강한 비일수록 자주), 천천히 흐려진다
    if (rainK > 0.3 && rnd() < dt * 3 * rainK && lens.length < 10) lens.push({ x: rnd() * W, y: rnd() * H * 0.8, r: 4 + rnd() * 9, life: 0, max: 1.2 + rnd() * 1.5 });
    for (let j = lens.length - 1; j >= 0; j--) { lens[j].life += dt; lens[j].y += dt * 6; if (lens[j].life > lens[j].max) lens.splice(j, 1); }
  }

  function updatePuffs(dt) {
    const sp = speed / MAX;
    // 비 올 때는 덩어리를 크게 하는 대신 개수는 줄인다 (많이 그리면 느려진다). 최대 36개
    let chance = sp > 0.4 && puffs.length < 36 ? (0.25 + Math.abs(steer) * 1.2 + (me.brake ? 0.8 : 0) + wet * 0.8) * dt * 30 : 0;
    while (chance > 0) {
      if (rnd() < chance) {
        const side = rnd() < 0.5 ? -1 : 1;
        puffs.push({ x: side * 0.4, y: -0.02, vx: side * (0.08 + rnd() * 0.18) - steer * 0.15, vy: 0.02 + rnd() * 0.05 + wet * 0.06, life: 0, max: 0.7 + rnd() * 0.5 + wet * 0.5, r: 0.05 + rnd() * 0.04 + wet * 0.07 });
      }
      chance -= 1;
    }
    for (let j = puffs.length - 1; j >= 0; j--) {
      const p = puffs[j];
      p.life += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.r += dt * 0.12;
      if (p.life > p.max) puffs.splice(j, 1);
    }
  }

  // ---------- 그리기 ----------
  let W = 0, H = 0, DPR = 1, CY = 0, VY = 0;
  // 프레임 지연이 지속될 때만 내부 해상도를 내린다. HUD와 레이스 시간은 그대로 둔다.
  let pixelLimit = 2, slowFrames = 0, stableFrames = 0;
  function resize() {
    const w = node.clientWidth;
    if (!w || w === W) return;
    DPR = Math.min(pixelLimit, window.devicePixelRatio || 1);
    W = w;
    H = Math.round(clamp(W * (W < 600 ? 1 : 0.74), 260, Math.max(260, Math.min(760, window.innerHeight * 0.8))));
    miniBase = null;
    canvas.width = W * DPR;
    canvas.height = H * DPR;
    canvas.style.height = `${H}px`;
    VY = Math.min(H / 2, W * 0.31);
    CY = H * 0.86 - (CAM_DEPTH / CAM_BACK) * CAMH * VY;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'low';
  }

  function project(p, camX, camY, camZ) {
    p.cz = p.z - camZ;
    p.scale = CAM_DEPTH / p.cz;
    p.sx = Math.round(W / 2 + (p.scale * (p.x - camX) * W) / 2);
    p.sy = Math.round(CY - p.scale * (p.y - camY) * VY);
    p.sw = Math.round((p.scale * ROAD * W) / 2);
  }
  function quad(x1, y1, w1, x2, y2, w2, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x1 - w1, y1); ctx.lineTo(x2 - w2, y2); ctx.lineTo(x2 + w2, y2); ctx.lineTo(x1 + w1, y1);
    ctx.closePath(); ctx.fill();
  }

  let A = 1; // 지금 그리는 차의 불투명도 (피트로 빠지고 나오는 차)
  function drawCar(cx, by, cw, c) {
    const h = (cw * SPR_H) / SPR_W;
    if (cw < 14) { ctx.fillStyle = c.color; ctx.fillRect(cx - cw / 2, by - h * 0.6, cw, h * 0.6); return; }
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.beginPath(); ctx.ellipse(cx, by - h * 0.01, cw * 0.56, h * 0.06, 0, 0, Math.PI * 2); ctx.fill();
    // 젖은 노면: 차 아래로 팀 색이 흐릿하게 비친다
    if (wet > 0.2) {
      const rh = h * 0.7 * wet;
      ctx.fillStyle = c.color;
      ctx.globalAlpha = 0.22 * wet * A;
      ctx.fillRect(cx - cw * 0.36, by, cw * 0.72, rh * 0.45);
      ctx.globalAlpha = 0.1 * wet * A;
      ctx.fillRect(cx - cw * 0.3, by + rh * 0.45, cw * 0.6, rh * 0.55);
      ctx.globalAlpha = A;
    }
    const rear = art.rear(c, cw * DPR);
    ctx.drawImage(rear || carSprite(c.color, c.color2, c.me, c.brake, c.drsOpen), cx - cw / 2, by - h, cw, h);
    if (rear && c.drsOpen) {
      ctx.fillStyle = '#12151be6';
      ctx.fillRect(cx - cw*.316, by - h*.69, cw*.632, h*.047);
    }
    if (rear && c.brake) {
      const r = cw*.12;
      ctx.drawImage(blob('255,36,12', .6), cx-r, by-h*.19-r, r*2, r*2);
    }
    // 젖은 노면: 뒤 빨간 레인 라이트가 깜빡인다
    if (wet > 0.3 && Math.floor(performance.now() / 160 + (c.bias || 0) * 20) % 2 === 0) {
      const ly = by - h * (rear ? .19 : .43), r = Math.max(2, cw * 0.05) * 3;
      ctx.drawImage(blob('255,60,50', 0.3), cx - r, ly - r, r * 2, r * 2);
    }
  }
  // 돌아간 차 (스핀·사고): yaw = 위에서 본 회전 각도 (0이면 똑바로, π면 우리를 마주 본다).
  // 옆모습을 sin만큼, 끝면(뒷모습/앞모습)을 cos만큼 좁혀 겹치고, 먼 쪽 끝을 조금 올려 깊이를 낸다
  function drawCarYaw(cx, by, cw, c, yaw) {
    const cs = Math.cos(yaw), sn = Math.sin(yaw);
    if (Math.abs(sn) < 0.03 && cs > 0) { drawCar(cx, by, cw, c); return; }
    const h = (cw * SPR_H) / SPR_W;
    const L = cw * 1.75, sideH = (L * SIDE_H) / SIDE_W;
    const foot = cw * Math.abs(cs) + L * Math.abs(sn);
    if (cw < 14) { ctx.fillStyle = c.color; ctx.fillRect(cx - foot / 2, by - h * 0.6, foot, h * 0.6); return; }
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.beginPath(); ctx.ellipse(cx, by - h * 0.01, foot * 0.55, h * 0.07, 0, 0, Math.PI * 2); ctx.fill();
    const xFar = (cs >= 0 ? 1 : -1) * sn * L / 2; // 먼 쪽 끝 (cos>0이면 코, 아니면 꼬리)
    const lift = h * 0.2 * Math.abs(cs);
    const skew = Math.abs(xFar) > 1 ? clamp(-lift / xFar, -0.3, 0.3) : 0; // 거의 앞뒤로 설 때 그림이 크게 찌그러지지 않게
    ctx.save();
    ctx.translate(cx, by);
    ctx.transform(1, skew, 0, 1, 0, 0);
    ctx.save(); ctx.scale(sn, 1);
    ctx.drawImage(sideSprite(c.color, c.color2, c.me), -L / 2, -sideH, L, sideH);
    ctx.restore();
    const ew = cw * Math.abs(cs);
    if (ew > 1) ctx.drawImage(cs > 0 ? art.rear(c, cw * DPR) || carSprite(c.color, c.color2, c.me, c.brake, false) : frontSprite(c.color, c.color2, c.me), -xFar - ew / 2, -h, ew, h);
    ctx.restore();
  }
  // 물보라: 젖은 노면에서 뒷바퀴 뒤로 하얀 물안개 (빠를수록 크다)
  function drawSpray(cx, by, cw) {
    const h = (cw * SPR_H) / SPR_W, k = wet * Math.min(1, speed / (MAX * 0.5));
    if (k < 0.05 || cw < 10) return;
    ctx.globalAlpha = (0.12 + 0.3 * k) * A;
    ctx.imageSmoothingQuality = 'low'; // 번짐은 부드러운 그림이라 빠른 확대로 충분하다
    const img = blob('215,222,230');
    [[-0.34, -0.15, 0.42], [0.34, -0.15, 0.42], [0, -0.45, 0.6]].forEach(([ox, oy, rr]) => {
      const x = cx + ox * cw, y = by + oy * h, r = cw * rr * (0.6 + 0.7 * k);
      ctx.drawImage(img, x - r, y - r, r * 2, r * 2);
    });
    ctx.globalAlpha = A;
    ctx.imageSmoothingQuality = 'low';
  }
  function drawSprite(sp, x, y, scale, clip) {
    let px = scale * W / 2;
    if (sp.type === 'building') {
      const half = sp.w * px / 2;
      if (x + half < -W*.08 || x - half > W*1.08 || y - Math.max(sp.h*1.12, sp.w*1.62)*px > clip) return;
    }
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, W, clip); ctx.clip();
    if (art.building(ctx, sp, x, y, px, DPR) || drawSceneSprite(ctx, sp, x, y, px, scene)) {
      // 배경 테마 물건 (나무·건물·가로등·관중석)
    } else if (sp.type === 'ad') {
      let w = 1300 * px, h = 260 * px;
      ctx.fillStyle = sp.color; ctx.fillRect(x - w / 2, y - h, w, h);
      ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.fillRect(x - w * 0.35, y - h * 0.62, w * 0.7, h * 0.22);
    } else if (sp.type === 'board') {
      let bw = 380 * px, bh = 380 * px;
      ctx.fillStyle = '#666'; ctx.fillRect(x - bw * 0.05, y - bh * 1.6, bw * 0.1, bh * 1.6);
      ctx.fillStyle = '#fff'; ctx.fillRect(x - bw / 2, y - bh * 1.7, bw, bh);
      if (bw > 8) {
        ctx.fillStyle = '#111'; ctx.font = 'bold ' + Math.round(bh * 0.7) + 'px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(String(sp.num), x, y - bh * 0.92);
      }
    } else if (sp.type === 'billboard') {
      let w2 = 2600 * px, h2 = 1350 * px, lift = 700 * px;
      ctx.fillStyle = 'rgba(90,70,40,0.16)';
      ctx.beginPath(); ctx.ellipse(x + w2 * 0.08, y, w2 * 0.55, w2 * 0.06, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#4a4e55';
      ctx.fillRect(x - w2 * 0.33, y - lift - h2 * 0.2, w2 * 0.04, lift + h2 * 0.2);
      ctx.fillRect(x + w2 * 0.29, y - lift - h2 * 0.2, w2 * 0.04, lift + h2 * 0.2);
      let bx = x - w2 / 2, by2 = y - lift - h2;
      ctx.fillStyle = '#3b3f46'; ctx.fillRect(bx, by2, w2, h2);
      let inset = w2 * 0.035;
      let pal = [['#2f8a4e', '#f2c230'], ['#f4f1ea', '#f08c2a'], ['#2d3138', '#e2463c'], ['#2c6fb5', '#f4f1ea']][sp.style];
      ctx.fillStyle = pal[0]; ctx.fillRect(bx + inset, by2 + inset, w2 - inset * 2, h2 - inset * 2);
      ctx.save(); ctx.beginPath(); ctx.rect(bx + inset, by2 + inset, w2 - inset * 2, h2 - inset * 2); ctx.clip();
      ctx.fillStyle = pal[1];
      if (sp.style === 0) { ctx.beginPath(); ctx.ellipse(bx + w2 * 0.72, by2 + h2 * 0.95, w2 * 0.42, h2 * 0.6, 0, Math.PI, Math.PI * 2); ctx.fill(); }
      else if (sp.style === 1) { ctx.fillRect(bx + w2 * 0.12, by2 + h2 * 0.25, w2 * 0.4, h2 * 0.18); ctx.fillRect(bx + w2 * 0.45, by2 + h2 * 0.55, w2 * 0.42, h2 * 0.18); }
      else if (sp.style === 2) { ctx.fillRect(bx + w2 * 0.1, by2 + h2 * 0.2, w2 * 0.28, h2 * 0.22); }
      else { ctx.fillRect(bx + w2 * 0.1, by2 + h2 * 0.35, w2 * 0.8, h2 * 0.14); }
      ctx.restore();
    } else if (sp.type === 'drs') {
      // DRS 구간 시작 표지판: 기둥 + 흰 판에 "DRS"
      const pw2 = 110 * px, ph = 1500 * px, bw = 900 * px, bh = 520 * px;
      ctx.fillStyle = '#3d4148'; ctx.fillRect(x - pw2 / 2, y - ph, pw2, ph);
      ctx.fillStyle = '#f4f4f2'; ctx.fillRect(x - bw / 2, y - ph - bh, bw, bh);
      ctx.fillStyle = '#2f9e57'; ctx.fillRect(x - bw / 2, y - ph - bh, bw, bh * 0.18);
      if (bw > 14) {
        ctx.fillStyle = '#111'; ctx.font = `900 ${Math.round(bh * 0.55)}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('DRS', x, y - ph - bh * 0.42);
        ctx.textBaseline = 'alphabetic';
      }
    } else if (sp.type === 'sign') {
      let pw2 = 160 * px, ph = 2300 * px, sw2 = 1500 * px, sh = 800 * px;
      ctx.fillStyle = '#3d4148'; ctx.fillRect(x - pw2 / 2, y - ph, pw2, ph);
      ctx.fillStyle = '#2f8a4e'; ctx.fillRect(x - sw2 - pw2 * 0.2, y - ph, sw2, sh);
      ctx.strokeStyle = '#e8efe9'; ctx.lineWidth = Math.max(1, sh * 0.06);
      ctx.strokeRect(x - sw2 - pw2 * 0.2 + sh * 0.1, y - ph + sh * 0.1, sw2 - sh * 0.2, sh * 0.8);
    } else if (sp.type === 'gantry') {
      let half = ROAD * px * 1.32, gh = 2400 * px, gp = 170 * px, beam = 260 * px;
      ctx.fillStyle = '#5b6068';
      ctx.fillRect(x - half - gp / 2, y - gh, gp, gh);
      ctx.fillRect(x + half - gp / 2, y - gh, gp, gh);
      ctx.fillRect(x - half, y - gh, half * 2, beam);
      ctx.strokeStyle = '#5b6068'; ctx.lineWidth = Math.max(1, beam * 0.25);
      ctx.beginPath();
      for (let t2 = 0; t2 < 12; t2++) { let gx = x - half + half * 2 * t2 / 12; ctx.moveTo(gx, y - gh + beam); ctx.lineTo(gx + half / 6, y - gh + beam * 2); }
      ctx.stroke();
      ctx.fillRect(x - half, y - gh + beam * 1.9, half * 2, beam * 0.3);
      ctx.fillStyle = '#2f8a4e'; ctx.fillRect(x - half * 0.32, y - gh - beam * 0.2, half * 0.64, beam * 2.2);
      ctx.fillStyle = '#f4f1ea'; ctx.fillRect(x - half * 0.08, y - gh + beam * 0.25, half * 0.36, beam * 1.3);
    }
    ctx.restore();
  }

  // 물: 도로 옆(오른쪽 2, 왼쪽 1)을 물 색으로. 잔물결 줄
  function drawWater(s, light, f) {
    const col = fogged(scene.night ? (light ? '#14324a' : '#122d43') : light ? '#3f84b5' : '#3a7cab', f);
    for (const side of [-1, 1]) {
      if (!(s.water & (side > 0 ? 2 : 1))) continue;
      const e1 = s.p1.sx + side * s.p1.sw * 1.75, e2 = s.p2.sx + side * s.p2.sw * 1.75, far = side > 0 ? W + 10 : -10;
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.moveTo(e1, s.p1.sy); ctx.lineTo(e2, s.p2.sy); ctx.lineTo(far, s.p2.sy); ctx.lineTo(far, s.p1.sy); ctx.closePath(); ctx.fill();
      if (s.index % 4 === 0 && s.p1.sy - s.p2.sy > 1) {
        ctx.fillStyle = `rgba(255,255,255,${(0.18 * (1 - f)).toFixed(3)})`;
        const xa = side > 0 ? e1 + s.p1.sw * 0.6 : e1 - s.p1.sw * 2.4;
        ctx.fillRect(xa, s.p2.sy, s.p1.sw * 1.8, Math.max(1, (s.p1.sy - s.p2.sy) * 0.5));
      }
    }
  }
  // 뱅크: 바깥쪽 노면이 비스듬히 올라간 띠 (기울어진 노면)
  function drawBank(s, z0) {
    const nb = segs[(s.index + 1) % N].bank || 0;
    const side = s.bank > 0 ? -1 : 1; // 오른쪽 커브면 왼쪽(바깥)이 높다
    const A = segPt(s, z0, z0), B = segPt(s, z0, z0 + SEG);
    const hA = Math.abs(s.bank) * 3200, hB = Math.abs(nb) * 3200;
    const f = s.fogF;
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, s.clip); ctx.clip();
    ctx.fillStyle = fogged(dim(Math.floor(s.index / 2) % 2 ? '#62656b' : '#5a5d63'), f);
    ctx.beginPath();
    ctx.moveTo(A.cx + side * 1.14 * A.w, A.y); ctx.lineTo(B.cx + side * 1.14 * B.w, B.y);
    ctx.lineTo(B.cx + side * 2.0 * B.w, B.y - hB * B.k); ctx.lineTo(A.cx + side * 2.0 * A.w, A.y - hA * A.k);
    ctx.closePath(); ctx.fill();
    // 위쪽 끝 흰 줄
    ctx.strokeStyle = fogged(dim('#e9e9e9'), f); ctx.lineWidth = Math.max(1, 40 * A.k);
    ctx.beginPath(); ctx.moveTo(A.cx + side * 2.0 * A.w, A.y - hA * A.k); ctx.lineTo(B.cx + side * 2.0 * B.w, B.y - hB * B.k); ctx.stroke();
    ctx.restore();
  }
  // 터널: 양옆 벽 + 천장 + 천장 불빛. 입구에는 벽면(입구 구멍만 뚫림)
  function drawTunnel(s, z0) {
    const TH = 1700, X = 1.3;
    const A = segPt(s, z0, z0), B = segPt(s, z0, z0 + SEG);
    const f = s.fogF;
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, s.clip); ctx.clip();
    if (s.tunnelIn) {
      // 입구 벽면 (먼 곳부터 그리므로 벽면은 안쪽보다 나중 = 앞에 그려진다)
      ctx.fillStyle = fogged(dim('#a49a8a'), f);
      ctx.beginPath();
      ctx.rect(A.cx - 9 * A.w, A.y - TH * 3.2 * A.k, 18 * A.w, TH * 3.2 * A.k);
      ctx.rect(A.cx + X * A.w, A.y - TH * A.k, -2 * X * A.w, TH * A.k);
      ctx.fill('evenodd');
      ctx.fillStyle = fogged(dim('#7d7466'), f);
      ctx.fillRect(A.cx - X * A.w * 1.15, A.y - TH * 1.12 * A.k, 2.3 * X * A.w, TH * 0.12 * A.k);
      ctx.restore();
      return;
    }
    const wallC = fogged(dim(Math.floor(s.index / 2) % 2 ? '#8b8f95' : '#7f838a'), f);
    face(A, B, -X, 0, TH, wallC);
    face(A, B, X, 0, TH, wallC);
    ctx.fillStyle = fogged(dim('#3d4046'), f);
    ctx.beginPath();
    ctx.moveTo(A.cx - X * A.w, A.y - TH * A.k); ctx.lineTo(B.cx - X * B.w, B.y - TH * B.k);
    ctx.lineTo(B.cx + X * B.w, B.y - TH * B.k); ctx.lineTo(A.cx + X * A.w, A.y - TH * A.k);
    ctx.closePath(); ctx.fill();
    if (s.index % 2 === 0) {
      ctx.fillStyle = `rgba(255,236,190,${(0.95 - f * 0.5).toFixed(3)})`;
      ctx.fillRect(A.cx - 0.25 * A.w, A.y - TH * A.k, 0.5 * A.w, Math.max(1, 60 * A.k));
      ctx.fillRect(A.cx - X * A.w, A.y - TH * 0.75 * A.k, Math.max(1, 0.05 * A.w), Math.max(1, 90 * A.k));
      ctx.fillRect(A.cx + X * A.w - Math.max(1, 0.05 * A.w), A.y - TH * 0.75 * A.k, Math.max(1, 0.05 * A.w), Math.max(1, 90 * A.k));
    }
    ctx.restore();
  }

  function drawFence(s, side) {
    let o = 1.75 * side, FH = 650;
    let x1 = s.p1.sx + o * s.p1.sw, x2 = s.p2.sx + o * s.p2.sw;
    let h1 = s.p1.scale * FH * W / 2, h2 = s.p2.scale * FH * W / 2;
    let f = s.fogF;
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, s.clip); ctx.clip();
    ctx.fillStyle = 'rgba(120,126,134,' + (0.35 * (1 - f * 0.6)).toFixed(3) + ')';
    ctx.beginPath(); ctx.moveTo(x1, s.p1.sy); ctx.lineTo(x2, s.p2.sy); ctx.lineTo(x2, s.p2.sy - h2); ctx.lineTo(x1, s.p1.sy - h1); ctx.closePath(); ctx.fill();
    ctx.fillStyle = fogged('#a3a8ae', f);
    ctx.beginPath(); ctx.moveTo(x1, s.p1.sy); ctx.lineTo(x2, s.p2.sy); ctx.lineTo(x2, s.p2.sy - h2 * 0.28); ctx.lineTo(x1, s.p1.sy - h1 * 0.28); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = fogged('#6d727a', f); ctx.lineWidth = Math.max(1, h1 * 0.05);
    ctx.beginPath(); ctx.moveTo(x1, s.p1.sy - h1); ctx.lineTo(x2, s.p2.sy - h2);
    if (s.index % 2 === 0) { ctx.moveTo(x1, s.p1.sy); ctx.lineTo(x1, s.p1.sy - h1); }
    ctx.stroke();
    ctx.restore();
  }

  // 시가지 방호벽: 연석 바로 밖 낮은 콘크리트 벽 + 위쪽 철망
  function drawWall(s, side, at = 1.2) {
    const o = at * side, WH = 300, FH = 1000;
    const x1 = s.p1.sx + o * s.p1.sw, x2 = s.p2.sx + o * s.p2.sw;
    const k1 = (s.p1.scale * W) / 2, k2 = (s.p2.scale * W) / 2;
    const f = s.fogF;
    if ((x1 < -W*.08 && x2 < -W*.08) || (x1 > W*1.08 && x2 > W*1.08)) return;
    if (s.p1.sy - FH*k1 > s.clip && s.p2.sy - FH*k2 > s.clip) return;
    const clipped = s.p1.sy > s.clip || s.p2.sy > s.clip;
    if (clipped) {
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, s.clip); ctx.clip();
    }
    ctx.fillStyle = `rgba(${scene.night ? '60,66,76' : '150,156,164'},${(0.3 * (1 - f * 0.6)).toFixed(3)})`;
    ctx.beginPath(); ctx.moveTo(x1, s.p1.sy - WH * k1); ctx.lineTo(x2, s.p2.sy - WH * k2); ctx.lineTo(x2, s.p2.sy - FH * k2); ctx.lineTo(x1, s.p1.sy - FH * k1); ctx.closePath(); ctx.fill();
    const light = Math.floor(s.index / 2) % 2 === 0;
    ctx.fillStyle = fogged(dim(monaco ? (light ? '#d43732' : '#f5efe4') : (light ? '#d9dadc' : '#c7c9cc')), f);
    ctx.beginPath(); ctx.moveTo(x1, s.p1.sy); ctx.lineTo(x2, s.p2.sy); ctx.lineTo(x2, s.p2.sy - WH * k2); ctx.lineTo(x1, s.p1.sy - WH * k1); ctx.closePath(); ctx.fill();
    if (s.index % 3 === 0) {
      ctx.strokeStyle = fogged(dim('#6d727a'), f); ctx.lineWidth = Math.max(1, FH * k1 * 0.02);
      ctx.beginPath(); ctx.moveTo(x1, s.p1.sy - WH * k1); ctx.lineTo(x1, s.p1.sy - FH * k1); ctx.stroke();
    }
    if (clipped) ctx.restore();
  }

  // ---------- 피트 레인 ----------
  // 구간 s 안의 거리 z 자리: cx 도로 가운데 x, y 바닥, w 도로 반폭(픽셀), k 1단위 크기(픽셀)
  function segPt(s, z0, z) {
    const t = (z - z0) / SEG;
    const sc = s.p1.scale + (s.p2.scale - s.p1.scale) * t;
    return { cx: s.p1.sx + (s.p2.sx - s.p1.sx) * t, y: s.p1.sy + (s.p2.sy - s.p1.sy) * t, w: s.p1.sw + (s.p2.sw - s.p1.sw) * t, k: (sc * W) / 2 };
  }
  // 바닥 띠: A~B 사이, 왼쪽·오른쪽 끝(도로 반폭 기준)
  function band(A, B, l1, r1, l2, r2, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(A.cx + l1 * A.w, A.y); ctx.lineTo(A.cx + r1 * A.w, A.y);
    ctx.lineTo(B.cx + r2 * B.w, B.y); ctx.lineTo(B.cx + l2 * B.w, B.y);
    ctx.closePath(); ctx.fill();
  }
  // za~zb 사이 바닥 직사각형 (이 구간에 걸친 부분만)
  function strip(s, z0, za, zb, l, r, color) {
    const a = Math.max(za, z0), b = Math.min(zb, z0 + SEG);
    if (a >= b) return;
    band(segPt(s, z0, a), segPt(s, z0, b), l, r, l, r, color);
  }
  // 세운 벽면: 옆 자리 x, 높이 h1~h2 (세계 단위)
  function face(A, B, x, h1, h2, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(A.cx + x * A.w, A.y - h1 * A.k); ctx.lineTo(B.cx + x * B.w, B.y - h1 * B.k);
    ctx.lineTo(B.cx + x * B.w, B.y - h2 * B.k); ctx.lineTo(A.cx + x * A.w, A.y - h2 * A.k);
    ctx.closePath(); ctx.fill();
  }
  // 피트 레인 안쪽·바깥쪽 끝과 입구·출구 흰 선 자리 (거리 z에서)
  function pitEdges(z) {
    const L = pitLane;
    if (z < L.w0) { const t = smooth(L.e0, L.w0, z); return [1, 1.14 + (PIT.outer - 1.14) * t, 1 + (PIT.wall - 1) * t]; }
    if (z <= L.w1) return [PIT.wall, PIT.outer, null];
    const t = smooth(L.w1, L.x1, z);
    return [1, PIT.outer - (PIT.outer - 1.14) * t, PIT.wall - (PIT.wall - 1) * t];
  }
  // 피트 레인 바닥: 입구에서 도로 오른쪽으로 갈라져 나와, 벽 옆을 따라가다가, 출구에서 다시 합류한다
  function drawPitGround(s, z0, f) {
    const L = pitLane;
    const a = Math.max(L.e0, z0), b = Math.min(L.x1, z0 + SEG);
    if (a >= b || s.p1.cz <= CAM_DEPTH) return;
    const asphalt = fogged(dim(scene.night ? '#4a4d53' : '#5d6066'), f);
    const white = fogged(dim('#ececec'), f);
    for (let i = 0; i < 3; i++) {
      const za = a + ((b - a) * i) / 3, zb = a + ((b - a) * (i + 1)) / 3;
      const A = segPt(s, z0, za), B = segPt(s, z0, zb), ea = pitEdges(za), eb = pitEdges(zb);
      band(A, B, ea[0], ea[1], eb[0], eb[1], asphalt);
      if (ea[2] !== null && eb[2] !== null) band(A, B, ea[2] - 0.02, ea[2] + 0.02, eb[2] - 0.02, eb[2] + 0.02, white);
    }
    if (b <= L.w0 || a >= L.w1) return;
    // 벽 밑 띠, 빠른 줄과 정비 줄 사이 선, 제한 속도 시작·끝 선
    strip(s, z0, L.w0, L.w1, PIT.wall, PIT.wall + 0.06, fogged(dim('#8d9096'), f));
    if (Math.floor(z0 / SEG) % 2 === 0) strip(s, z0, L.w0, L.w1, PIT.split - 0.012, PIT.split + 0.012, white);
    strip(s, z0, L.w0, L.w0 + SEG * 0.3, PIT.wall + 0.06, PIT.outer, white);
    strip(s, z0, L.w1 - SEG * 0.3, L.w1, PIT.wall + 0.06, PIT.outer, white);
    // 팀마다 정비 칸 (팀 색 테두리). 내 칸은 바닥이 팀 색이고 앞에 노란 정지 선
    for (const g of L.garages) {
      const za = g.zc - GARAGE_LEN * 0.42, zb = g.zc + GARAGE_LEN * 0.42;
      if (zb < z0 || za > z0 + SEG) continue;
      const c = fogged(dim(g.color), f);
      if (g.mine) {
        strip(s, z0, za, zb, PIT.split + 0.04, PIT.outer - 0.03, fogged(dim(tone(g.color, -0.45)), f));
        strip(s, z0, L.boxZ + CAR_LEN * 0.95, L.boxZ + CAR_LEN * 1.02, PIT.box - 0.26, PIT.box + 0.26, fogged(dim('#ffd400'), f));
      }
      strip(s, z0, za, zb, PIT.split + 0.04, PIT.split + 0.08, c);
      strip(s, z0, za, zb, PIT.outer - 0.07, PIT.outer - 0.03, c);
      strip(s, z0, za, za + SEG * 0.12, PIT.split + 0.04, PIT.outer - 0.03, c);
      strip(s, z0, zb - SEG * 0.12, zb, PIT.split + 0.04, PIT.outer - 0.03, c);
    }
  }

  // 피트 벽: 도로와 피트 레인 사이 콘크리트 벽 + 위 철망 (시작 끝은 노랑·검정 완충 블록)
  function drawPitWall(s, z0, f) {
    const L = pitLane;
    const a = Math.max(L.w0, z0), b = Math.min(L.w1, z0 + SEG);
    if (a >= b) return;
    const A = segPt(s, z0, a), B = segPt(s, z0, b);
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, s.clip); ctx.clip();
    face(A, B, PIT.wall, 320, 1150, `rgba(${scene.night ? '60,66,76' : '150,156,164'},${(0.32 * (1 - f * 0.6)).toFixed(3)})`);
    face(A, B, PIT.wall, 0, 320, fogged(dim(Math.floor(a / (SEG * 2)) % 2 ? '#d4d6d9' : '#c3c6ca'), f));
    face(A, B, PIT.wall, 1100, 1150, fogged(dim('#6d727a'), f));
    if (a < L.w0 + SEG * 0.6) {
      const C = segPt(s, z0, Math.min(b, L.w0 + SEG * 0.6));
      face(A, C, PIT.wall, 0, 330, fogged(dim('#f2c230'), f));
      face(A, C, PIT.wall, 110, 220, fogged(dim('#1b1d22'), f));
    }
    if (Math.floor(z0 / SEG) % 3 === 0) {
      ctx.strokeStyle = fogged(dim('#6d727a'), f); ctx.lineWidth = Math.max(1, 30 * A.k);
      ctx.beginPath(); ctx.moveTo(A.cx + PIT.wall * A.w, A.y - 320 * A.k); ctx.lineTo(A.cx + PIT.wall * A.w, A.y - 1150 * A.k); ctx.stroke();
    }
    ctx.restore();
  }

  // 차고 건물: 팀마다 문이 열린 차고 (안쪽 불빛, 문 위에 팀 색 띠). 로고 없음
  function drawGarages(s, z0, f) {
    const L = pitLane;
    const a = Math.max(L.w0, z0), b = Math.min(L.w1, z0 + SEG);
    if (a >= b) return;
    const GH = 1900;
    const A = segPt(s, z0, a), B = segPt(s, z0, b);
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, s.clip); ctx.clip();
    face(A, B, PIT.garage, 0, GH, fogged(dim('#cfd3d8'), f));
    face(A, B, PIT.garage, GH * 0.9, GH, fogged(dim('#8e949c'), f));
    for (const g of L.garages) {
      const za = Math.max(a, g.zc - GARAGE_LEN * 0.44), zb = Math.min(b, g.zc + GARAGE_LEN * 0.44);
      if (za >= zb) continue;
      const P = segPt(s, z0, za), Q = segPt(s, z0, zb);
      face(P, Q, PIT.garage, 0, GH * 0.62, fogged(scene.night ? '#4b463d' : '#3a3d44', f));
      face(P, Q, PIT.garage, GH * 0.5, GH * 0.62, fogged(scene.night ? '#f3e3b8' : '#e9ecef', f));
      face(P, Q, PIT.garage, GH * 0.68, GH * 0.82, fogged(dim(g.color), f));
      face(P, Q, PIT.garage, GH * 0.82, GH * 0.86, fogged(dim(g.color2), f));
    }
    ctx.restore();
  }

  // 사람 한 명 (정비사): 팀 색 옷, 흰 헬멧. x,y 발 자리, h 키(픽셀). tyre: 든 타이어 줄 색, crouch: 쪼그려 앉음
  function drawPerson(x, y, h, color, tyre = null, crouch = false) {
    const w = h * 0.24, body = crouch ? h * 0.62 : h;
    ctx.fillStyle = '#1b1d22';
    ctx.fillRect(x - w * 0.45, y - body * 0.42, w * 0.38, body * 0.42);
    ctx.fillRect(x + w * 0.07, y - body * 0.42, w * 0.38, body * 0.42);
    ctx.fillStyle = color;
    ctx.fillRect(x - w / 2, y - body * 0.82, w, body * 0.44);
    ctx.fillStyle = '#f4f4f4';
    ctx.beginPath(); ctx.arc(x, y - body * 0.9, w * 0.4, 0, Math.PI * 2); ctx.fill();
    if (tyre) {
      const r = h * 0.2;
      ctx.fillStyle = '#141414';
      ctx.beginPath(); ctx.arc(x, y - body * 0.55, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = tyre; ctx.lineWidth = Math.max(1, r * 0.22);
      ctx.beginPath(); ctx.arc(x, y - body * 0.55, r * 0.68, 0, Math.PI * 2); ctx.stroke();
    }
  }

  // 피트 레인 물건: 제한 속도 표지판, 다른 팀 차고 앞 정비사, 내 칸에서 기다리는 정비사, 내 칸 신호등
  function drawPitProps(s, z0, f) {
    const L = pitLane;
    const inSeg = (z) => z >= z0 && z < z0 + SEG;
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, s.clip); ctx.clip();
    ctx.globalAlpha = 1 - f * 0.7;
    const signZ = L.w0 - SEG * 2;
    if (inSeg(signZ)) {
      const P = segPt(s, z0, signZ), x = P.cx + (PIT.outer + 0.12) * P.w, r = 260 * P.k;
      ctx.fillStyle = '#6b7078'; ctx.fillRect(x - 35 * P.k, P.y - 1500 * P.k, 70 * P.k, 1500 * P.k);
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, P.y - 1500 * P.k, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#d9302a'; ctx.lineWidth = Math.max(1, r * 0.2);
      ctx.beginPath(); ctx.arc(x, P.y - 1500 * P.k, r * 0.88, 0, Math.PI * 2); ctx.stroke();
      if (r > 6) {
        ctx.fillStyle = '#111'; ctx.font = `bold ${Math.round(r * 0.9)}px sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(String(PIT_KMH), x, P.y - 1500 * P.k);
      }
    }
    for (const g of L.garages) {
      if (g.mine) continue;
      for (const dz of [-0.22, 0.25]) {
        const z = g.zc + dz * GARAGE_LEN;
        if (!inSeg(z)) continue;
        const P = segPt(s, z0, z);
        drawPerson(P.cx + (PIT.outer - 0.08) * P.w, P.y, 640 * P.k, dim(g.color));
      }
    }
    // 내 칸: 정비 전·후에는 양옆에 서서 기다린다 (정비 중에는 차 옆에 따로 그린다)
    const stopping = pit && pit.p >= PP.stop && pit.p < PP.go;
    if (!stopping) {
      const spots = [[0.15, PIT.split + 0.1], [0.85, PIT.split + 0.1], [0.15, PIT.outer - 0.1], [0.85, PIT.outer - 0.1], [1.25, PIT.box]];
      spots.forEach(([dz, x], i) => {
        const z = L.boxZ + dz * CAR_LEN;
        if (!inSeg(z)) return;
        if (i === 4 && pit && pit.p >= PP.go) return; // 앞에 선 사람은 출발할 때 비켜 있다
        const P = segPt(s, z0, z);
        drawPerson(P.cx + x * P.w, P.y, 640 * P.k, dim(me.color), i < 4 ? (pit && pit.p >= PP.go ? null : pit && pit.newColor) : null);
      });
    }
    // 신호등: 정비 끝나기 전 빨강, 출발할 때 초록
    const lz = L.boxZ + CAR_LEN * 1.4;
    if (inSeg(lz)) {
      const P = segPt(s, z0, lz), x = P.cx + (PIT.outer - 0.02) * P.w;
      ctx.fillStyle = '#4b5058'; ctx.fillRect(x - 30 * P.k, P.y - 1300 * P.k, 60 * P.k, 1300 * P.k);
      ctx.fillStyle = '#16181c'; ctx.fillRect(x - 130 * P.k, P.y - 1650 * P.k, 260 * P.k, 380 * P.k);
      const green = !pit || pit.p >= PP.go;
      ctx.fillStyle = green ? '#2c2f33' : '#ff2a1a';
      ctx.beginPath(); ctx.arc(x, P.y - 1560 * P.k, 80 * P.k, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = green ? '#36e05a' : '#2c2f33';
      ctx.beginPath(); ctx.arc(x, P.y - 1370 * P.k, 80 * P.k, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  // 정비 중: 앞바퀴 정비사(차 뒤에 가려짐)·뒷바퀴 정비사·타이어 든 사람·뒤 잭. q: 정비 진행 0~1
  // 헌 타이어(지난 타이어 색 줄)를 빼서 옆으로 나르고, 새 타이어(새 타이어 색 줄)를 가져온다
  function drawStopCrew(cx, cy, cw, q, front) {
    const ch = (cw * SPR_H) / SPR_W, h = cw * 0.62, col = me.color;
    const swap = q < 0.45 ? smooth(0.08, 0.4, q) : 1 - smooth(0.5, 0.82, q); // 타이어 든 사람이 옆으로 나간 정도
    const tyre = q < 0.45 ? pit.oldColor : pit.newColor;
    const away = q > 0.9;
    if (front) {
      [-1, 1].forEach((sd) => {
        drawPerson(cx + sd * (0.5 + (away ? 0.25 : 0)) * cw, cy - ch * 0.5, h * 0.82, col, null, !away);
        drawPerson(cx + sd * (0.82 + swap * 0.3) * cw, cy - ch * 0.46, h * 0.82, col, q > 0.08 && q < 0.86 ? tyre : null);
      });
      return;
    }
    [-1, 1].forEach((sd) => {
      drawPerson(cx + sd * (0.92 + swap * 0.4) * cw, cy + ch * 0.06, h, col, q > 0.08 && q < 0.86 ? tyre : null);
      drawPerson(cx + sd * (0.6 + (away ? 0.3 : 0)) * cw, cy + ch * 0.02, h, col, null, !away);
    });
    if (!away) {
      ctx.fillStyle = '#c8ccd2';
      ctx.fillRect(cx - cw * 0.015, cy - ch * 0.04, cw * 0.03, ch * 0.3);
      drawPerson(cx, cy + ch * 0.3, h * 0.8, col, null, true);
    }
  }

  /**
   * 노즈(앞날개) 교체 (5단계-38): 정비사 둘이 부서진 앞날개를 왼쪽으로 빼고, 새 앞날개를 오른쪽에서 들고 와 끼운다.
   * 앞날개는 차 앞에 있어 뒤에서는 차체에 가려지므로, 차 옆으로 나와 있을 때만 보인다. q: 정비 진행 0~1
   */
  function drawNoseSwap(cx, cy, cw, q) {
    const ch = (cw * SPR_H) / SPR_W, h = cw * 0.55, y = cy - ch * 0.32;
    // 앞날개 그림: 넓은 검은 판 두 장 + 팀 색 플랩 + 양 끝 판. 부서진 것은 한쪽이 떨어져 나가 기울어 있다
    const part = (x, broken) => {
      const w = cw * 0.95, t = ch * 0.1;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(broken ? -0.15 : 0);
      ctx.fillStyle = '#121418';
      ctx.fillRect(-w / 2, 0, broken ? w * 0.78 : w, t);
      ctx.fillStyle = me.color;
      ctx.fillRect(-w / 2, -t * 0.9, broken ? w * 0.6 : w, t * 0.75);
      ctx.fillStyle = '#121418';
      ctx.fillRect(-w / 2 - t * 0.5, -t * 1.6, t * 0.6, t * 2.8);
      if (!broken) ctx.fillRect(w / 2 - t * 0.1, -t * 1.6, t * 0.6, t * 2.8);
      ctx.fillRect(-t * 0.6, -t * 2.4, t * 1.2, t * 2.4); // 노즈 끝
      ctx.restore();
    };
    // 0~0.4 부서진 것 빼기 (가운데 → 왼쪽 밖), 0.35~0.8 새것 넣기 (오른쪽 밖 → 가운데). 들고 있는 두 사람 앞에 그린다
    const outK = smooth(0.05, 0.4, q), inK = 1 - smooth(0.35, 0.8, q);
    const carry = (x, broken) => {
      drawPerson(x - cw * 0.38, cy + ch * 0.04, h, me.color);
      drawPerson(x + cw * 0.38, cy + ch * 0.04, h, me.color);
      part(x, broken);
    };
    if (q < 0.55 && outK > 0.3) carry(cx - outK * cw * 1.3, true);
    if (q > 0.3 && inK > 0.3) carry(cx + inK * cw * 1.3, false);
  }

  // 그리드 칸·출발선 (도로 위에 그린다)
  function drawDecals(s, z0, f) {
    for (const d of grid.decals) {
      const a = Math.max(d.z, z0), b = Math.min(d.z + d.len, z0 + SEG);
      if (a >= b) continue;
      const t1 = (a - z0) / SEG, t2 = (b - z0) / SEG;
      const ax = s.p1.sx + (s.p2.sx - s.p1.sx) * t1, ay = s.p1.sy + (s.p2.sy - s.p1.sy) * t1, aw = s.p1.sw + (s.p2.sw - s.p1.sw) * t1;
      const bx = s.p1.sx + (s.p2.sx - s.p1.sx) * t2, by = s.p1.sy + (s.p2.sy - s.p1.sy) * t2, bw = s.p1.sw + (s.p2.sw - s.p1.sw) * t2;
      quad(ax + d.x * aw, ay, d.w * aw, bx + d.x * bw, by, d.w * bw, fogged(dim(d.color || '#e4e4e4'), f));
    }
  }

  // 출발 신호등: 도로 위 다리에 빨간 불 5쌍. 출발 전에는 켜져 있고 출발하면 꺼진다
  function drawStartLights(s) {
    const px = (s.p1.scale * W) / 2;
    const x = s.p1.sx, y = s.p1.sy;
    const half = ROAD * 1.25 * px, gh = 2300 * px, pole = Math.max(1, 140 * px), beam = 220 * px;
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, s.clip); ctx.clip();
    ctx.fillStyle = dim('#4b5058');
    ctx.fillRect(x - half - pole / 2, y - gh, pole, gh);
    ctx.fillRect(x + half - pole / 2, y - gh, pole, gh);
    ctx.fillRect(x - half, y - gh, half * 2, beam);
    const bw = 230 * px, bh = 520 * px;
    for (let i = 0; i < 5; i++) {
      const bx = x + (i - 2) * bw * 1.5;
      ctx.fillStyle = '#16181c';
      ctx.fillRect(bx - bw / 2, y - gh + beam, bw, bh);
      for (let j = 0; j < 2; j++) {
        const ly = y - gh + beam + bh * (0.3 + j * 0.42);
        ctx.fillStyle = started ? '#3a1210' : '#ff2a1a';
        ctx.beginPath(); ctx.arc(bx, ly, bw * 0.32, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
  }

  // 세이프티카: 은색 쿠페 + 지붕 경광등 (주황 불 두 개가 번갈아 깜빡인다)
  function drawSafetyCar(cx, by, cw, c) {
    if (c.alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = c.alpha;
    const w = cw * 1.02, h = (w * SPR_H) / SPR_W;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath(); ctx.ellipse(cx, by, w * 0.55, h * 0.06, 0, 0, Math.PI * 2); ctx.fill();
    if (w < 14) { ctx.fillStyle = '#c9ced6'; ctx.fillRect(cx - w / 2, by - h * 0.6, w, h * 0.6); ctx.restore(); return; }
    ctx.drawImage(scSprite(), cx - w / 2, by - h, w, h);
    const on = Math.floor(performance.now() / 180) % 2;
    [[0.31, 0.49], [0.51, 0.69]].forEach(([a, b], i) => {
      const lit = (i === on);
      const x1 = cx - w / 2 + a * w, x2 = cx - w / 2 + b * w, y1 = by - h + 0.12 * h, y2 = by - h + 0.19 * h;
      ctx.fillStyle = lit ? '#ffb020' : '#5a4210';
      ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
      if (lit) {
        const gx = (x1 + x2) / 2, gy = (y1 + y2) / 2, r = w * 0.22;
        const rg = ctx.createRadialGradient(gx, gy, 0, gx, gy, r);
        rg.addColorStop(0, 'rgba(255,190,60,0.55)'); rg.addColorStop(1, 'rgba(255,190,60,0)');
        ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(gx, gy, r, 0, Math.PI * 2); ctx.fill();
      }
    });
    if (c.brake) {
      ctx.fillStyle = 'rgba(255,60,60,0.9)';
      ctx.fillRect(cx - w / 2 + 0.07 * w, by - h + 0.57 * h, 0.23 * w, 0.065 * h);
      ctx.fillRect(cx - w / 2 + 0.7 * w, by - h + 0.57 * h, 0.23 * w, 0.065 * h);
    }
    ctx.restore();
  }

  // 비: 지평선 쪽 물안개, 빗줄기, 카메라 물방울
  function drawRain() {
    const hz = ctx.createLinearGradient(0, 0, 0, H);
    const fogC = scene.night ? '40,46,56' : '170,178,190';
    hz.addColorStop(0, `rgba(${fogC},${(0.25 * rainK).toFixed(3)})`);
    hz.addColorStop(clamp(CY / H, 0.05, 0.9), `rgba(${fogC},${(0.4 * rainK).toFixed(3)})`);
    hz.addColorStop(1, `rgba(${fogC},0)`);
    ctx.fillStyle = hz; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = scene.night ? 'rgba(170,185,205,0.38)' : 'rgba(225,232,242,0.5)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (const d of drops) {
      if (d.dx === undefined) continue;
      ctx.moveTo(d.x, d.y); ctx.lineTo(d.x - d.dx, d.y - d.dy);
    }
    ctx.stroke();
    const dropImg = blob('235,240,248', 0.55);
    for (const l of lens) {
      ctx.globalAlpha = 0.3 * (1 - l.life / l.max);
      ctx.drawImage(dropImg, l.x - l.r, l.y - l.r, l.r * 2, l.r * 2);
    }
    ctx.globalAlpha = 1;
  }

  // 체커기: 화면 위쪽에 펄럭이는 흑백 바둑판 깃발 + "체커기 · P3 완주"
  function drawFlag() {
    const t = (performance.now() - flag.t0) / 1000;
    const grow = ease(clamp(t / 0.45, 0, 1));
    if (grow <= 0) return;
    const fw = Math.min(W * 0.36, 230) * grow, fh = fw * 0.62;
    const cols = 8, rows = 5;
    const x0 = W / 2 - fw / 2 + 8, y0 = Math.max(48, H * 0.1);
    const wave = (u) => Math.sin(u * 5.5 - t * 6) * fh * 0.07 * u;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(x0 - 9, y0 - 4, 7, fh + 70);
    ctx.fillStyle = '#e4e6ea';
    ctx.fillRect(x0 - 11, y0 - 8, 6, fh + 70);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const u1 = c / cols, u2 = (c + 1) / cols;
        const xa = x0 + u1 * fw, xb = x0 + u2 * fw;
        const ya = y0 + (r / rows) * fh, yb = y0 + ((r + 1) / rows) * fh;
        const shade = Math.cos(((u1 + u2) / 2) * 5.5 - t * 6) * 0.18;
        const dark = (r + c) % 2 === 0;
        const v = dark ? Math.round(22 + shade * 60) : Math.round(236 + shade * 60);
        ctx.fillStyle = `rgb(${clamp(v, 0, 255)},${clamp(v, 0, 255)},${clamp(v + 2, 0, 255)})`;
        ctx.beginPath();
        ctx.moveTo(xa, ya + wave(u1)); ctx.lineTo(xb, ya + wave(u2)); ctx.lineTo(xb, yb + wave(u2)); ctx.lineTo(xa, yb + wave(u1));
        ctx.closePath(); ctx.fill();
      }
    }
    const label = `🏁 체커기 · P${flag.pos} 완주`;
    ctx.font = 'bold 15px -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
    const tw = ctx.measureText(label).width + 20;
    ctx.globalAlpha = grow;
    ctx.fillStyle = 'rgba(10,12,18,0.85)';
    ctx.fillRect(W / 2 - tw / 2, y0 + fh + 10, tw, 28);
    ctx.fillStyle = '#ffd400';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, W / 2, y0 + fh + 24);
    ctx.restore();
  }

  // 출발 전 내 차 표시 (노란 화살표 + 글)
  function drawMeMarker(cx, top, alpha) {
    const a = Math.max(0, Math.min(1, alpha * 1.6));
    if (a <= 0) return;
    ctx.save();
    ctx.globalAlpha = a;
    const y = top - 8;
    ctx.fillStyle = '#ffd400';
    ctx.beginPath(); ctx.moveTo(cx, y); ctx.lineTo(cx - 9, y - 12); ctx.lineTo(cx + 9, y - 12); ctx.closePath(); ctx.fill();
    const label = `내 차 · P${lastPos ?? '-'}`;
    ctx.font = 'bold 13px -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
    const tw = ctx.measureText(label).width + 14;
    ctx.fillStyle = 'rgba(10,12,18,0.82)';
    ctx.fillRect(cx - tw / 2, y - 36, tw, 22);
    ctx.fillStyle = '#ffd400';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, y - 25);
    ctx.restore();
  }

  function drawPuffs(cx, by, pw) {
    const img = blob('225,225,222');
    ctx.imageSmoothingQuality = 'low';
    puffs.forEach((p) => {
      ctx.globalAlpha = 0.4 * (1 - p.life / p.max);
      const px = cx + p.x * pw, py = by + p.y * pw, r = p.r * pw;
      ctx.drawImage(img, px - r, py - r, r * 2, r * 2);
    });
    ctx.globalAlpha = 1;
    ctx.imageSmoothingQuality = 'low';
  }

  const buckets = [];
  for (let m = 0; m < DRAW; m++) buckets.push([]);
  function render() {
    // 뱅크 코너: 카메라가 노면을 따라 기운다 (가장자리가 비지 않게 조금 키운다)
    ctx.save();
    if (Math.abs(roll) > 0.002) {
      ctx.translate(W / 2, H * 0.85); ctx.rotate(roll); ctx.scale(1 + Math.abs(roll) * 1.6, 1 + Math.abs(roll) * 1.6); ctx.translate(-W / 2, -H * 0.85);
    }
    if (!art.backdrop(ctx, W, H, CY, bgX)) drawBackdrop(ctx, W, H, CY, bgX, scene);
    // 비: 하늘과 먼 배경을 어둡고 흐리게 (도로·차는 그 위에 그린다)
    if (rainK > 0) {
      ctx.fillStyle = `rgba(${scene.night ? '20,24,30' : '96,104,116'},${(0.55 * rainK).toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }
    // 카메라는 내 차 뒤에 있다. 내 차도 다른 차와 같은 방법으로 그려서 크기·위치가 맞는다
    // 출발 전에는 그리드 맨 뒤 높은 곳에서 보고, 출발하면 내 차 뒤로 내려온다
    const kc = ease(camBlend);
    const onCam = me.z - CAM_BACK;
    const gridCam = grid ? grid.back - SEG * 8 : onCam;
    const camPos = gridCam + (onCam - gridCam) * kc;
    const baseAbs = Math.floor(camPos / SEG);
    const base = segAt(camPos);
    const basePct = (camPos - baseAbs * SEG) / SEG;
    const camY = GRID_CAM_H + (CAMH - GRID_CAM_H) * kc + hill(base.index + basePct);
    const camX = camXs * ROAD * kc + (shakeT > 0 ? Math.sin(performance.now() / 28) * shakeT * ROAD * 0.04 : 0);
    if (grid && camBlend >= 1 && camPos > grid.max) grid = null;
    if (pitLane && !pit && camPos > pitLane.x1) pitLane = null;
    let x = 0;
    let dx = -(base.curve * basePct);
    let maxy = H;
    buckets.forEach((b) => { b.length = 0; });
    for (const c of [...cars.values(), ...(safety ? [safety] : []), ...wrecks]) {
      if (!c.visible) continue;
      const m = Math.floor(c.z / SEG) - baseAbs;
      if (m >= 0 && m < DRAW) buckets[m].push(c);
      if (c.marshal) {
        const mm = Math.floor(c.marshal.z / SEG) - baseAbs;
        if (mm >= 0 && mm < DRAW) buckets[mm].push({ mz: true, z: c.marshal.z, offset: c.marshal.x });
      }
    }
    for (const p of fx) {
      const m = Math.floor(p.z / SEG) - baseAbs;
      if (m >= 0 && m < DRAW) buckets[m].push(p);
    }
    const drawn = [];
    for (let m = 0; m < DRAW; m++) {
      const s = segs[(base.index + m) % N];
      const z0 = (baseAbs + m) * SEG;
      s.p1.x = x; s.p1.y = s.y1; s.p1.z = z0;
      s.p2.x = x + dx; s.p2.y = s.y2; s.p2.z = z0 + SEG;
      project(s.p1, camX, camY, camPos);
      project(s.p2, camX, camY, camPos);
      x += dx; dx += s.curve;
      s.clip = maxy;
      s.fogF = (m / DRAW) ** 1.6 * 0.85;
      s.cars = buckets[m];
      drawn.push(s);
      if (s.p1.cz <= CAM_DEPTH || s.p2.sy >= s.p1.sy || s.p2.sy >= maxy) continue;
      const light = Math.floor((baseAbs + m) / 3) % 2 === 0;
      const f = s.fogF;
      ctx.fillStyle = fogged(scene.ground[light ? 0 : 1], f);
      ctx.fillRect(0, s.p2.sy, W, s.p1.sy - s.p2.sy);
      // 물가 (항구·호수·바다): 도로 옆 땅 대신 물
      if (s.water) drawWater(s, light, f);
      // 런오프 (아스팔트 띠). 시가지는 없고 연석 바로 밖이 벽
      if (scene.runoff) quad(s.p1.sx, s.p1.sy, s.p1.sw * 1.45, s.p2.sx, s.p2.sy, s.p2.sw * 1.45, fogged(scene.runoff[light ? 0 : 1], f));
      // 연석
      const kerb = s.kerb ? (light ? '#d8322f' : '#f2f2f2') : light ? '#eeeeee' : '#7a7d83';
      quad(s.p1.sx, s.p1.sy, s.p1.sw * 1.14, s.p2.sx, s.p2.sy, s.p2.sw * 1.14, fogged(dim(kerb), f));
      quad(s.p1.sx, s.p1.sy, s.p1.sw, s.p2.sx, s.p2.sy, s.p2.sw, fogged(monaco ? (light ? '#55565a' : '#535458') : scene.road[light ? 0 : 1], f));
      if (monaco) {
        if (s.p1.sy - s.p2.sy > 1) art.grain(ctx);
        // 노면 가장자리의 흰 선과 주행선의 고무 자국
        for (const side of [-1, 1]) {
          const a = s.p1, b = s.p2;
          quad(a.sx + side*a.sw*.975, a.sy, a.sw*.012, b.sx + side*b.sw*.975, b.sy, b.sw*.012, fogged('#eeeae0', f));
          quad(a.sx + side*a.sw*.22, a.sy, a.sw*.081, b.sx + side*b.sw*.22, b.sy, b.sw*.081, 'rgba(12,13,20,.075)');
        }
      } else if (light) {
        quad(s.p1.sx, s.p1.sy, s.p1.sw * 0.015, s.p2.sx, s.p2.sy, s.p2.sw * 0.015, fogged(dim('#e6e6e6'), f));
        quad(s.p1.sx - s.p1.sw * 0.5, s.p1.sy, s.p1.sw * 0.01, s.p2.sx - s.p2.sw * 0.5, s.p2.sy, s.p2.sw * 0.01, fogged(dim('#c9c9c9'), f));
        quad(s.p1.sx + s.p1.sw * 0.5, s.p1.sy, s.p1.sw * 0.01, s.p2.sx + s.p2.sw * 0.5, s.p2.sy, s.p2.sw * 0.01, fogged(dim('#c9c9c9'), f));
      }
      if (grid && z0 + SEG > grid.min && z0 < grid.max) drawDecals(s, z0, f);
      if (pitLane && z0 + SEG > pitLane.e0 && z0 < pitLane.x1) drawPitGround(s, z0, f);
      if (s.skid !== undefined) {
        const sa = `rgba(28,28,32,${(0.32 * (1 - f)).toFixed(3)})`;
        [0, 0.2].forEach((d0) => {
          const o1 = s.skid + d0, o2 = s.skid + d0 + 0.015;
          quad(s.p1.sx + o1 * s.p1.sw, s.p1.sy, s.p1.sw * 0.013, s.p2.sx + o2 * s.p2.sw, s.p2.sy, s.p2.sw * 0.013, sa);
        });
      }
      // 사고 스키드 자국 (검은 두 줄)
      for (const k of skids) {
        const a = Math.max(z0, k.z0), b = Math.min(z0 + SEG, k.z1);
        if (a >= b) continue;
        const ua = (a - z0) / SEG, ub = (b - z0) / SEG;
        const xa = k.x0 + (k.x1 - k.x0) * ((a - k.z0) / (k.z1 - k.z0)), xb = k.x0 + (k.x1 - k.x0) * ((b - k.z0) / (k.z1 - k.z0));
        const P = (u) => ({ x: s.p1.sx + (s.p2.sx - s.p1.sx) * u, y: s.p1.sy + (s.p2.sy - s.p1.sy) * u, w: s.p1.sw + (s.p2.sw - s.p1.sw) * u });
        const pa = P(ua), pb = P(ub);
        const col = `rgba(20,20,24,${(0.55 * (1 - f)).toFixed(3)})`;
        [-0.13, 0.13].forEach((d) => quad(pa.x + (xa + d) * pa.w, pa.y, pa.w * 0.03, pb.x + (xb + d) * pb.w, pb.y, pb.w * 0.03, col));
      }
      // DRS 구간 시작 선 (도로를 가로지르는 흰 선)
      if (s.drsLine) {
        const u = 0.3, lx = s.p1.sx + (s.p2.sx - s.p1.sx) * u, ly = s.p1.sy + (s.p2.sy - s.p1.sy) * u, lw = s.p1.sw + (s.p2.sw - s.p1.sw) * u;
        quad(s.p1.sx, s.p1.sy, s.p1.sw, lx, ly, lw, fogged(dim('#f2f2f2'), f));
      }
      maxy = s.p2.sy;
    }
    // 뒤에서 앞으로: 표지판·광고판·차
    for (let m = drawn.length - 1; m > 0; m--) {
      const s = drawn[m];
      if (s.p1.cz <= CAM_DEPTH) continue;
      const z0 = (baseAbs + m) * SEG;
      const inPitZone = pitLane && z0 + SEG > pitLane.e0 && z0 < pitLane.x1;
      if (s.fence && s.p2.cz > CAM_DEPTH && !(inPitZone && s.fence > 0)) drawFence(s, s.fence);
      if (scene.wall && s.p2.cz > CAM_DEPTH && !s.tunnel) { drawWall(s, -1); if (!inPitZone) drawWall(s, 1); }
      if (s.bank && s.p2.cz > CAM_DEPTH) drawBank(s, z0);
      if (s.tunnel && s.p2.cz > CAM_DEPTH) drawTunnel(s, z0);
      if (grid && grid.startZ >= z0 && grid.startZ < z0 + SEG) drawStartLights(s);
      for (const sp of s.sprites) if (!(inPitZone && sp.offset > 1.1 && sp.offset < 3.4)) drawSprite(sp, s.p1.sx + (s.p1.scale * sp.offset * ROAD * W) / 2, s.p1.sy, s.p1.scale, s.clip);
      if (inPitZone && s.p2.cz > CAM_DEPTH) { drawGarages(s, z0, s.fogF); drawPitProps(s, z0, s.fogF); }
      // 피트 벽은 도로 위 차들보다 앞(카메라 쪽)에 있다: 다른 차 → 벽 → 내 차 순서로 그린다
      let wallDone = !(inPitZone && s.p2.cz > CAM_DEPTH);
      const wallNow = () => { if (!wallDone) { wallDone = true; drawPitWall(s, z0, s.fogF); } };
      // 같은 구간 안에서는 먼 차부터
      s.cars.sort((a, b) => b.z - a.z);
      for (const c of s.cars) {
        const pct = (c.z - (baseAbs + m) * SEG) / SEG;
        const sc = s.p1.scale + (s.p2.scale - s.p1.scale) * pct;
        const cx = s.p1.sx + (s.p2.sx - s.p1.sx) * pct + (sc * c.offset * ROAD * W) / 2;
        const cy = s.p1.sy + (s.p2.sy - s.p1.sy) * pct;
        if (cy > H + 40) continue;
        ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, s.clip); ctx.clip();
        const cw = (sc * CAR_W * W) / 2;
        if (c === me) {
          wallNow();
          const stopQ = pit && pit.p >= PP.stop && pit.p < PP.go ? (pit.p - PP.stop) / (PP.go - PP.stop) : -1;
          if (stopQ >= 0) drawStopCrew(cx, cy, cw, stopQ, true);
          const lift = stopQ > 0.06 && stopQ < 0.9 ? cw * 0.03 : 0;
          const bounce = Math.sin(performance.now() / 70) * (speed / MAX) * cw * 0.003;
          ctx.save();
          ctx.translate(cx, cy + bounce - lift);
          ctx.rotate(steer * 0.035 + (me.flat ? me.flat * 0.07 : 0)); // 펑크: 주저앉은 쪽으로 기운다
          if (me.rot) drawCarYaw(0, 0, cw, c, me.rot); // 스핀·사고: 제자리에서 돈다
          else drawCar(0, 0, cw, c);
          if (stopQ >= 0 && pit.repair === 'wing') drawNoseSwap(0, 0, cw, stopQ);
          ctx.restore();
          drawPuffs(cx, cy, cw);
          if (camBlend < 1) drawMeMarker(cx, cy - (cw * SPR_H) / SPR_W, 1 - camBlend);
          if (stopQ >= 0) drawStopCrew(cx, cy, cw, stopQ, false);
          ctx.restore();
          continue;
        }
        if (c.kind) {
          // 사고 조각: 불꽃(밝은 점), 파편(돌아가는 검은 조각), 연기(회색 덩어리)
          const r = Math.max(1, cw * c.size);
          const py = cy - c.h * cw;
          if (c.kind === 'smoke') {
            ctx.globalAlpha = 0.5 * (1 - c.life / c.max) * (1 - s.fogF);
            ctx.drawImage(blob(c.color), cx - r, py - r, r * 2, r * 2);
          } else if (c.kind === 'spark') {
            ctx.globalAlpha = 1 - c.life / c.max;
            ctx.fillStyle = `rgb(${c.color})`;
            ctx.fillRect(cx - r * 0.5, py - r * 0.5, r, r);
          } else {
            ctx.translate(cx, py); ctx.rotate(c.rot);
            ctx.fillStyle = c.color;
            ctx.fillRect(-r, -r * 0.35, r * 2, r * 0.7);
          }
          ctx.globalAlpha = 1;
          ctx.restore();
          continue;
        }
        if (c.mz) {
          // 마셜: 도로 밖에서 노란 깃발을 흔든다
          const h = cw * 0.85;
          drawPerson(cx, cy, h, '#ff7a1a');
          const t = performance.now() / 160;
          const fx0 = cx + (c.offset > 0 ? -1 : 1) * h * 0.1, fy = cy - h * 1.05;
          ctx.strokeStyle = '#ddd'; ctx.lineWidth = Math.max(1, h * 0.03);
          ctx.beginPath(); ctx.moveTo(fx0, cy - h * 0.7); ctx.lineTo(fx0 + Math.sin(t) * h * 0.25, fy - h * 0.25); ctx.stroke();
          ctx.fillStyle = '#ffd400';
          const tx = fx0 + Math.sin(t) * h * 0.25, ty = fy - h * 0.25;
          ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(tx + h * 0.42, ty + Math.cos(t) * h * 0.06); ctx.lineTo(tx + h * 0.4, ty + h * 0.26); ctx.lineTo(tx, ty + h * 0.24); ctx.closePath(); ctx.fill();
          ctx.restore();
          continue;
        }
        if (c.wreck) {
          // 부서진 차: 미끄러지며 돌아간 채 도로 옆에 선다
          ctx.save();
          ctx.translate(cx, cy - (c.hop || 0) * cw);
          A = 1;
          drawCarYaw(0, 0, cw, c, c.rot || 0);
          ctx.restore();
          ctx.restore();
          continue;
        }
        if (c.sc) {
          drawSafetyCar(cx, cy, cw, c);
          ctx.restore();
          continue;
        }
        if (c.alpha <= 0.01) { ctx.restore(); continue; }
        A = c.alpha === undefined ? 1 : c.alpha;
        ctx.globalAlpha = A;
        if (c.rot || c.flat) {
          // 스핀·펑크 (5단계-38): 돌거나 한쪽으로 기운 채
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(c.flat ? c.flat * 0.07 : 0);
          drawCarYaw(0, 0, cw, c, c.rot || 0);
          ctx.restore();
        } else drawCar(cx, cy, cw, c);
        if (wet > 0.15 && started) drawSpray(cx, cy, cw);
        else if (cw > 50 && started && (c.brake || Math.abs(segAt(c.z).curve) > 1)) {
          ctx.globalAlpha = 0.35 * A;
          [-0.42, 0.42].forEach((o) => ctx.drawImage(blob('225,225,222'), cx + o * cw - cw * 0.18, cy - cw * 0.18, cw * 0.36, cw * 0.36));
        }
        ctx.globalAlpha = 1;
        A = 1;
        ctx.restore();
      }
      wallNow();
    }
    ctx.restore();
    // 터널 안: 어둡게
    if (tunK > 0.01) {
      ctx.fillStyle = `rgba(8,10,14,${(0.38 * tunK).toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }
    // 젖은 노면: 화면 전체를 조금 어둡게
    if (wet > 0) {
      ctx.fillStyle = `rgba(70,80,92,${(0.16 * Math.min(1, wet)).toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }
    if (rainK > 0 && tunK < 0.6) drawRain();
    if (flag) drawFlag();
    if (meCrash && performance.now() - meCrash.t0 > 1850) drawRetired();
  }

  /** 내 차 리타이어 띠 (가운데 사선 띠) */
  function drawRetired() {
    const q = clamp((performance.now() - meCrash.t0 - 1850) / 400, 0, 1);
    const bh = Math.max(44, H * 0.13), y = H * 0.4 - bh / 2, w = Math.min(W * 0.8, 520) * q, x = (W - Math.min(W * 0.8, 520)) / 2;
    ctx.save();
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = '#e5383b';
    ctx.beginPath(); ctx.moveTo(x + 14, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w - 14, y + bh); ctx.lineTo(x, y + bh); ctx.closePath(); ctx.fill();
    if (q > 0.6) {
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#fff';
      ctx.font = `italic 700 ${Math.round(bh * 0.5)}px "Titillium Web", sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('RETIRED', W / 2, y + bh / 2 + 1);
    }
    ctx.restore();
  }

  // ---------- 미니맵 (오른쪽 위): 서킷 윤곽 + 차 점. 내 차는 화면 속 자리, 다른 차는 간격(초)을 랩 비율로 ----------
  function drawMini() {
    const size = Math.round(clamp(W * 0.2, 84, 150));
    const dpr = DPR;
    if (!miniBase || miniBase.size !== size || miniBase.dpr !== dpr) {
      mini.width = size * dpr;
      mini.height = size * dpr;
      mini.style.width = `${size}px`;
      mini.style.height = `${size}px`;
      const pts = circuit.map;
      const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
      const minX = Math.min(...xs), minY = Math.min(...ys);
      const k = (size - 16) / Math.max(Math.max(...xs) - minX, Math.max(...ys) - minY, 1);
      const ox = (size - (Math.max(...xs) - minX) * k) / 2, oy = (size - (Math.max(...ys) - minY) * k) / 2;
      const fit = (q) => [ox + (q[0] - minX) * k, oy + (q[1] - minY) * k];
      const base = document.createElement('canvas');
      base.width = size * dpr;
      base.height = size * dpr;
      const b = base.getContext('2d');
      b.setTransform(dpr, 0, 0, dpr, 0, 0);
      b.fillStyle = 'rgba(10, 12, 18, 0.72)';
      b.beginPath();
      b.roundRect ? b.roundRect(0, 0, size, size, 10) : b.rect(0, 0, size, size);
      b.fill();
      b.lineJoin = 'round';
      b.beginPath();
      pts.forEach((q, i) => { const [x, y] = fit(q); if (i) b.lineTo(x, y); else b.moveTo(x, y); });
      b.closePath();
      b.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      b.lineWidth = 3;
      b.stroke();
      // DRS 구간 (초록)
      b.strokeStyle = '#3ddc6b';
      b.lineWidth = 3;
      for (const [za, zb] of drsZones) {
        b.beginPath();
        for (let q = za; q <= zb; q += 4) { const [x, y] = fit(pointAt(q)); if (q === za) b.moveTo(x, y); else b.lineTo(x, y); }
        const [ex, ey] = fit(pointAt(zb)); b.lineTo(ex, ey);
        b.stroke();
      }
      // 출발선
      const [sx, sy] = fit(pts[0]);
      b.fillStyle = '#fff';
      b.fillRect(sx - 3, sy - 3, 6, 6);
      miniBase = { canvas: base, size, dpr, fit };
    }
    mctx.setTransform(1, 0, 0, 1, 0, 0);
    mctx.clearRect(0, 0, mini.width, mini.height);
    mctx.drawImage(miniBase.canvas, 0, 0);
    mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const myS = camZ / SEG;
    const dot = (s, color, r, ring) => {
      const [x, y] = miniBase.fit(pointAt(s));
      mctx.beginPath();
      mctx.arc(x, y, r, 0, Math.PI * 2);
      mctx.fillStyle = color;
      mctx.fill();
      if (ring) { mctx.lineWidth = 2; mctx.strokeStyle = ring; mctx.stroke(); }
    };
    const lap = Math.max(20, miniLap || 90);
    for (const v of cars.values()) {
      if (v === me || !v.visible) continue;
      mctx.globalAlpha = v.pitGo ? 0.45 : 0.95;
      dot(started ? myS + (v.rel / lap) * N : v.z / SEG, v.color, 2.6, null);
    }
    mctx.globalAlpha = 1;
    dot(myS, '#ffd400', 4.6, '#111');
  }

  // ---------- 매 프레임 ----------
  function frame(now) {
    raf = 0;
    if (!active || !document.body.contains(node)) { last = 0; return; }
    const interval = now - last;
    const playing = running();
    const maxDpr = Math.min(2, window.devicePixelRatio || 1);
    if (last && playing && interval < 150) {
      slowFrames = interval > 22 ? slowFrames + 1 : Math.max(0, slowFrames - 2);
      stableFrames = interval < 19 ? stableFrames + 1 : Math.max(0, stableFrames - 8);
      if (slowFrames >= 24 && DPR > 1) {
        pixelLimit = Math.max(1, DPR - .5);
        slowFrames = stableFrames = 0;
        W = 0;
      } else if (stableFrames >= 360 && DPR < maxDpr) {
        pixelLimit = Math.min(maxDpr, DPR + .5);
        slowFrames = stableFrames = 0;
        W = 0;
      }
    } else slowFrames = stableFrames = 0;
    resize();
    if (!W) { last = 0; return; }
    const dt = (last ? Math.min(0.05, (now - last) / 1000) : 0) * (drive ? drive.timeScale : 1);
    last = now;
    // 일시정지여도 지난 랩의 움직임은 끝까지 보여 준다
    const moving = playing || !!anim || (started && camBlend < 1);
    if (moving) update(dt, now);
    else if (fx.length || crashQ.length || meCrash) updateCrash(dt, now); // 멈춰 있어도 연기·파편은 끝까지
    if (started && camBlend < 1) camBlend = Math.min(1, camBlend + dt / CAM_MOVE);
    if (shakeT > 0) shakeT = Math.max(0, shakeT - dt);
    if (toastT > 0) {
      toastT -= dt;
      if (toastT <= 0) toast.className = 'ob-toast';
    }
    render();
    if (now - miniT > 120 || !moving) { miniT = now; drawMini(); }
    const waving = flag && now - flag.t0 < 10000; // 체커기는 10초 동안 펄럭인다
    if (moving || toastT > 0 || waving || fx.length || crashQ.length) raf = requestAnimationFrame(frame);
    else last = 0;
  }
  function wake() {
    if (!raf && active) raf = requestAnimationFrame(frame);
  }
  function setActive(on) {
    active = on;
    node.style.display = on ? '' : 'none';
    if (on) { W = 0; wake(); }
  }

  if (drive) {
    // 직접 달리기: 레이스 계산 없이 출발선 조금 앞에서 달리는 중으로 시작
    started = true;
    camBlend = 1;
    camZ = drive.startZ;
    speed = mySpeed = drive.startSpeed * MAX;
    me.rel = me.from = me.to = 0;
    me.tz = me.z = camZ;
    leaderV = me;
    posText.textContent = 'Q3';
    aheadText.textContent = '어택 랩';
    behindText.textContent = '';
    const t = world.tyres.compounds.soft;
    tyreRing.textContent = t.short;
    tyreRing.style.borderColor = t.color;
    tyreText.textContent = `새 ${t.name}`;
    scText.style.display = 'none';
    drsChip.style.display = 'none';
    const dot = node.querySelector('.ob-dot');
    if (dot) dot.style.display = 'none';
    node.obDrive = () => ({ z: camZ, speed, MAX, SEG, N });
    node.obToast = showToast;
  } else refresh(race, 0);
  // 확인용: 사고 장면을 바로 보여 준다 (화면 시험에서만 부른다. 레이스 결과는 바꾸지 않는다)
  node.obCrashInfo = () => ({ me: { z: Math.round(me.z), x: me.offset, vis: me.visible }, wrecks: wrecks.map((w) => ({ z: Math.round(w.z - me.z), x: w.offset, vis: w.visible })), fx: fx.length });
  node.obCrashTest = (kind, maxAhead = Infinity) => {
    const now = performance.now();
    if (pit || meCrash) return false;
    const ahead = [...cars.values()].filter((v) => v.visible && v !== me && v.z > me.z + CAR_LEN && inSight(v)).sort((a, b) => a.z - b.z)[0];
    if (kind !== 'scene' && kind !== 'me' && kind !== 'mech' && (!ahead || ahead.z - me.z > maxAhead * CAR_LEN)) return false;
    if (kind === 'scene') { const v = [...cars.values()].find((x) => x !== me && x.visible && !inSight(x)) || ahead; if (v) { v.visible = false; sceneAhead(v); } return !!v; }
    if (kind === 'bump') { startCrash({ v: me, kind: 'bump', otherId: ahead ? ahead.id : null, text: '충돌! 차가 부서졌어요' }, now); return true; }
    if (kind === 'me' || kind === 'mech') { me.crashed = true; startCrash({ v: me, kind: kind === 'me' ? 'crash' : 'mech', fatal: true }, now); return true; }
    // 작은 사고 (5단계-38): 'me-spin' | 'me-wing' | 'me-puncture' | 'spin' | 'wing' | 'puncture' | 'touch'(앞차), 'pit-wing' 노즈 교체 피트 장면
    if (kind.startsWith('me-')) { startCrash({ v: me, kind: kind.slice(3), minor: true }, now); return true; }
    if (kind === 'pit-wing') { testRepair = 'wing'; return true; } // 다음 내 피트가 노즈 교체로 보인다
    if (!ahead) return false;
    if (['spin', 'wing', 'puncture', 'touch'].includes(kind)) { startCrash({ v: ahead, kind, minor: true }, now); return true; }
    const near = [...cars.values()].find((v) => v !== ahead && v !== me && v.visible && Math.abs(v.z - ahead.z) < CAR_LEN * 3);
    startCrash({ v: ahead, kind: kind === 'collision' ? 'collision' : 'crash', otherId: kind === 'collision' && near ? near.id : null }, now);
    return true;
  };
  // 확인용: 가장 가까운 앞차를 내 앞 n대 길이 자리로 당긴다 (사고 장면 촬영용)
  node.obPull = (n = 3.5) => {
    const v = [...cars.values()].filter((x) => x.visible && x !== me && !x.pitGo).sort((a, b) => Math.abs(a.z - me.z - n * CAR_LEN) - Math.abs(b.z - me.z - n * CAR_LEN))[0];
    if (!v) return false;
    v.rel = v.from = v.to = (me.z + n * CAR_LEN - camZ) / GAP_TO_Z;
    v.z = v.tz = camZ + v.rel * GAP_TO_Z;
    v.offset = me.offset > 0 ? -0.3 : 0.3;
    return true;
  };
  // 확인용: 화면 속 차 자리 (겹침 검사에 쓴다)
  node.obStats = () => ({ ...stats });
  // 확인용: 맵 점 at 조금 앞으로 화면을 옮긴다
  node.obGoto = (at, back = 30) => {
    const L = N * SEG, want = ((segOf(at) - back + N) % N) * SEG;
    let d = want - (((me.z % L) + L) % L);
    if (d < 0) d += L;
    camZ += d;
    for (const v of cars.values()) { v.z += d; v.tz += d; }
    if (safety) safety.z += d;
    wake();
  };
  node.obDrs = () => ({ zones: drsZones.map(([a, b]) => [a % N, b % N]), N, shown: drsShown, mine: !!me.drsOpen, lap: !!me.drsLap });
  // 확인용: DRS 구간 n번째 시작 뒤로 (구간 번호 기준)
  node.obGotoSeg = (seg) => {
    const L = N * SEG, want = (((seg % N) + N) % N) * SEG;
    let d = want - (((me.z % L) + L) % L);
    if (d < 0) d += L;
    camZ += d;
    for (const v of cars.values()) { v.z += d; v.tz += d; }
    if (safety) safety.z += d;
    wake();
  };
  node.obSafety = () => (safety ? { z: safety.z, x: safety.offset, meZ: me.z, leadZ: leaderV ? leaderV.z : null, leadMe: leaderV === me } : null);
  node.obCars = () => [...cars.values()].filter((c) => c.visible).map((c) => ({ id: c.id, z: c.z, tz: c.tz, x: c.offset, me: c.me, a: c.alpha, pg: !!c.pitGo, pit: c.me && !!pit }));
  return { node, refresh, setActive, wake, holdMs };
}
