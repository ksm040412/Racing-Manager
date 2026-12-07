// 드라이버 모드 레이스 화면의 "온보드 보기" (5단계-12): 내 차 바로 뒤에서 보는 화면.
// 도로는 world.json 서킷 map(직접 그린 단순한 윤곽 점)의 꺾이는 각도로 만든 커브와 언덕이다.
// 순위·간격·피트·세이프티카·리타이어는 sim(js/sim/race.js)이 계산한 결과를 그대로 보여 주기만 한다.
// 이 파일 안의 규칙(앞차를 뚫고 지나가지 않기, 나란히 달릴 때 옆 간격, 추월 줄 지키기, 부드러운 줄 바꾸기)은
// 그림을 자연스럽게 보이게 하는 것일 뿐 레이스 결과를 바꾸지 않는다. 화면 속 속도(km/h)도 보여 주기용이다.
// 차 그림은 팀 색(color)과 두 번째 색(color2)으로만 칠한다. 로고·스폰서 없음 (CLAUDE.md 저작권 규칙).
import { el, box } from './dom.js';
import { teamById } from './format.js';
import { getLiveStandings } from '../sim/race.js';
import { weatherNow } from '../sim/weather.js';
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
const JUMP = 3; // 한 랩에 간격이 이보다(초) 크게 바뀌면 (피트·사고) 달려가지 않고 바로 옮긴다
const MAX_LAG = 0.8; // 앞차에 막혀 계산 결과보다 뒤처져 보여도 되는 한계 (초). 넘으면 결과대로 지나간다
const GRID_GAP = 0.11; // 출발 대기 때 그리드 앞뒤 간격 (초, 한 칸 약 8m)
const GRID_CAM_H = CAMH * 4.5; // 출발 대기 때 카메라 높이 (그리드 전체가 보이게)
const CAM_MOVE = 1.6; // 출발하면 카메라가 내 차 뒤로 내려오는 시간 (초)
const KMH = 318; // 화면 속 최고 속도 표시
const PIT_X = 1.78; // 피트 레인 가운데 (도로 반폭 기준, 오른쪽)
const PASS_SPEED = 1.15; // 미리 정한 추월 때 옆으로 움직이는 속도 한계 (보통 0.7)
// 피트 장면: 들어가며 느려짐(0~0.3) → 정비(0.3~0.7) → 나가며 빨라짐(0.7~1). r = 레이스 속도보다 얼마나 느린지(1이면 멈춤)
const pitRate = (p) => (p < 0.3 ? (0.8 * p) / 0.3 : p < 0.7 ? 1 : 0.8 * (1 - (p - 0.7) / 0.3));
function pitArea(p) {
  if (p <= 0.3) return (4 / 3) * p * p;
  if (p <= 0.7) return 0.12 + (p - 0.3);
  const q = Math.min(0.3, p - 0.7);
  return 0.52 + 0.8 * (q - (q * q) / 0.6);
}

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const clampLane = (x) => clamp(x, -LANE_MAX, LANE_MAX);
const ease = (k) => k * k * (3 - 2 * k);
function hex(c) { return [parseInt(c.substr(1, 2), 16), parseInt(c.substr(3, 2), 16), parseInt(c.substr(5, 2), 16)]; }

/** 서킷 map 점 → 도로 구간 목록 (커브 세기·언덕·연석·표지판). 서킷마다 한 번 만들어 둔다 */
const trackCache = new Map();
function buildTrack(circuit) {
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
  // 언덕: 한 바퀴 돌면 처음 높이로 돌아오게 (출발선에서 끊기지 않게)
  const k1 = Math.max(1, Math.round(N / (2 * Math.PI * 95)));
  const k2 = Math.max(2, Math.round(N / (2 * Math.PI * 31)));
  const hill = (i) => Math.sin((2 * Math.PI * k1 * i) / N) * 1500 + Math.sin((2 * Math.PI * k2 * i) / N + 1) * 320;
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
  const t = { segs, N, hill };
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
function carSprite(color, color2, me, brake) {
  var key = color + color2 + (me ? '!' : '') + (brake ? 'b' : '');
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
  shape(wing, lin(0, 0.175, 0, 0.36, [[0, C3], [0.15, C2], [0.6, C1], [1, C0]]));
  g.save(); g.beginPath(); wing(); g.clip();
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
    shape(rrect(Math.min(a, b), 0.16, Math.max(a, b), 0.3, 0.004), lin(Math.min(a, b), 0, Math.max(a, b), 0, [[0, C1], [1, C3]]));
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

/**
 * 온보드 보기. 돌려주는 값: { node, refresh(race, durationMs), setActive(on), wake() }
 * - refresh: 랩이 끝날 때마다 부른다. durationMs 동안 차들이 새 간격으로 달려간다.
 * - running(): 레이스가 진행 중인지 (일시정지면 화면도 멈춘다)
 */
export function onboardView(world, circuit, myIds, race, running) {
  const { segs, N, hill } = buildTrack(circuit);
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
  const posText = el('div', 'ob-pos', 'P-');
  const aheadText = el('span', 'ob-ahead', '앞차 -');
  const behindText = el('span', 'ob-behind', '뒤차 -');
  const tyreRing = el('span', 'ob-tyre-ring', '?');
  const tyreText = el('span', null, '');
  const speedText = el('div', 'ob-speed', '0 km/h');
  const scText = el('div', 'ob-chip ob-sc', 'SC 세이프티카');
  const toast = el('div', 'ob-toast');
  const node = box('onboard',
    canvas,
    box('ob-hud',
      box('ob-tl', box('ob-chip', posText), scText),
      box('ob-tr', box('ob-chip ob-gaps', aheadText, el('span', 'ob-dot', ' · '), behindText)),
      box('ob-bl', box('ob-chip', tyreRing, tyreText)),
      box('ob-br', box('ob-chip', speedText)),
      toast));
  node.setAttribute('aria-hidden', 'false');

  // ---------- 차들 ----------
  const cars = new Map();
  race.cars.forEach((c, i) => {
    const t = teamById(world, c.teamId);
    cars.set(c.driverId, {
      id: c.driverId, color: t.color, color2: t.color2, me: c.driverId === myIds[0],
      rel: 0, from: 0, to: 0, prevRel: 0, rv: 0, offset: 0, vx: 0, z: 0, tz: 0,
      bias: ((i * 0.137) % 0.3) - 0.15, passCar: null, passSide: 1, brake: false, visible: true, lag: 0,
    });
  });
  const me = cars.get(myIds[0]);
  let camZ = 0; // 내 차가 있어야 할 자리 (계속 앞으로 간다)
  let speed = 0;
  let steer = 0;
  let camXs = 0;
  let bgX = 0;
  let anim = null; // { t0, dur }
  let lastLap = null;
  let lastPos = null;
  let scOn = false;
  let started = false;
  const stats = { jumps: 0, held: 0 }; // 확인용: 앞차를 못 지나 결과대로 건너뛴 횟수, 막혀 있던 프레임 수
  let camBlend = race.lap > 0 ? 1 : 0; // 0 = 그리드 전체를 높이서 보기, 1 = 내 차 뒤
  let grid = null; // 출발 그리드 표시 (칸·출발선·신호등 자리)
  let pit = null; // 내 차 피트 장면 { t0, dur, loss, lane: { z0, z1 }, boxZ, tyre, phase }
  let pitLane = null; // 피트 레인 그림 자리 (장면이 끝나도 지나갈 때까지 그린다)
  let mySpeed = 0; // 화면에 보이는 내 차 속도
  let wet = 0;
  let toastT = 0;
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

  /** 계산 결과(누적 시간)를 내 차 기준 간격(초, +면 앞)으로 바꾼다 */
  function refresh(state, durationMs = 0) {
    const sc = state.safetyCar.lapsLeft > 0 && !state.finished;
    const lapTime = circuit.baseLapTime * (sc ? world.balance.incidents.scLapFactor : 1);
    const meCar = state.cars.find((c) => c.driverId === me.id);
    const run = lastLap !== null && state.lap === lastLap + 1 && durationMs > 0;
    started = state.lap > 0;
    if (pit) finishPit(); // 지난 피트 장면이 덜 끝났으면 마무리
    const targets = new Map();
    for (const c of state.cars) {
      const v = cars.get(c.driverId);
      if (!v) continue;
      v.visible = c.status !== 'dnf';
      let target;
      if (!started) {
        // 출발 대기: 그리드 순서대로 두 줄
        target = (meCar.position - c.position) * GRID_GAP;
        v.offset = c.position % 2 ? -0.3 : 0.3;
      } else {
        target = meCar.totalTime - c.totalTime;
        // 한 바퀴 넘게 차이 나면 (랩 다운) 가까운 쪽으로
        target -= Math.round(target / lapTime) * lapTime;
      }
      targets.set(v, target);
    }
    // 내 차가 이번 랩에 피트인: 다른 차들이 한꺼번에 멀어지는 만큼(피트 손실)을 피트 장면으로 보여 준다
    let loss = 0;
    if (run && meCar && meCar.pittedThisLap && meCar.status !== 'dnf') {
      const diffs = [...targets].filter(([v]) => v !== me && v.visible).map(([v, t]) => t - v.rel).sort((a, b) => a - b);
      if (diffs.length) loss = Math.max(0, diffs[Math.floor(diffs.length / 2)]);
    }
    for (const [v, t] of targets) {
      const target = v === me ? 0 : t - loss;
      if (run && v.visible && Math.abs(target - v.rel) <= JUMP) {
        v.from = v.rel;
        v.to = target;
      } else {
        v.rel = v.from = v.to = target;
        v.passCar = null;
        v.planned = false;
      }
    }
    if (run) planPasses();
    const animDur = loss > 0 ? clamp(durationMs * 2.4, 700, 3600) : durationMs;
    if (loss > 0) {
      const t = world.tyres.compounds[meCar.tyre];
      pit = { t0: performance.now(), dur: animDur, loss, tyre: t ? t.name : '', phase: 'in' };
      const z0 = me.z + SEG * 2;
      pitLane = { z0, z1: z0 + MAX * (animDur / 1000) * 0.55 + SEG * 40, boxZ: null };
    }
    if (run) anim = { t0: performance.now(), dur: animDur };
    else {
      // 바로 옮길 때는 그림 자리도 바로 (출발 대기·건너뛰기)
      anim = null;
      for (const v of cars.values()) { v.tz = v.z = camZ + v.rel * GAP_TO_Z; v.lag = 0; }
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
      if (sc && !scOn) showToast('세이프티카 출동');
    }
    if (meCar && meCar.status === 'dnf') showToast('리타이어');
    scOn = sc;
    lastPos = meCar ? meCar.position : null;
    lastLap = state.lap;
    wet = weatherNow(world, state).wetness / 100;
    // 순위·간격·타이어 글
    const rows = getLiveStandings(state);
    const i = rows.findIndex((r) => r.car.driverId === me.id);
    if (i >= 0) {
      const row = rows[i];
      posText.textContent = `P${row.car.position}`;
      const next = rows[i + 1];
      aheadText.textContent = i === 0 ? '선두' : started && row.interval !== null ? `앞차 ${row.interval.toFixed(1)}초` : '앞차 -';
      behindText.textContent = next && next.interval !== null && started ? `뒤차 ${next.interval.toFixed(1)}초` : '뒤차 -';
      const t = world.tyres.compounds[row.car.tyre];
      tyreRing.textContent = t ? t.short : '?';
      tyreRing.style.borderColor = t ? t.color : '#888';
      tyreText.textContent = `${t ? t.name : ''} · ${row.car.tyreLaps}랩째 · 마모 ${Math.round(row.car.wear)}%`;
    }
    scText.style.display = sc ? '' : 'none';
    wake();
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
    const vis = [...cars.values()].filter((v) => v.visible);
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
    const shift = pit.loss;
    camZ -= shift * GAP_TO_Z;
    for (const v of cars.values()) {
      if (v === me) continue;
      v.rel += shift; v.from += shift; v.to += shift;
    }
    me.z = me.tz = camZ;
    pit = null;
  }

  /** 피트 장면이 끝날 때까지 남은 시간 (레이스 화면이 다음 랩을 그만큼 기다린다) */
  function holdMs() {
    return pit ? Math.max(0, pit.t0 + pit.dur - performance.now()) : 0;
  }

  // ---------- 움직임 (그림용) ----------
  const list = () => [...cars.values()].filter((c) => c.visible);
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
    const want = !started ? 0 : targetSpeed(camZ) * (scOn ? 0.55 : 1);
    const slowing = want < speed - MAX * 0.02;
    speed += (want > speed ? MAX * 0.32 : -MAX * 1.3) * dt;
    if (slowing && speed < want) speed = want;
    if (!slowing && speed > want) speed = want;
    camZ += speed * dt;
    const all = list();
    for (const c of all) c.tz = camZ + c.rel * GAP_TO_Z;
    mySpeed = speed;
    if (pit) {
      const p = clamp((now - pit.t0) / pit.dur, 0, 1);
      const phase = p < 0.3 ? 'in' : p < 0.7 ? 'stop' : 'out';
      if (phase !== pit.phase || !pit.told) {
        pit.phase = phase;
        pit.told = true;
        showToast(phase === 'in' ? '피트 레인 · 속도 제한' : phase === 'stop' ? `정비 중 · 새 ${pit.tyre}` : '피트 아웃');
      }
      if (phase === 'stop' && pitLane && pitLane.boxZ === null) pitLane.boxZ = me.z;
      me.tz = camZ - (pit.loss * pitArea(p) * GAP_TO_Z) / 0.64;
      mySpeed = speed * (1 - pitRate(p));
      if (p >= 1) finishPit();
    }
    // 3) 옆으로 어디로 갈지 (추월 줄 지키기, 차 있는 쪽으로 꺾지 않기)
    for (const r of all) {
      const line = clampLane(clamp(lineAhead(r.z) * 0.07, -0.4, 0.4) + r.bias);
      let tx = !started ? r.offset : line;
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
      // 내 차 피트: 피트 레인으로 들어갔다가 나올 때 다시 도로로
      const inPit = r === me && pit && pit.phase !== 'out';
      if (inPit) tx = PIT_X;
      const lim = inPit || (r === me && pit) ? 0.9 : r.planned ? PASS_SPEED : 0.7;
      const wantV = clamp((tx - r.offset) * 1.8, -lim, lim);
      r.vx += (wantV - r.vx) * Math.min(1, dt * 3.5);
      r.offset = r === me && (pit || r.offset > LANE_MAX) ? clamp(r.offset + r.vx * dt, -LANE_MAX, PIT_X) : clampLane(r.offset + r.vx * dt);
    }
    // 4) 나란히면 옆으로 벌리기
    for (let it = 0; it < 2; it++) {
      for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
        const A = all[i], B = all[j];
        if ((A === me || B === me) && (pit || me.offset > LANE_MAX)) continue; // 피트 레인의 내 차는 따로
        const dxo = B.offset - A.offset;
        if (Math.abs(B.tz - A.tz) >= CAR_LEN * 0.6 || Math.abs(dxo) >= CAR_SIDE) continue;
        const sg = dxo === 0 ? (A.bias < B.bias ? 1 : -1) : Math.sign(dxo);
        // 차 폭(0.38)보다 넓게 떨어져 있으면 천천히 벌리고, 더 가까우면 바로 벌린다 (옆으로 툭 튀지 않게)
        const need = Math.abs(dxo) < 0.4 ? (CAR_SIDE - Math.abs(dxo)) / 2 : Math.min((CAR_SIDE - Math.abs(dxo)) / 2, dt * 0.5);
        A.offset = clampLane(A.offset - sg * need);
        B.offset = clampLane(B.offset + sg * need);
        if (Math.abs(dxo) < 0.4 && Math.abs(B.offset - A.offset) < CAR_SIDE) {
          if (Math.abs(A.offset) >= LANE_MAX - 1e-6) B.offset = clampLane(A.offset + sg * CAR_SIDE);
          else A.offset = clampLane(B.offset - sg * CAR_SIDE);
        }
      }
    }
    // 5) 앞뒤: 같은 줄의 앞차를 뚫고 지나가지 않게 (지난 화면에서 앞에 있던 차가 먼저 자리를 잡는다)
    all.sort((a, b) => b.z - a.z);
    const placed = [];
    for (const r of all) {
      let z = r.tz;
      for (const p of placed) {
        // 앞차 바로 뒤에 붙는 경우만 (앞차가 한꺼번에 뒤로 옮겨졌거나 이미 한참 앞이면 막지 않는다)
        if (Math.abs(p.offset - r.offset) < CAR_SIDE && z > p.z - CAR_LEN && r.tz < p.z + MAX_LAG * GAP_TO_Z && r.z < p.z) z = Math.min(z, p.z - CAR_LEN);
      }
      r.lag = (r.tz - z) / GAP_TO_Z;
      const inView = r.z - me.z > -CAM_BACK && r.z - me.z < SEG * 120;
      if (r.lag > MAX_LAG) { z = r.tz; r.lag = 0; if (inView) stats.jumps++; }
      if (r.lag > 0.02 && inView) stats.held++;
      r.z = z;
      r.brake = r.lag > 0.01 || (started && curveAhead(r.z, 1, 10) > 2.2 && Math.abs(segAt(r.z).curve) < 1.5) || (!started);
      placed.push(r);
    }
    // 6) 내 차 기울기·카메라·배경
    const curve = segAt(me.z).curve;
    steer += (curve * 0.09 + me.vx * 0.7 - steer) * Math.min(1, dt * 4);
    steer = clamp(steer, -1, 1);
    camXs += (me.offset - camXs) * Math.min(1, dt * 2.5);
    bgX += curve * (speed / MAX) * dt * 60;
    me.brake = me.brake || slowing;
    updatePuffs(dt);
    speedText.textContent = `${Math.round((mySpeed / MAX) * KMH)} km/h`;
  }

  function updatePuffs(dt) {
    const sp = speed / MAX;
    let chance = sp > 0.4 ? (0.25 + Math.abs(steer) * 1.2 + (me.brake ? 0.8 : 0) + wet * 2) * dt * 30 : 0;
    while (chance > 0) {
      if (rnd() < chance) {
        const side = rnd() < 0.5 ? -1 : 1;
        puffs.push({ x: side * 0.4, y: -0.02, vx: side * (0.08 + rnd() * 0.18) - steer * 0.15, vy: 0.02 + rnd() * 0.05, life: 0, max: 0.7 + rnd() * 0.5, r: 0.05 + rnd() * 0.04 });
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
  function resize() {
    const w = node.clientWidth;
    if (!w || w === W) return;
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = w;
    H = Math.round(clamp(W * (W < 600 ? 0.92 : 0.68), 240, Math.max(240, Math.min(620, window.innerHeight * 0.72))));
    canvas.width = W * DPR;
    canvas.height = H * DPR;
    canvas.style.height = `${H}px`;
    VY = Math.min(H / 2, W * 0.31);
    CY = H * 0.86 - (CAM_DEPTH / CAM_BACK) * CAMH * VY;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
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

  function drawCar(cx, by, cw, c) {
    const h = (cw * SPR_H) / SPR_W;
    if (cw < 14) { ctx.fillStyle = c.color; ctx.fillRect(cx - cw / 2, by - h * 0.6, cw, h * 0.6); return; }
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.beginPath(); ctx.ellipse(cx, by - h * 0.01, cw * 0.56, h * 0.06, 0, 0, Math.PI * 2); ctx.fill();
    ctx.drawImage(carSprite(c.color, c.color2, c.me, c.brake), cx - cw / 2, by - h, cw, h);
  }
  function drawSprite(sp, x, y, scale, clip) {
    let px = scale * W / 2;
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, W, clip); ctx.clip();
    if (drawSceneSprite(ctx, sp, x, y, px, scene)) {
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
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, s.clip); ctx.clip();
    ctx.fillStyle = `rgba(${scene.night ? '60,66,76' : '150,156,164'},${(0.3 * (1 - f * 0.6)).toFixed(3)})`;
    ctx.beginPath(); ctx.moveTo(x1, s.p1.sy - WH * k1); ctx.lineTo(x2, s.p2.sy - WH * k2); ctx.lineTo(x2, s.p2.sy - FH * k2); ctx.lineTo(x1, s.p1.sy - FH * k1); ctx.closePath(); ctx.fill();
    const light = Math.floor(s.index / 2) % 2 === 0;
    ctx.fillStyle = fogged(dim(light ? '#d9dadc' : '#c7c9cc'), f);
    ctx.beginPath(); ctx.moveTo(x1, s.p1.sy); ctx.lineTo(x2, s.p2.sy); ctx.lineTo(x2, s.p2.sy - WH * k2); ctx.lineTo(x1, s.p1.sy - WH * k1); ctx.closePath(); ctx.fill();
    if (s.index % 3 === 0) {
      ctx.strokeStyle = fogged(dim('#6d727a'), f); ctx.lineWidth = Math.max(1, FH * k1 * 0.02);
      ctx.beginPath(); ctx.moveTo(x1, s.p1.sy - WH * k1); ctx.lineTo(x1, s.p1.sy - FH * k1); ctx.stroke();
    }
    ctx.restore();
  }

  // 피트 레인: 도로 오른쪽 옆 아스팔트 길 (들어가고 나오는 끝은 좁아진다) + 내 정비 구역 표시
  function drawPitLane(s, z0, f) {
    const a = Math.max(pitLane.z0, z0), b = Math.min(pitLane.z1, z0 + SEG);
    if (a >= b || s.p1.cz <= CAM_DEPTH) return;
    const t1 = (a - z0) / SEG, t2 = (b - z0) / SEG;
    const taper = (z) => clamp(Math.min(z - pitLane.z0, pitLane.z1 - z) / (SEG * 10), 0, 1);
    const at = (t) => ({ x: s.p1.sx + (s.p2.sx - s.p1.sx) * t, y: s.p1.sy + (s.p2.sy - s.p1.sy) * t, w: s.p1.sw + (s.p2.sw - s.p1.sw) * t });
    const A = at(t1), B = at(t2);
    const wa = 0.46 * taper(a), wb = 0.46 * taper(b);
    const ca = 1.32 + wa, cb = 1.32 + wb;
    quad(A.x + ca * A.w, A.y, wa * A.w, B.x + cb * B.w, B.y, wb * B.w, fogged(dim('#62656b'), f));
    quad(A.x + 1.3 * A.w, A.y, 0.015 * A.w, B.x + 1.3 * B.w, B.y, 0.015 * B.w, fogged(dim('#e6e6e6'), f));
    if (pitLane.boxZ !== null) {
      const z1 = pitLane.boxZ - CAR_LEN * 0.15, z2 = pitLane.boxZ + CAR_LEN * 1.05;
      const p1 = Math.max(z1, z0), p2 = Math.min(z2, z0 + SEG);
      if (p1 < p2) {
        const P = at((p1 - z0) / SEG), Q = at((p2 - z0) / SEG);
        quad(P.x + PIT_X * P.w, P.y, 0.3 * P.w, Q.x + PIT_X * Q.w, Q.y, 0.3 * Q.w, fogged(dim(me.color), f));
        quad(P.x + PIT_X * P.w, P.y, 0.24 * P.w, Q.x + PIT_X * Q.w, Q.y, 0.24 * Q.w, fogged(dim('#5a5d63'), f));
      }
    }
  }

  // 피트 차고: 피트 레인 오른쪽 건물 (문이 열린 차고가 이어진다)
  function drawGarage(s) {
    const o = 2.3, GH = 1700;
    const x1 = s.p1.sx + o * s.p1.sw, x2 = s.p2.sx + o * s.p2.sw;
    const k1 = (s.p1.scale * W) / 2, k2 = (s.p2.scale * W) / 2;
    const f = s.fogF;
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, s.clip); ctx.clip();
    ctx.fillStyle = fogged(dim('#d5d8dc'), f);
    ctx.beginPath(); ctx.moveTo(x1, s.p1.sy); ctx.lineTo(x2, s.p2.sy); ctx.lineTo(x2, s.p2.sy - GH * k2); ctx.lineTo(x1, s.p1.sy - GH * k1); ctx.closePath(); ctx.fill();
    if (s.index % 3 !== 0) {
      // 열린 차고 문 (안쪽은 어둡다)
      ctx.fillStyle = fogged(scene.night ? '#2c2a26' : '#2a2d33', f);
      ctx.beginPath(); ctx.moveTo(x1, s.p1.sy); ctx.lineTo(x2, s.p2.sy); ctx.lineTo(x2, s.p2.sy - GH * 0.62 * k2); ctx.lineTo(x1, s.p1.sy - GH * 0.62 * k1); ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = fogged(dim(s.index % 6 < 3 ? me.color : '#9aa1ab'), f);
    ctx.beginPath(); ctx.moveTo(x1, s.p1.sy - GH * 0.78 * k1); ctx.lineTo(x2, s.p2.sy - GH * 0.78 * k2); ctx.lineTo(x2, s.p2.sy - GH * 0.9 * k2); ctx.lineTo(x1, s.p1.sy - GH * 0.9 * k1); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  // 정비하는 사람들 (팀 색 옷), 바퀴를 들고 있다
  function drawCrew(cx, cy, cw, color) {
    const h = cw * 0.42, w = cw * 0.09;
    const spots = [[-0.62, 0], [0.62, 0], [-0.55, -0.32], [0.55, -0.32], [0, 0.12]];
    const bob = Math.sin(performance.now() / 90) * h * 0.03;
    spots.forEach(([dx, dy], i) => {
      const x = cx + dx * cw, y = cy + dy * h + (i % 2 ? bob : -bob);
      ctx.fillStyle = color;
      ctx.fillRect(x - w / 2, y - h * 0.75, w, h * 0.55);
      ctx.fillStyle = '#1b1d22';
      ctx.fillRect(x - w / 2, y - h * 0.22, w * 0.42, h * 0.22);
      ctx.fillRect(x + w * 0.08, y - h * 0.22, w * 0.42, h * 0.22);
      ctx.fillStyle = '#f2f2f2';
      ctx.beginPath(); ctx.arc(x, y - h * 0.85, w * 0.42, 0, Math.PI * 2); ctx.fill();
      if (i < 2) {
        ctx.fillStyle = '#141414';
        ctx.beginPath(); ctx.arc(x + dx * w * 1.2, y - h * 0.4, w * 0.75, 0, Math.PI * 2); ctx.fill();
      }
    });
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
    puffs.forEach((p) => {
      const a = 0.4 * (1 - p.life / p.max);
      const px = cx + p.x * pw, py = by + p.y * pw, r = p.r * pw;
      const rg = ctx.createRadialGradient(px, py, 0, px, py, r);
      rg.addColorStop(0, `rgba(225,225,222,${a.toFixed(3)})`); rg.addColorStop(1, 'rgba(225,225,222,0)');
      ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill();
    });
  }

  const buckets = [];
  for (let m = 0; m < DRAW; m++) buckets.push([]);
  function render() {
    drawBackdrop(ctx, W, H, CY, bgX, scene);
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
    const camX = camXs * ROAD * kc;
    if (grid && camBlend >= 1 && camPos > grid.max) grid = null;
    if (pitLane && !pit && camPos > pitLane.z1) pitLane = null;
    let x = 0;
    let dx = -(base.curve * basePct);
    let maxy = H;
    buckets.forEach((b) => { b.length = 0; });
    for (const c of cars.values()) {
      if (!c.visible) continue;
      const m = Math.floor(c.z / SEG) - baseAbs;
      if (m >= 0 && m < DRAW) buckets[m].push(c);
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
      // 런오프 (아스팔트 띠). 시가지는 없고 연석 바로 밖이 벽
      if (scene.runoff) quad(s.p1.sx, s.p1.sy, s.p1.sw * 1.45, s.p2.sx, s.p2.sy, s.p2.sw * 1.45, fogged(scene.runoff[light ? 0 : 1], f));
      // 연석
      const kerb = s.kerb ? (light ? '#d8322f' : '#f2f2f2') : light ? '#eeeeee' : '#7a7d83';
      quad(s.p1.sx, s.p1.sy, s.p1.sw * 1.14, s.p2.sx, s.p2.sy, s.p2.sw * 1.14, fogged(dim(kerb), f));
      quad(s.p1.sx, s.p1.sy, s.p1.sw, s.p2.sx, s.p2.sy, s.p2.sw, fogged(scene.road[light ? 0 : 1], f));
      if (light) {
        quad(s.p1.sx, s.p1.sy, s.p1.sw * 0.015, s.p2.sx, s.p2.sy, s.p2.sw * 0.015, fogged(dim('#e6e6e6'), f));
        quad(s.p1.sx - s.p1.sw * 0.5, s.p1.sy, s.p1.sw * 0.01, s.p2.sx - s.p2.sw * 0.5, s.p2.sy, s.p2.sw * 0.01, fogged(dim('#c9c9c9'), f));
        quad(s.p1.sx + s.p1.sw * 0.5, s.p1.sy, s.p1.sw * 0.01, s.p2.sx + s.p2.sw * 0.5, s.p2.sy, s.p2.sw * 0.01, fogged(dim('#c9c9c9'), f));
      }
      if (grid && z0 + SEG > grid.min && z0 < grid.max) drawDecals(s, z0, f);
      if (pitLane && z0 + SEG > pitLane.z0 && z0 < pitLane.z1) drawPitLane(s, z0, f);
      if (s.skid !== undefined) {
        const sa = `rgba(28,28,32,${(0.32 * (1 - f)).toFixed(3)})`;
        [0, 0.2].forEach((d0) => {
          const o1 = s.skid + d0, o2 = s.skid + d0 + 0.015;
          quad(s.p1.sx + o1 * s.p1.sw, s.p1.sy, s.p1.sw * 0.013, s.p2.sx + o2 * s.p2.sw, s.p2.sy, s.p2.sw * 0.013, sa);
        });
      }
      maxy = s.p2.sy;
    }
    // 뒤에서 앞으로: 표지판·광고판·차
    for (let m = drawn.length - 1; m > 0; m--) {
      const s = drawn[m];
      if (s.p1.cz <= CAM_DEPTH) continue;
      const z0 = (baseAbs + m) * SEG;
      const inPitZone = pitLane && z0 + SEG > pitLane.z0 && z0 < pitLane.z1;
      if (s.fence && s.p2.cz > CAM_DEPTH && !(inPitZone && s.fence > 0)) drawFence(s, s.fence);
      if (scene.wall && s.p2.cz > CAM_DEPTH) { drawWall(s, -1); drawWall(s, 1); }
      if (inPitZone && s.p2.cz > CAM_DEPTH) { if (!scene.wall) drawWall(s, 1, 1.27); drawGarage(s); }
      if (grid && grid.startZ >= z0 && grid.startZ < z0 + SEG) drawStartLights(s);
      for (const sp of s.sprites) if (!(inPitZone && sp.offset > 1.2 && sp.offset < 3)) drawSprite(sp, s.p1.sx + (s.p1.scale * sp.offset * ROAD * W) / 2, s.p1.sy, s.p1.scale, s.clip);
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
          const bounce = Math.sin(performance.now() / 70) * (speed / MAX) * cw * 0.003;
          ctx.translate(cx, cy + bounce);
          ctx.rotate(steer * 0.035);
          drawCar(0, 0, cw, c);
          ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
          drawPuffs(cx, cy, cw);
          if (camBlend < 1) drawMeMarker(cx, cy - (cw * SPR_H) / SPR_W, 1 - camBlend);
          if (pit && pit.phase === 'stop') drawCrew(cx, cy, cw, c.color);
          ctx.restore();
          continue;
        }
        drawCar(cx, cy, cw, c);
        if (cw > 50 && started && (c.brake || Math.abs(segAt(c.z).curve) > 1 || wet > 0.2)) {
          [-0.42, 0.42].forEach((o) => {
            const rg = ctx.createRadialGradient(cx + o * cw, cy, 0, cx + o * cw, cy, cw * 0.18);
            rg.addColorStop(0, 'rgba(225,225,222,0.35)'); rg.addColorStop(1, 'rgba(225,225,222,0)');
            ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(cx + o * cw, cy, cw * 0.18, 0, Math.PI * 2); ctx.fill();
          });
        }
        ctx.restore();
      }
    }
    // 젖은 노면: 화면 전체를 흐리고 어둡게
    if (wet > 0) {
      ctx.fillStyle = `rgba(70,80,92,${(0.3 * Math.min(1, wet)).toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }
  }

  // ---------- 매 프레임 ----------
  function frame(now) {
    raf = 0;
    if (!active || !document.body.contains(node)) { last = 0; return; }
    resize();
    if (!W) { last = 0; return; }
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    // 일시정지여도 지난 랩의 움직임은 끝까지 보여 준다
    const moving = running() || !!anim || (started && camBlend < 1);
    if (moving) update(dt, now);
    if (started && camBlend < 1) camBlend = Math.min(1, camBlend + dt / CAM_MOVE);
    if (toastT > 0) {
      toastT -= dt;
      if (toastT <= 0) toast.className = 'ob-toast';
    }
    render();
    if (moving || toastT > 0) raf = requestAnimationFrame(frame);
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

  refresh(race, 0);
  // 확인용: 화면 속 차 자리 (겹침 검사에 쓴다)
  node.obStats = () => ({ ...stats });
  node.obCars = () => [...cars.values()].filter((c) => c.visible).map((c) => ({ id: c.id, z: c.z, tz: c.tz, x: c.offset, me: c.me }));
  return { node, refresh, setActive, wake, holdMs };
}
