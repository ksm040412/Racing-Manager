// 레이스 화면의 서킷 맵: world.json 서킷의 map(직접 그린 단순한 윤곽 점 목록) 위에 차를 점으로 보여준다.
// 공식 지도 그림이 아니라 점 몇십 개를 이은 대략적인 모양이다 (CLAUDE.md 저작권 규칙).
// 차 위치는 sim(getTrackMap)의 fraction(선두와의 간격을 한 바퀴 비율로)으로 정하고, 이 파일은 그리기만 한다.
// 랩이 넘어갈 때는 모든 점이 한 바퀴를 달려 새 자리로 간다 (기기의 "동작 줄이기"가 켜져 있으면 바로 옮김).
import { el, box } from './dom.js';
import { teamById } from './format.js';
import { getTrackMap } from '../sim/race.js';

const NS = 'http://www.w3.org/2000/svg';

export function svgEl(tag, attrs) {
  const node = document.createElementNS(NS, tag);
  for (const k of Object.keys(attrs)) node.setAttribute(k, attrs[k]);
  return node;
}

/** 점 목록을 부드러운 닫힌 곡선으로 (Catmull-Rom → 베지어) */
export function smoothPath(pts) {
  const n = pts.length;
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C${c1x.toFixed(2)},${c1y.toFixed(2)} ${c2x.toFixed(2)},${c2y.toFixed(2)} ${p2[0]},${p2[1]}`;
  }
  return `${d}Z`;
}

function reducedMotion() {
  return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

/**
 * 서킷 맵. 돌려주는 값: { node, refresh(race, durationMs) }
 * durationMs: 랩이 넘어갔을 때 한 바퀴 달리는 데 쓸 시간 (0이면 바로 옮김)
 */
export function trackMap(world, circuit, myIds, race) {
  const pts = circuit.map;
  const xs = pts.map((q) => q[0]);
  const ys = pts.map((q) => q[1]);
  const pad = 6;
  const minX = Math.min(...xs) - pad;
  const minY = Math.min(...ys) - pad;
  const w = Math.max(...xs) - Math.min(...xs) + pad * 2;
  const h = Math.max(...ys) - Math.min(...ys) + pad * 2;
  const unit = Math.max(w, h) / 100; // 점·선 굵기를 맵 크기에 맞춘다

  const svg = svgEl('svg', { viewBox: `${minX} ${minY} ${w} ${h}`, class: 'track-map-svg', role: 'img', 'aria-label': `${circuit.name} 서킷 맵` });
  const d = smoothPath(pts);
  svg.appendChild(svgEl('path', { d, fill: 'none', stroke: 'var(--line)', 'stroke-width': 6 * unit, 'stroke-linejoin': 'round' }));
  const path = svgEl('path', { d, fill: 'none', stroke: 'var(--text)', 'stroke-width': 1.6 * unit, 'stroke-linejoin': 'round' });
  svg.appendChild(path);

  // 출발선 (달리는 방향에 직각인 노란 막대)
  const a = pts[0];
  const b = pts[1];
  const ang = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
  svg.appendChild(svgEl('rect', {
    x: a[0] - 0.9 * unit, y: a[1] - 3.4 * unit, width: 1.8 * unit, height: 6.8 * unit,
    fill: 'var(--accent)', transform: `rotate(${ang} ${a[0]} ${a[1]})`,
  }));

  // 차 점: 다른 차를 먼저, 내 차를 나중에 그려서 내 차가 위에 보이게
  const dots = new Map();
  const cars = [...race.cars].sort((x, y) => Number(myIds.includes(x.driverId)) - Number(myIds.includes(y.driverId)));
  for (const car of cars) {
    const mine = myIds.includes(car.driverId);
    const color = teamById(world, car.teamId).color;
    const g = svgEl('g', { class: `map-car${mine ? ' mine' : ''}` });
    if (mine) {
      g.appendChild(svgEl('circle', { r: 3.4 * unit, fill: color, stroke: 'var(--accent)', 'stroke-width': 0.9 * unit }));
      const t = svgEl('text', { 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': 3.6 * unit, 'font-weight': 800, fill: '#121417' });
      g.appendChild(t);
    } else {
      g.appendChild(svgEl('circle', { r: 1.9 * unit, fill: color, stroke: '#121417', 'stroke-width': 0.45 * unit }));
    }
    svg.appendChild(g);
    dots.set(car.driverId, { g, mine, at: null, from: 0, to: 0 });
  }

  const scMark = el('span', 'track-sc', 'SC');
  const node = box('track-map',
    box('track-map-frame', svg, scMark),
    box('track-legend', el('span', null, '노란 막대 = 출발선 · 큰 점 = 내 차 (숫자는 순위)'), el('span', null, '흐린 점 = 피트')));

  const len = path.getTotalLength();
  let lastLap = null;
  let anim = null;

  function place(dot, at) {
    const p = path.getPointAtLength(((at % len) + len) % len);
    dot.g.setAttribute('transform', `translate(${p.x.toFixed(2)} ${p.y.toFixed(2)})`);
    dot.at = at;
  }

  function animate(duration) {
    if (anim) cancelAnimationFrame(anim);
    const start = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - start) / duration);
      for (const dot of dots.values()) if (dot.to !== null) place(dot, dot.from + (dot.to - dot.from) * k);
      anim = k < 1 && document.body.contains(svg) ? requestAnimationFrame(step) : null;
    };
    anim = requestAnimationFrame(step);
  }

  function refresh(state, durationMs = 0) {
    const entries = getTrackMap(world, state);
    const seen = new Set();
    // 한 랩 넘어갔을 때만 달리는 모습 (건너뛰기처럼 여러 랩이 한 번에 지나가면 바로 옮김)
    const run = lastLap !== null && state.lap === lastLap + 1 && durationMs > 0 && !reducedMotion();
    for (const e of entries) {
      const dot = dots.get(e.driverId);
      if (!dot) continue;
      seen.add(e.driverId);
      dot.g.style.display = '';
      dot.g.classList.toggle('in-pit', !!e.inPit);
      if (dot.mine) dot.g.lastChild.textContent = String(e.position);
      const target = (e.fraction % 1) * len;
      if (run && dot.at !== null) {
        // 지금 자리에서 한 바퀴 달려 새 자리로
        let to = target;
        while (to < dot.at + len / 2) to += len;
        dot.from = dot.at;
        dot.to = to;
      } else {
        dot.to = null;
        place(dot, target);
      }
    }
    for (const [id, dot] of dots) {
      if (!seen.has(id)) {
        dot.g.style.display = 'none';
        dot.to = null;
      }
    }
    if (run) animate(durationMs);
    else if (anim) {
      cancelAnimationFrame(anim);
      anim = null;
    }
    lastLap = state.lap;
    const fl = state.finished ? null : state.redFlag ? '적색기' : state.safetyCar.lapsLeft > 0 ? 'SC' : state.vsc && state.vsc.lapsLeft > 0 ? 'VSC' : null;
    scMark.style.display = fl ? '' : 'none';
    if (fl) { scMark.textContent = fl; scMark.classList.toggle('track-red', fl === '적색기'); }
  }

  return { node, refresh };
}
