// 예선 마지막 랩 미니게임 (예선 단계를 시작할 때, 설정에서 끌 수 있음).
// 서킷 맵 위를 내 차 점이 한 바퀴 돈다. 코너마다 앞에 브레이킹 표시(동그라미)가 생기고, 점이 그 안에 들어올 때 누른다.
// 코너 위치는 sim(lapGameCorners)이 맵에서 고르고, 등급과 효과 계산도 sim(lapGameGrade, setLapGame)이 한다.
// 이 파일은 그리기와 시간 재기만 한다 (맵 위 위치를 찾는 것은 그림 계산).
import { el, box, button } from './dom.js';
import { svgEl, smoothPath } from './track-map.js';
import { lapGameCorners, lapGameGrade } from '../sim/qualifying.js';

const GRADE_TEXT = { perfect: '완벽', good: '좋음', early: '너무 일찍', late: '너무 늦게', miss: '놓침' };
const RUN_IN = 0.12; // 출발선 앞 이만큼(한 바퀴 비율)에서 시작해서 출발선을 지나 한 바퀴

/**
 * 미니게임 창을 띄운다. onDone(grades) 또는 onDone(null)(건너뛰기)
 * info: { session(예: 'Q1'), names(내 드라이버 이름들), color }
 */
export function qualiLapGame(world, circuit, info, onDone) {
  const g = world.balance.qualifying.lapGame;
  const cornerIdx = lapGameCorners(world, circuit.id);
  const overlay = el('div', 'overlay qgame-overlay');
  const dialog = el('div', 'dialog qgame-dialog');
  dialog.style.setProperty('--team', info.color);
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  const title = el('h2', 'dialog-title', `${info.session} 마지막 어택 랩`);
  title.id = `qgame-title-${Date.now()}`;
  dialog.setAttribute('aria-labelledby', title.id);
  dialog.appendChild(title);
  dialog.appendChild(el('p', 'hint', `결과는 ${info.names.join(' · ')}의 이번 단계 기록에 들어가요.`));

  // 맵
  const pts = circuit.map;
  const xs = pts.map((q) => q[0]);
  const ys = pts.map((q) => q[1]);
  const pad = 8;
  const minX = Math.min(...xs) - pad;
  const minY = Math.min(...ys) - pad;
  const w = Math.max(...xs) - Math.min(...xs) + pad * 2;
  const h = Math.max(...ys) - Math.min(...ys) + pad * 2;
  const unit = Math.max(w, h) / 100;
  const svg = svgEl('svg', { viewBox: `${minX} ${minY} ${w} ${h}`, class: 'qgame-svg', 'aria-hidden': 'true' });
  const d = smoothPath(pts);
  svg.appendChild(svgEl('path', { d, fill: 'none', stroke: 'var(--line)', 'stroke-width': 7 * unit, 'stroke-linejoin': 'round' }));
  const path = svgEl('path', { d, fill: 'none', stroke: 'var(--text-dim)', 'stroke-width': 1.4 * unit, 'stroke-linejoin': 'round' });
  svg.appendChild(path);

  // 누르는 곳: 맵 전체 (크게)
  const pad2 = el('button', 'qgame-pad');
  pad2.type = 'button';
  pad2.setAttribute('aria-label', '브레이크 (점이 동그라미에 들어올 때 누르세요)');
  pad2.appendChild(svg);
  dialog.appendChild(pad2);

  const cornerRow = box('qgame-corners');
  const cornerEls = cornerIdx.map((_, i) => {
    const c = box('qgame-corner', el('span', 'qgame-corner-name', `코너 ${i + 1}`), el('span', 'qgame-corner-state', '대기'));
    cornerRow.appendChild(c);
    return c;
  });
  dialog.appendChild(cornerRow);
  const status = el('p', 'qgame-status');
  status.setAttribute('aria-live', 'assertive');
  dialog.appendChild(status);
  const actions = box('dialog-actions');
  dialog.appendChild(actions);
  overlay.appendChild(dialog);
  document.body.appendChild(overlay);

  // 맵 위 길이 (그림 계산): 코너 점에 가장 가까운 길이를 찾는다
  const len = path.getTotalLength();
  const lengthOf = (pt) => {
    let best = 0;
    let bestD = Infinity;
    const steps = 600;
    for (let k = 0; k <= steps; k++) {
      const p = path.getPointAtLength((len * k) / steps);
      const dd = (p.x - pt[0]) ** 2 + (p.y - pt[1]) ** 2;
      if (dd < bestD) { bestD = dd; best = (len * k) / steps; }
    }
    return best;
  };
  // 브레이킹 때(초, 출발부터). 출발은 출발선 RUN_IN 앞
  const brakes = cornerIdx.map((i) => {
    const frac = lengthOf(pts[i]) / len - g.brakeLead;
    return (frac + RUN_IN) * g.lapSeconds;
  });
  const total = (1 + RUN_IN) * g.lapSeconds;
  const atTime = (t) => {
    const frac = t / g.lapSeconds - RUN_IN;
    return path.getPointAtLength((((frac % 1) + 1) % 1) * len);
  };

  // 코너 표시와 브레이킹 동그라미
  cornerIdx.forEach((i, k) => {
    const c = pts[i];
    const num = svgEl('text', { x: c[0], y: c[1], 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': 4 * unit, 'font-weight': 800, fill: 'var(--text-dim)' });
    num.textContent = String(k + 1);
    svg.appendChild(num);
  });
  const rings = brakes.map((t) => {
    const p = atTime(t);
    const ring = svgEl('circle', { cx: p.x, cy: p.y, r: 4.2 * unit, fill: 'none', stroke: 'var(--danger)', 'stroke-width': 1.2 * unit, class: 'qgame-ring' });
    svg.appendChild(ring);
    return ring;
  });
  const car = svgEl('circle', { r: 2.6 * unit, fill: 'var(--accent)', stroke: '#121417', 'stroke-width': 0.6 * unit });
  svg.appendChild(car);
  const placeCar = (t) => {
    const p = atTime(t);
    car.setAttribute('cx', p.x.toFixed(2));
    car.setAttribute('cy', p.y.toFixed(2));
  };

  const before = document.activeElement;
  let phase = 'ready'; // ready → play → result
  let startAt = 0;
  let frame = 0;
  let corner = 0;
  const grades = [];
  const now = () => (performance.now() - startAt) / 1000;

  function close(result) {
    if (frame) cancelAnimationFrame(frame);
    document.removeEventListener('keydown', onKey, true);
    overlay.remove();
    if (before && typeof before.focus === 'function' && document.body.contains(before)) before.focus();
    onDone(result);
  }
  function setActions(...btns) {
    while (actions.firstChild) actions.removeChild(actions.firstChild);
    btns.forEach((b) => actions.appendChild(b));
  }
  function paintRings() {
    rings.forEach((r, k) => {
      r.setAttribute('class', `qgame-ring${k === corner && phase === 'play' ? ' qgame-ring-now' : k < corner ? ' qgame-ring-done' : ''}`);
    });
    cornerEls.forEach((c, k) => c.classList.toggle('qgame-corner-now', k === corner && phase === 'play'));
  }

  function showReady() {
    pad2.disabled = true;
    placeCar(0);
    paintRings();
    status.textContent = `노란 점(내 차)이 서킷을 한 바퀴 돌아요. 코너 앞에 빨간 동그라미가 나타나면, 점이 그 안에 들어오는 순간 맵(또는 스페이스 키)을 누르세요. 너무 이르면 느리고, 너무 늦으면 코너를 지나쳐요. 코너 ${cornerIdx.length}곳.`;
    const go = button('준비됐어요', begin, 'primary');
    setActions(button('이번엔 건너뛰기', () => close(null), 'ghost'), go);
    go.focus();
  }

  function begin() {
    phase = 'play';
    pad2.disabled = false;
    setActions();
    pad2.focus();
    status.textContent = '달려요!';
    startAt = performance.now();
    paintRings();
    const step = () => {
      const t = now();
      placeCar(Math.min(t, total));
      // 브레이킹 뒤 missAfter초까지 안 누르면 놓침
      while (phase === 'play' && corner < brakes.length && t > brakes[corner] + g.missAfter) record(null);
      if (phase === 'play' && t >= total) finish();
      if (phase === 'play') frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  }

  function press() {
    if (phase !== 'play' || corner >= brakes.length) return;
    record(now() - brakes[corner]);
  }

  function record(err) {
    const grade = lapGameGrade(world, err);
    grades.push(grade);
    const c = cornerEls[corner];
    c.classList.add(`qgame-grade-${grade}`);
    c.lastChild.textContent = GRADE_TEXT[grade];
    status.textContent = `코너 ${corner + 1}: ${GRADE_TEXT[grade]}`;
    corner += 1;
    paintRings();
  }

  function finish() {
    phase = 'result';
    if (frame) cancelAnimationFrame(frame);
    while (corner < brakes.length) record(null);
    phase = 'result';
    pad2.disabled = true;
    paintRings();
    const delta = grades.reduce((sum, x) => sum + g.grades[x], 0);
    const count = (x) => grades.filter((y) => y === x).length;
    const parts = ['perfect', 'good', 'early', 'late', 'miss'].filter((x) => count(x)).map((x) => `${GRADE_TEXT[x]} ${count(x)}`);
    let word = '무난한 랩';
    if (delta <= -0.2) word = '환상적인 랩!';
    else if (delta < 0) word = '좋은 랩!';
    else if (delta >= 0.25) word = '실수가 많았어요…';
    const fx = delta < -0.005 ? `기록 약 ${(-delta).toFixed(2)}초 단축` : delta > 0.005 ? `기록 약 ${delta.toFixed(2)}초 느려짐` : '기록 그대로';
    status.textContent = `${word} ${fx} (${parts.join(' · ')}).`;
    const go = button(`▶ ${info.session} 결과 보기`, () => close(grades.slice()), 'primary');
    setActions(go);
    go.focus();
  }

  pad2.addEventListener('pointerdown', (e) => { e.preventDefault(); press(); });
  if (!window.PointerEvent) pad2.addEventListener('touchstart', (e) => { e.preventDefault(); press(); });
  const onKey = (e) => {
    if ((e.key === ' ' || e.key === 'Enter') && phase === 'play') {
      e.preventDefault();
      press();
    } else if ((e.key === 'Escape' || e.key === 'Esc') && phase === 'ready') {
      e.preventDefault();
      close(null);
    } else if (e.key === 'Tab') {
      const items = [...dialog.querySelectorAll('button')].filter((b) => !b.disabled);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  };
  document.addEventListener('keydown', onKey, true);
  showReady();
}
