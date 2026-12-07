// 온보드 보기의 서킷별 배경 (5단계-13): 사막 / 시가지 / 숲·초원 / 산, 그리고 밤 경기.
// 서킷마다 어떤 배경인지는 world.json 서킷의 scene({ theme, night })에 적는다. 이 파일은 색과 그리는 방법만 가진다.
// 실제 건물·광고·로고를 베끼지 않고 단순한 모양으로만 그린다 (CLAUDE.md 저작권 규칙).

export const THEMES = ['desert', 'city', 'green', 'mountain'];

function hex(c) { return [parseInt(c.substr(1, 2), 16), parseInt(c.substr(3, 2), 16), parseInt(c.substr(5, 2), 16)]; }
function toHex(a) { return `#${a.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`; }
/** 색을 어둡게(k<0) 또는 밝게(k>0) */
export function tone(c, k) {
  const a = hex(c);
  return toHex(a.map((v) => (k < 0 ? v * (1 + k) : v + (255 - v) * k)));
}

// 낮 색. 밤에는 sceneFor가 땅·도로를 어둡게 바꾼다
const DAY = {
  desert: {
    sky: ['#93c9c9', '#cfe4da', '#eef0e2'], fog: '#ece9d6',
    ground: ['#e7ca97', '#e0c18b'], runoff: ['#aaa598', '#a39e91'],
    layers: [['#c2c5ba', 0.07, 0.035, 230, 0.1], ['#e8cb95', 0.035, 0.045, 140, 0.22], ['#dfbd84', 0.005, 0.035, 75, 0.42]],
  },
  green: {
    sky: ['#7fb3e0', '#b9d6ec', '#e4eef0'], fog: '#dde8ea',
    ground: ['#6aa24f', '#62994a'], runoff: ['#9a9c98', '#939590'],
    layers: [['#9dbcb3', 0.06, 0.04, 210, 0.1], ['#5f9250', 0.03, 0.03, 120, 0.22], ['#4f8243', 0.004, 0.022, 60, 0.42]],
    treeLine: '#3f6f3a',
  },
  mountain: {
    sky: ['#76aee0', '#b3d3ec', '#e6eff2'], fog: '#dfe8ee',
    ground: ['#6aa24f', '#62994a'], runoff: ['#9a9c98', '#939590'],
    mountains: ['#aab8c9', '#8193a9'],
    layers: [['#6c9a5c', 0.025, 0.03, 120, 0.22], ['#4f8243', 0.004, 0.022, 60, 0.42]],
    treeLine: '#3f6f3a',
  },
  city: {
    sky: ['#86b2d6', '#c4d8e6', '#eceee9'], fog: '#dde1e5',
    ground: ['#7d8087', '#777a81'], runoff: null,
    skyline: ['#a9b4c0', '#8592a1'],
  },
};

/** 서킷의 배경 정보 (scene이 없으면 사막 낮) */
export function sceneFor(circuit) {
  const sc = circuit.scene || {};
  const theme = THEMES.includes(sc.theme) ? sc.theme : 'desert';
  const night = !!sc.night;
  const d = DAY[theme];
  const dim = (c) => (night ? tone(c, -0.5) : c);
  return {
    theme,
    night,
    sky: night ? ['#050a1a', '#101b36', '#26304a'] : d.sky,
    fog: night ? '#171e2e' : d.fog,
    ground: d.ground.map(dim),
    runoff: d.runoff ? d.runoff.map((c) => (night ? tone(c, -0.35) : c)) : null,
    road: night ? ['#4a4d53', '#45484e'] : ['#5d6066', '#575a60'],
    wall: theme === 'city', // 시가지: 연석 바로 밖이 방호벽
    layers: (d.layers || []).map(([c, ...rest]) => [night ? tone(c, -0.65) : c, ...rest]),
    mountains: d.mountains ? d.mountains.map((c) => (night ? tone(c, -0.7) : c)) : null,
    treeLine: d.treeLine ? (night ? tone(d.treeLine, -0.6) : d.treeLine) : null,
    skyline: d.skyline ? d.skyline.map((c) => (night ? tone(c, -0.72) : c)) : null,
  };
}

/** 길가 물건 놓기 (트랙을 만들 때 한 번). segs[i].sprites에 넣는다 */
export function placeScenery(segs, scene) {
  const N = segs.length;
  // 관중석: 넓어서 커브 안쪽에 두면 멀리 휘어 들어가는 도로 위에 겹쳐 보인다.
  // 120구간마다 앞뒤 40구간 안에서 도로가 그쪽으로 가장 덜 휘는 자리·쪽을 고른다 (보통 직선이나 커브 바깥)
  const stands = new Map();
  const inward = (i, side) => {
    let bad = 0;
    for (let j = i - 8; j < i + 60; j++) bad += Math.max(0, segs[((j % N) + N) % N].curve * side);
    return bad;
  };
  for (let c = 60; c < N - 20; c += 120) {
    let best = null;
    for (let i = Math.max(0, c - 40); i <= Math.min(N - 1, c + 40); i += 2) {
      for (const side of [-1, 1]) {
        const bad = inward(i, side);
        if (!best || bad < best.bad) best = { i, side, bad };
      }
    }
    stands.set(best.i, best.side);
  }
  for (let i = 0; i < N; i++) {
    const s = segs[i];
    const side = Math.floor(i / 45) % 2 ? 1 : -1;
    if (scene.theme === 'city') {
      // 벽 밖 건물 (양쪽, 높이·색이 조금씩 다르다), 벽 위 가로등
      if (i % 7 === 0) s.sprites.push({ type: 'building', offset: -(2.5 + (i % 3) * 0.25), h: 2600 + ((i * 37) % 7) * 600, w: 2600 + ((i * 13) % 4) * 400, v: i % 5 });
      if (i % 7 === 3) s.sprites.push({ type: 'building', offset: 2.5 + (i % 4) * 0.2, h: 2400 + ((i * 53) % 8) * 550, w: 2500 + ((i * 7) % 5) * 350, v: (i + 2) % 5 });
      if (i % 12 === 6) s.sprites.push({ type: 'lamp', offset: -1.3 }, { type: 'lamp', offset: 1.3 });
      if (stands.has(i)) s.sprites.push({ type: 'stand', offset: stands.get(i) * 2.0, w: 3000 });
    } else {
      if (i % 14 === 0) s.sprites.push({ type: 'ad', color: i % 28 ? '#2b6cb0' : '#c53030', offset: -1.9 });
      if (i % 14 === 7) s.sprites.push({ type: 'ad', color: i % 28 === 7 ? '#2f855a' : '#b7791f', offset: 1.9 });
      if (scene.theme === 'desert') {
        if (i % 45 === 10) s.sprites.push({ type: 'billboard', style: Math.floor(i / 45) % 4, offset: side * (3.4 + (i % 7) * 0.3) });
        if (i % 110 === 55) s.sprites.push({ type: 'sign', offset: 2.25 });
      } else {
        // 숲·초원·산: 나무 두 줄, 관중석, 가끔 광고판
        if (i % 6 === 2) s.sprites.push({ type: 'tree', offset: (i % 12 === 2 ? -1 : 1) * (2.5 + ((i * 7) % 5) * 0.35), v: i % 3 });
        if (i % 5 === 0) s.sprites.push({ type: 'tree', offset: (i % 10 === 0 ? 1 : -1) * (4.2 + ((i * 3) % 4) * 0.5), v: (i + 1) % 3 });
        if (stands.has(i)) s.sprites.push({ type: 'stand', offset: stands.get(i) * 2.6, w: 3600 });
        if (i % 90 === 30) s.sprites.push({ type: 'billboard', style: Math.floor(i / 90) % 4, offset: -side * 3.6 });
      }
      if (scene.night && i % 10 === 5) s.sprites.push({ type: 'lamp', offset: (i % 20 === 5 ? -1 : 1) * 1.65 });
    }
    if (i % 170 === 85) s.sprites.push({ type: 'gantry', offset: 0 });
    // 철망 펜스: 시가지는 방호벽으로 따로 그린다
    s.fence = scene.theme === 'city' ? 0 : Math.floor(i / 70) % 3 === 0 ? 0 : Math.floor(i / 70) % 3 === 1 ? 1 : -1;
  }
}

// 하늘의 별 (밤): 늘 같은 자리
const STARS = [];
for (let i = 0; i < 70; i++) STARS.push([((i * 7919) % 1000) / 1000, ((i * 104729) % 1000) / 1000, (i % 3) + 1]);
const CLOUDS = [[0.08, 0.1, 0.22], [0.35, 0.05, 0.3], [0.62, 0.13, 0.2], [0.85, 0.06, 0.26], [1.1, 0.11, 0.24]];

/** 하늘과 먼 배경 (모래 언덕·숲·산·도시 윤곽) */
export function drawBackdrop(ctx, W, H, CY, bgX, scene) {
  const g = ctx.createLinearGradient(0, 0, 0, CY);
  g.addColorStop(0, scene.sky[0]); g.addColorStop(0.6, scene.sky[1]); g.addColorStop(1, scene.sky[2]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  if (scene.night) {
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    for (const [sx, sy, r] of STARS) ctx.fillRect(sx * W, sy * CY * 0.75, r * 0.6, r * 0.6);
    // 경기장 조명에 밝아진 지평선
    const glow = ctx.createLinearGradient(0, CY * 0.7, 0, CY);
    glow.addColorStop(0, 'rgba(255,200,120,0)'); glow.addColorStop(1, 'rgba(255,200,120,0.18)');
    ctx.fillStyle = glow; ctx.fillRect(0, CY * 0.7, W, CY * 0.3);
  } else {
    CLOUDS.forEach((c) => {
      const span = W * 1.4;
      const cx = ((((c[0] * W - bgX * 0.06) % span) + span) % span) - W * 0.2;
      const cy = H * c[1], r = W * c[2];
      ctx.save(); ctx.translate(cx, cy); ctx.scale(1, 0.28);
      const rg = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
      rg.addColorStop(0, 'rgba(255,255,255,0.75)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    });
  }
  if (scene.mountains) {
    peaks(ctx, W, H, CY - H * 0.02, H * 0.2, 260, bgX * 0.05, scene.mountains[0]);
    peaks(ctx, W, H, CY - H * 0.01, H * 0.13, 170, bgX * 0.09 + 400, scene.mountains[1]);
  }
  if (scene.skyline) {
    skyline(ctx, W, H, CY, H * 0.16, bgX * 0.08, scene.skyline[0], scene.night, 11);
    skyline(ctx, W, H, CY, H * 0.1, bgX * 0.16 + 300, scene.skyline[1], scene.night, 29);
  }
  scene.layers.forEach(([color, base, amp, wave, spd]) => layer(ctx, W, H, CY - H * base, H * amp, wave, bgX * spd, color));
  if (scene.treeLine) bumps(ctx, W, H, CY - H * 0.012, H * 0.03, bgX * 0.3, scene.treeLine);
}

function layer(ctx, W, H, baseY, amp, wave, shift, color) {
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.moveTo(0, H);
  for (let x = 0; x <= W; x += 8) {
    const u = x + shift;
    ctx.lineTo(x, baseY - amp * (0.6 + 0.4 * Math.sin(u / wave) + 0.25 * Math.sin(u / (wave * 0.37))));
  }
  ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
}
// 뾰족한 산
function peaks(ctx, W, H, baseY, amp, wave, shift, color) {
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.moveTo(0, H);
  for (let x = 0; x <= W; x += 6) {
    const u = (x + shift) / wave;
    const t = Math.abs(Math.sin(u)) ** 0.7 * 0.65 + Math.abs(Math.sin(u * 2.3 + 1)) ** 1.5 * 0.35;
    ctx.lineTo(x, baseY - amp * t);
  }
  ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
}
// 숲 가장자리 (작은 둥근 나무 윤곽이 이어진 모양)
function bumps(ctx, W, H, baseY, amp, shift, color) {
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.moveTo(0, H);
  for (let x = 0; x <= W; x += 4) {
    const u = x + shift;
    ctx.lineTo(x, baseY - amp * (0.5 + 0.5 * Math.abs(Math.sin(u / 9)) + 0.3 * Math.sin(u / 41)));
  }
  ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
}
// 도시 윤곽 (건물 높이는 자리마다 늘 같다). 밤이면 창문 불빛
function skyline(ctx, W, H, CY, maxH, shift, color, night, salt) {
  const bw = Math.max(18, W * 0.045);
  const first = Math.floor(shift / bw);
  for (let k = first; k * bw - shift < W; k++) {
    const r = (((k * 2654435761 + salt * 97) >>> 0) % 1000) / 1000;
    const h = maxH * (0.35 + 0.65 * r);
    const x = k * bw - shift;
    const w = bw * (0.75 + 0.25 * ((r * 7) % 1));
    ctx.fillStyle = color;
    ctx.fillRect(x, CY - h, w, h + 2);
    if (night && w > 10) {
      ctx.fillStyle = 'rgba(255,214,140,0.55)';
      for (let wy = CY - h + 4; wy < CY - 4; wy += 7) {
        for (let wx = x + 3; wx < x + w - 3; wx += 6) {
          if ((((wx * 31 + wy * 17 + k) >>> 0) % 5) < 2) ctx.fillRect(wx, wy, 2, 3);
        }
      }
    }
  }
}

const BUILD = ['#c9c2b5', '#a9b2bd', '#d8d2c4', '#8f9aa6', '#b8a58e'];
const TREE = [['#2f6b34', '#3d7f3f'], ['#356f2e', '#4a8a3a'], ['#2a5f3a', '#3b7a4a']];

/**
 * 배경 테마의 길가 물건 그리기. 그렸으면 true.
 * x, y: 땅에 닿는 자리(화면), px: 1 거리 단위가 화면에서 몇 px인지
 */
export function drawSceneSprite(ctx, sp, x, y, px, scene) {
  const night = scene.night;
  if (sp.type === 'tree') {
    const h = 1500 * px, w = 900 * px;
    if (h < 2) return true;
    const [dark, light] = TREE[sp.v].map((c) => (night ? tone(c, -0.6) : c));
    ctx.fillStyle = night ? '#2b2118' : '#5b4630';
    ctx.fillRect(x - w * 0.06, y - h * 0.35, w * 0.12, h * 0.35);
    ctx.fillStyle = dark;
    ctx.beginPath(); ctx.ellipse(x, y - h * 0.55, w * 0.5, h * 0.34, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = light;
    ctx.beginPath(); ctx.ellipse(x - w * 0.12, y - h * 0.68, w * 0.3, h * 0.2, 0, 0, Math.PI * 2); ctx.fill();
    return true;
  }
  if (sp.type === 'building') {
    const w = sp.w * px, h = sp.h * px;
    if (h < 2) return true;
    const base = night ? tone(BUILD[sp.v], -0.7) : BUILD[sp.v];
    ctx.fillStyle = base;
    ctx.fillRect(x - w / 2, y - h, w, h);
    ctx.fillStyle = tone(base, -0.25);
    ctx.fillRect(x - w / 2, y - h, w, h * 0.04);
    // 창문 (가까울 때만)
    if (w > 30) {
      const cols = 5, rows = Math.max(3, Math.round(sp.h / 520));
      const cw = w / (cols * 2 + 1), rh = (h * 0.9) / (rows * 2 + 1);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const lit = night && ((r * 7 + c * 3 + sp.v) % 4) < 2;
          ctx.fillStyle = lit ? 'rgba(255,214,140,0.85)' : night ? 'rgba(20,26,40,0.8)' : 'rgba(60,80,105,0.45)';
          ctx.fillRect(x - w / 2 + cw * (c * 2 + 1), y - h + h * 0.08 + rh * (r * 2 + 1), cw, rh);
        }
      }
    }
    return true;
  }
  if (sp.type === 'lamp') {
    const h = 1900 * px, pw = Math.max(1, 60 * px);
    if (h < 3) return true;
    const dir = sp.offset < 0 ? 1 : -1; // 도로 쪽으로 팔을 뻗는다
    ctx.fillStyle = night ? '#3a3f48' : '#6a7078';
    ctx.fillRect(x - pw / 2, y - h, pw, h);
    ctx.fillRect(Math.min(x, x + dir * h * 0.18), y - h, h * 0.18, pw);
    const hx = x + dir * h * 0.18, hy = y - h + pw;
    ctx.fillStyle = night ? '#fff3d6' : '#cfd3d8';
    ctx.fillRect(hx - h * 0.05, hy, h * 0.1, pw * 1.2);
    if (night && h > 8) {
      const r = h * 0.45;
      const rg = ctx.createRadialGradient(hx, hy, 0, hx, hy, r);
      rg.addColorStop(0, 'rgba(255,236,190,0.55)'); rg.addColorStop(1, 'rgba(255,236,190,0)');
      ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(hx, hy, r, 0, Math.PI * 2); ctx.fill();
    }
    return true;
  }
  if (sp.type === 'stand') {
    // 관중석: 비스듬한 계단 + 지붕 + 관중 점
    const w = (sp.w || 4200) * px, h = 1500 * px;
    if (h < 3) return true;
    ctx.fillStyle = night ? '#2b2f37' : '#8b9099';
    ctx.beginPath();
    ctx.moveTo(x - w / 2, y); ctx.lineTo(x + w / 2, y); ctx.lineTo(x + w / 2, y - h); ctx.lineTo(x - w / 2, y - h * 0.35);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = night ? '#1b1e24' : '#e9ecef';
    ctx.fillRect(x - w / 2 - w * 0.02, y - h * 1.12, w * 1.04, h * 0.08);
    if (w > 40) {
      const cols = ['#d94848', '#f2c230', '#3b82c4', '#f4f1ea', '#38a169'];
      const rows = 5, per = 16;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < per; c++) {
          const u = (c + 0.5) / per;
          const top = y - h * 0.35 - (h * 0.65) * u;
          const yy = y - (y - top) * ((r + 0.6) / (rows + 0.4));
          ctx.fillStyle = cols[(r * 3 + c) % cols.length];
          ctx.fillRect(x - w / 2 + w * u - w * 0.012, yy, w * 0.024, h * 0.05);
        }
      }
    }
    return true;
  }
  if (sp.type === 'yacht') {
    // 요트: 흰 배 + 돛대
    const w = 1700 * px, h = 420 * px;
    if (w < 3) return true;
    ctx.fillStyle = night ? '#9aa3ad' : '#f4f6f8';
    ctx.beginPath(); ctx.moveTo(x - w / 2, y - h); ctx.lineTo(x + w / 2, y - h); ctx.lineTo(x + w * 0.38, y); ctx.lineTo(x - w * 0.42, y); ctx.closePath(); ctx.fill();
    ctx.fillStyle = night ? '#6d7680' : '#d7dde3';
    ctx.fillRect(x - w * 0.22, y - h * 1.7, w * 0.4, h * 0.7);
    ctx.fillStyle = night ? '#ffd98a' : '#3f5a75';
    ctx.fillRect(x - w * 0.18, y - h * 1.5, w * 0.32, h * 0.25);
    ctx.fillStyle = night ? '#5b636c' : '#8d96a0';
    ctx.fillRect(x + w * (sp.v - 1) * 0.12 - Math.max(0.5, 20 * px), y - h * (4.5 + sp.v), Math.max(1, 40 * px), h * (3.5 + sp.v));
    return true;
  }
  if (sp.type === 'castle') {
    // 옛 성벽: 모래색 돌벽 + 위쪽 톱니 모양
    const w = 1500 * px, h = 2300 * px;
    if (h < 2) return true;
    const c = night ? tone('#c8b38a', -0.6) : sp.v ? '#c8b38a' : '#bea97f';
    ctx.fillStyle = c;
    ctx.fillRect(x - w / 2, y - h, w, h);
    const tw = w / 5;
    for (let k = 0; k < 5; k += 2) ctx.fillRect(x - w / 2 + k * tw, y - h - h * 0.1, tw, h * 0.1);
    ctx.fillStyle = tone(c, -0.25);
    for (let r = 1; r < 5; r++) ctx.fillRect(x - w / 2, y - h + (h * r) / 5, w, Math.max(0.5, h * 0.012));
    return true;
  }
  if (sp.type === 'neon') {
    // 화려한 건물: 밤에 가장자리·띠가 여러 색 불빛
    const w = 2600 * px, h = sp.h * px;
    if (h < 2) return true;
    const NEON = ['#ff3fa4', '#36e0ff', '#ffcf3a', '#9b6bff'];
    ctx.fillStyle = night ? '#141826' : '#a9b2bd';
    ctx.fillRect(x - w / 2, y - h, w, h);
    ctx.fillStyle = NEON[sp.v];
    const lw = Math.max(1, 70 * px);
    ctx.fillRect(x - w / 2, y - h, lw, h); ctx.fillRect(x + w / 2 - lw, y - h, lw, h);
    for (let r = 1; r < 4; r++) ctx.fillRect(x - w / 2, y - h + (h * r) / 4, w, lw);
    ctx.fillStyle = NEON[(sp.v + 1) % 4];
    ctx.fillRect(x - w * 0.3, y - h * 0.12, w * 0.6, h * 0.06);
    return true;
  }
  if (sp.type === 'bridge') {
    // 도로 위를 가로지르는 다리. hotel: 불빛 띠가 있는 건물형 다리
    const half = 2000 * 1.9 * px, top = (sp.style === 'hotel' ? 3600 : 2000) * px, deck = (sp.style === 'hotel' ? 1500 : 420) * px;
    if (deck < 1) return true;
    const pil = 220 * px;
    ctx.fillStyle = night ? '#3a3f48' : '#9aa0a8';
    ctx.fillRect(x - half * 0.92 - pil / 2, y - top, pil, top);
    ctx.fillRect(x + half * 0.92 - pil / 2, y - top, pil, top);
    ctx.fillStyle = night ? '#2a2e36' : '#b9bec5';
    ctx.fillRect(x - half * 1.6, y - top - deck, half * 3.2, deck);
    ctx.fillStyle = night ? '#1b1e24' : '#7f858d';
    ctx.fillRect(x - half * 1.6, y - top - deck * 0.12, half * 3.2, deck * 0.12);
    if (sp.style === 'hotel') {
      ctx.fillStyle = night ? 'rgba(130,90,255,0.9)' : 'rgba(80,120,170,0.6)';
      for (let r = 0; r < 3; r++) ctx.fillRect(x - half * 1.6, y - top - deck + deck * (0.15 + r * 0.25), half * 3.2, deck * 0.08);
    } else {
      ctx.fillStyle = night ? '#4a505a' : '#d8dce0';
      ctx.fillRect(x - half * 1.6, y - top - deck - deck * 0.35, half * 3.2, deck * 0.1);
    }
    return true;
  }
  if (sp.type === 'landmark') return drawLandmark(ctx, sp, x, y, px, night);
  return false;
}

// 멀리 보이는 큰 건물·지형 (단순한 모양만. 실제 건물의 로고·디자인을 베끼지 않는다)
function drawLandmark(ctx, sp, x, y, px, night) {
  const k = sp.kind;
  if (k === 'wheel') {
    // 관람차
    const r = 4200 * px, cy = y - r * 1.25;
    if (r < 2) return true;
    ctx.strokeStyle = night ? '#e8e3ff' : '#d9dde2'; ctx.lineWidth = Math.max(1, 90 * px);
    ctx.beginPath(); ctx.moveTo(x - r * 0.5, y); ctx.lineTo(x, cy); ctx.lineTo(x + r * 0.5, y); ctx.stroke();
    ctx.beginPath(); ctx.arc(x, cy, r, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = Math.max(0.5, 30 * px);
    ctx.beginPath();
    for (let a = 0; a < 16; a++) { const t = (a / 16) * Math.PI * 2; ctx.moveTo(x, cy); ctx.lineTo(x + Math.cos(t) * r, cy + Math.sin(t) * r); }
    ctx.stroke();
    ctx.fillStyle = night ? '#ffd36a' : '#e0525a';
    for (let a = 0; a < 16; a++) { const t = (a / 16) * Math.PI * 2; ctx.fillRect(x + Math.cos(t) * r - 120 * px, cy + Math.sin(t) * r - 90 * px, 240 * px, 180 * px); }
    return true;
  }
  if (k === 'tower') {
    // 높은 전망탑
    const h = 11000 * px, w = 380 * px;
    if (h < 3) return true;
    ctx.fillStyle = night ? '#323846' : '#c9ced6';
    ctx.beginPath(); ctx.moveTo(x - w * 1.6, y); ctx.lineTo(x - w * 0.5, y - h); ctx.lineTo(x + w * 0.5, y - h); ctx.lineTo(x + w * 1.6, y); ctx.closePath(); ctx.fill();
    ctx.fillStyle = night ? '#5a6275' : '#a7aeb8';
    ctx.fillRect(x - w * 2.4, y - h * 0.86, w * 4.8, h * 0.07);
    if (night) { ctx.fillStyle = '#ffd98a'; ctx.fillRect(x - w * 2.2, y - h * 0.83, w * 4.4, h * 0.015); ctx.fillStyle = '#ff4040'; ctx.fillRect(x - w * 0.3, y - h - w, w * 0.6, w); }
    return true;
  }
  if (k === 'stadium') {
    // 큰 경기장 관중석 (높고 넓다)
    const w = 9000 * px, h = 3400 * px;
    if (h < 3) return true;
    ctx.fillStyle = night ? '#2b2f37' : '#8b9099';
    ctx.beginPath(); ctx.moveTo(x - w / 2, y); ctx.lineTo(x + w / 2, y); ctx.lineTo(x + w * 0.45, y - h); ctx.lineTo(x - w * 0.45, y - h); ctx.closePath(); ctx.fill();
    ctx.fillStyle = night ? '#1b1e24' : '#eef0f2';
    ctx.fillRect(x - w * 0.5, y - h * 1.1, w, h * 0.1);
    if (w > 40) {
      const cols = ['#d94848', '#f2c230', '#3b82c4', '#f4f1ea', '#38a169', '#e07b2a'];
      for (let r = 0; r < 8; r++) for (let c = 0; c < 30; c++) {
        ctx.fillStyle = cols[(r * 5 + c * 3) % cols.length];
        ctx.fillRect(x - w * 0.46 + (w * 0.92 * c) / 30, y - h * 0.08 - (h * 0.84 * r) / 8, w * 0.016, h * 0.045);
      }
    }
    return true;
  }
  if (k === 'sphere') {
    // 큰 공 모양 건물 (밤에 여러 색으로 빛난다)
    const r = 3600 * px, cy = y - r * 1.05;
    if (r < 2) return true;
    const g = ctx.createRadialGradient(x - r * 0.3, cy - r * 0.3, r * 0.1, x, cy, r);
    g.addColorStop(0, night ? '#ffe36a' : '#e9eef4'); g.addColorStop(0.5, night ? '#ff4fa0' : '#b9c6d6'); g.addColorStop(1, night ? '#3b4bff' : '#8796aa');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, cy, r, 0, Math.PI * 2); ctx.fill();
    return true;
  }
  if (k === 'oldbank') {
    // 옛 고속 뱅크 (비스듬한 콘크리트 벽, 지금은 쓰지 않는다)
    const w = 7000 * px, h = 1900 * px;
    if (h < 2) return true;
    ctx.fillStyle = night ? '#3a3d42' : '#b7b2a6';
    ctx.beginPath(); ctx.moveTo(x - w / 2, y); ctx.lineTo(x + w / 2, y); ctx.lineTo(x + w * 0.42, y - h); ctx.lineTo(x - w * 0.5, y - h * 0.55); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = night ? '#55595f' : '#8d887d'; ctx.lineWidth = Math.max(1, 50 * px);
    ctx.beginPath(); ctx.moveTo(x - w * 0.5, y - h * 0.55); ctx.lineTo(x + w * 0.42, y - h); ctx.stroke();
    return true;
  }
  if (k === 'dunes') {
    // 모래 언덕 + 풀
    const w = 9000 * px, h = 1800 * px;
    if (h < 2) return true;
    ctx.fillStyle = night ? '#5c553f' : '#e4d39e';
    ctx.beginPath(); ctx.ellipse(x, y, w / 2, h, 0, Math.PI, Math.PI * 2); ctx.fill();
    ctx.fillStyle = night ? '#3b4a30' : '#9bb36a';
    for (let c = 0; c < 9; c++) ctx.fillRect(x - w * 0.4 + (w * 0.8 * c) / 9, y - h * (0.55 + 0.3 * Math.sin(c * 1.7)), w * 0.03, h * 0.12);
    return true;
  }
  return true;
}
