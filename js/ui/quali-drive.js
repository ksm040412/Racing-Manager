// 드라이버 모드 Q3 직접 달리기 (5단계-31, 중요한 레이스만, 설정에서 끌 수 있음).
// 온보드 화면으로 한 바퀴를 달린다. 크게 꺾이는 코너 몇 곳에서 브레이크 표시('1' 표지판)를 지날 때 "브레이크",
// 코너 가운데를 지날 때 "가속"을 누른다. 나머지 코너 속도는 차가 알아서 맞춘다.
// 방향 (5단계-32): 커브에서 차가 바깥으로 밀리고, ◀ ▶를 누르고 있는 동안 옆으로 가서 초록 레이싱 라인 위에 둔다.
// 코너 위치·화면 속 속도·밀림은 그림 계산이고, 등급과 기록 효과는 sim(qualifying.js driveGrade, lineGrade, driveDelta)이 정한다.
import { el, box, button } from './dom.js';
import { teamById } from './format.js';
import { buildTrack, onboardView } from './onboard.js';
import { driveGrade, lineGrade, driveDelta } from '../sim/qualifying.js';

const GRADE_TEXT = { perfect: '완벽', good: '좋음', early: '이름', late: '늦음', miss: '놓침', poor: '벗어남' };
const LINE_TEXT = { perfect: '라인 완벽', good: '라인 좋음', poor: '라인 벗어남', miss: '코스 이탈' };
const LINE_AFTER = 12; // 코너 가운데를 지나 이만큼(구간)까지 라인 점수에 넣는다
const SEG = 200; // onboard.js 도로 한 구간 길이와 같다
const RUN_IN = 45; // 출발선 앞 이만큼(구간)에서 달리는 중으로 시작
const MIN_SEV = 25; // 이만큼 넘게 꺾이는 코너만 직접 조작 (커브 세기 합)
const WINDOW = 48; // 브레이크 표시 앞 이만큼(구간)부터 다음 코너 차례 (막대가 차오른다)

/**
 * 직접 조작할 코너: 브레이크 표시('1' 표지판)가 있는 코너 중 가장 크게 꺾이는 count곳 (출발·결승선 가까운 곳은 뺀다), 달리는 순서대로.
 * 돌려주는 값: [{ brakeSeg, apexSeg, peak(가장 센 커브), dir(꺾는 방향 ±1) }]
 */
export function pickDriveCorners(circuit, count) {
  const { segs, N } = buildTrack(circuit);
  // 코너 = 커브가 센 구간(|curve| > 1)이 이어진 곳. 브레이크 지점은 코너 시작 9구간 앞 (큰 코너는 '1' 표지판 자리)
  const list = [];
  let i = 0;
  while (i < N) {
    if (Math.abs(segs[i].curve) <= 1) { i++; continue; }
    const start = i;
    let peak = 0;
    let apex = i;
    let sev = 0;
    let dir = 1;
    while (i < N && Math.abs(segs[i].curve) > 1) {
      const c = segs[i].curve;
      sev += Math.abs(c);
      if (Math.abs(c) > peak) { peak = Math.abs(c); apex = i; dir = c > 0 ? 1 : -1; }
      i++;
    }
    const brakeSeg = start - 9;
    if (brakeSeg >= 12 && apex < N - 20 && sev >= MIN_SEV) list.push({ brakeSeg, apexSeg: apex, peak, sev, dir });
  }
  // 앞 코너 가운데를 지나고 나서 다음 코너 막대가 차오르기 시작하게 (겹치지 않게).
  // 달리는 순서대로 겹치지 않는 코너를 되도록 많이 고르고(겹치면 더 센 코너), count곳이 넘으면 약한 코너부터 뺀다
  list.sort((a, b) => a.brakeSeg - b.brakeSeg);
  const apart = (a, b) => b.brakeSeg - WINDOW > a.apexSeg + 12;
  let picked = [];
  for (const c of list) {
    const prev = picked[picked.length - 1];
    if (!prev || apart(prev, c)) picked.push(c);
    else if (c.sev > prev.sev && (picked.length < 2 || apart(picked[picked.length - 2], c))) picked[picked.length - 1] = c;
  }
  while (picked.length > count) {
    const weakest = picked.reduce((m, c) => (c.sev < m.sev ? c : m));
    picked = picked.filter((c) => c !== weakest);
  }
  return picked.sort((a, b) => a.brakeSeg - b.brakeSeg);
}

/**
 * 직접 달리기 창을 띄운다. onDone(corners: [{ brake, throttle }]) 또는 onDone(null)(팀에 맡기기)
 * info: { driverId, teamId, name }
 */
export function qualiDrive(world, circuit, info, onDone) {
  const cfg = world.balance.qualifying.drive;
  const corners = pickDriveCorners(circuit, cfg.corners).map((c) => ({ ...c, phase: 'wait', brake: null, throttle: null, pressZ: 0, errSum: 0, errT: 0, wentOff: false }));
  const { segs, N } = buildTrack(circuit);
  const team = teamById(world, info.teamId);

  const overlay = el('div', 'overlay qdrive-overlay');
  const dialog = el('div', 'dialog qdrive-dialog');
  dialog.style.setProperty('--team', team.color);
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  const title = el('h2', 'dialog-title', `Q3 어택 랩 · ${circuit.name}`);
  title.id = `qdrive-title-${Date.now()}`;
  dialog.setAttribute('aria-labelledby', title.id);

  let phase = 'ready'; // ready → play → result
  let k = 0; // 지금 코너 번호
  let wideT = 0; // 늦은 브레이크로 바깥으로 밀리는 끝나는 때
  let wideDir = 0;
  let raf = 0;
  const now = () => performance.now();
  // 방향: e = 레이싱 라인에서 떨어진 옆 거리 (도로 반폭 = 1, + 오른쪽). 커브에서 바깥으로 밀리고 ◀ ▶로 고친다
  const st = cfg.steer;
  let e = 0;
  let line = 0; // 지금 자리의 레이싱 라인 (onboard가 알려 준다)
  let lastT = 0;
  let offNow = false; // 지금 코스 밖
  let offs = 0; // 조작 코너 밖에서 코스를 벗어난 횟수
  const held = { left: false, right: false };
  const cornerAt = (z) => corners.find((c) => z >= c.brakeSeg * SEG && z <= (c.apexSeg + LINE_AFTER) * SEG);

  /** 한 프레임 방향 계산 (실제 초 dt) */
  function steerStep(z, speed, MAX) {
    const t = now();
    const dt = lastT ? Math.min(0.05, (t - lastT) / 1000) : 0;
    lastT = t;
    if (!dt) return;
    const curve = segs[((Math.floor(z / SEG) % N) + N) % N].curve;
    const v = Math.min(1, speed / MAX);
    const push = -Math.sign(curve) * Math.min(1, Math.abs(curve) / 10) * st.drift * v * v; // 바깥(커브 반대쪽)으로
    const steer = (held.right ? 1 : 0) - (held.left ? 1 : 0);
    e += (push + steer * st.rate + (t < wideT ? wideDir * st.lateKick : 0)) * dt;
    e = Math.max(-1.3 - line, Math.min(1.3 - line, e));
    const pos = Math.abs(line + e);
    const c = cornerAt(z);
    if (!offNow && pos > st.offEdge) {
      offNow = true;
      if (c) c.wentOff = true;
      else offs += 1;
      toast(c ? `코너 ${corners.indexOf(c) + 1}: 코스를 벗어났어요! ◀ ▶로 돌아오세요` : '코스를 벗어났어요! ◀ ▶로 돌아오세요');
    } else if (offNow && pos < st.offEdge - 0.12) offNow = false;
    if (c) { c.errSum += Math.abs(e) * dt; c.errT += dt; }
  }

  const drive = {
    timeScale: cfg.timeScale,
    startZ: -RUN_IN * SEG,
    startSpeed: 0.9,
    want(z, speed, auto, MAX) {
      if (phase !== 'play') return phase === 'result' ? auto * 0.6 : auto;
      steerStep(z, speed, MAX);
      check(z);
      if (offNow) return MAX * 0.45;
      const c = corners[k];
      if (c) {
        const bz = c.brakeSeg * SEG;
        if (c.phase === 'wait' && z >= bz - WINDOW * SEG) return MAX; // 브레이크를 누를 때까지 전속
        if (c.phase === 'braked') return cornerSpeed(c, MAX);
      }
      return auto;
    },
    braking() {
      const c = corners[k];
      return phase === 'play' && (offNow || !!(c && c.phase === 'braked'));
    },
    wide(l) {
      line = l;
      return phase === 'ready' ? 0 : e;
    },
  };
  const cornerSpeed = (c, MAX) => MAX * (1 - Math.min(0.45, c.peak * 0.06));

  const me = { cars: [{ driverId: info.driverId, teamId: info.teamId }], lap: 1 };
  const view = onboardView(world, circuit, [info.driverId], me, () => phase !== 'ready', { drive });
  const meterLabel = el('span', 'qdrive-meter-label', '');
  const meterFill = el('span', 'qdrive-meter-fill');
  const meter = box('qdrive-meter', meterLabel, box('qdrive-meter-bar', meterFill, el('span', 'qdrive-meter-mark')));
  const brakeBtn = el('button', 'btn qdrive-btn qdrive-brake', '🛑 브레이크');
  brakeBtn.type = 'button';
  const gasBtn = el('button', 'btn qdrive-btn qdrive-gas', '⚡ 가속');
  gasBtn.type = 'button';
  const leftBtn = el('button', 'btn qdrive-btn qdrive-steer', '◀');
  leftBtn.type = 'button';
  leftBtn.setAttribute('aria-label', '왼쪽으로');
  const rightBtn = el('button', 'btn qdrive-btn qdrive-steer', '▶');
  rightBtn.type = 'button';
  rightBtn.setAttribute('aria-label', '오른쪽으로');
  const pads = box('qdrive-pads', box('qdrive-pad-pair', leftBtn, rightBtn), box('qdrive-pad-pair', brakeBtn, gasBtn));
  const cornerRow = box('qgame-corners qdrive-corners');
  const cornerEls = corners.map((_, i) => {
    const c = box('qgame-corner', el('span', 'qgame-corner-name', `코너 ${i + 1}`), el('span', 'qgame-corner-state', '대기'));
    cornerRow.appendChild(c);
    return c;
  });
  const status = el('p', 'qgame-status');
  status.setAttribute('aria-live', 'polite');
  const actions = box('dialog-actions');
  dialog.append(title, view.node, meter, pads, cornerRow, status, actions);
  overlay.appendChild(dialog);
  overlay.qdState = () => ({ e, line, offNow, offs, phase }); // 점검용 (화면 시험에서 읽는다)
  document.body.appendChild(overlay);
  const before = document.activeElement;

  function setActions(...btns) {
    while (actions.firstChild) actions.removeChild(actions.firstChild);
    btns.forEach((b) => actions.appendChild(b));
  }
  function paintCorners() {
    cornerEls.forEach((el2, i) => el2.classList.toggle('qgame-corner-now', i === k && phase === 'play'));
  }
  function markCorner(i) {
    const c = corners[i];
    const gs = [c.brake, c.throttle, c.line].filter(Boolean);
    const worst = gs.includes('miss') ? 'miss' : gs.some((g) => g === 'late' || g === 'early' || g === 'poor') ? 'late' : gs.every((g) => g === 'perfect') ? 'perfect' : 'good';
    cornerEls[i].classList.remove('qgame-grade-miss', 'qgame-grade-late', 'qgame-grade-perfect', 'qgame-grade-good');
    cornerEls[i].classList.add(`qgame-grade-${worst}`);
    cornerEls[i].lastChild.textContent = `${GRADE_TEXT[c.brake]}·${GRADE_TEXT[c.throttle]}${c.line ? `·${LINE_TEXT[c.line].replace('라인 ', '')}` : ''}`;
  }
  const gradeLine = (c) => lineGrade(world, c.errT > 0 ? c.errSum / c.errT : null, c.wentOff);
  const toast = (t) => { if (view.node.obToast) view.node.obToast(t); status.textContent = t; };

  /** 화면 속 자리로 놓친 것 판정, 라인 점수 정하기, 한 바퀴 끝 */
  function check(z) {
    corners.forEach((c, i) => {
      if (!c.line && c.phase === 'done' && z > (c.apexSeg + LINE_AFTER) * SEG) {
        c.line = gradeLine(c);
        markCorner(i);
        if (c.line !== 'miss') toast(`코너 ${i + 1}: ${LINE_TEXT[c.line]}`);
      }
    });
    const c = corners[k];
    if (c) {
      const az = c.apexSeg * SEG;
      if (c.phase === 'wait' && z > az + 2 * SEG) {
        c.brake = 'miss';
        c.throttle = 'miss';
        c.phase = 'done';
        e = -c.dir * 1.3 - line; // 코너 바깥으로 튀어 나간다
        toast(`코너 ${k + 1}: 브레이크를 놓쳐 코스 이탈!`);
        markCorner(k);
        k += 1;
        paintCorners();
      } else if (c.phase === 'braked' && z > Math.min(az + 30 * SEG, corners[k + 1] ? (corners[k + 1].brakeSeg - WINDOW) * SEG : Infinity)) {
        c.throttle = 'miss';
        c.phase = 'done';
        toast(`코너 ${k + 1}: 가속이 너무 늦었어요`);
        markCorner(k);
        k += 1;
        paintCorners();
      }
    }
    if (phase === 'play' && z >= N * SEG) setTimeout(finish, 0);
  }

  function brake() {
    if (phase !== 'play') return;
    const c = corners[k];
    const d = view.node.obDrive();
    if (!c || c.phase !== 'wait' || d.z < c.brakeSeg * SEG - WINDOW * SEG) { toast('아직 브레이크할 코너가 멀어요'); return; }
    const err = (d.z - c.brakeSeg * SEG) / Math.max(1, d.speed) / cfg.timeScale;
    c.brake = driveGrade(world, 'brake', err);
    c.phase = 'braked';
    c.pressZ = d.z;
    if (c.brake === 'late') { wideT = now() + 1200; wideDir = -c.dir; }
    toast(`코너 ${k + 1} 브레이크: ${GRADE_TEXT[c.brake]}${c.brake === 'late' ? ' (바깥으로 밀려요)' : c.brake === 'early' ? ' (너무 일찍 느려졌어요)' : ''}`);
  }

  function gas() {
    if (phase !== 'play') return;
    const c = corners[k];
    if (!c || c.phase !== 'braked') return;
    const d = view.node.obDrive();
    const err = (d.z - c.apexSeg * SEG) / Math.max(1, d.speed) / cfg.timeScale;
    c.throttle = driveGrade(world, 'throttle', err);
    c.phase = 'done';
    toast(`코너 ${k + 1} 가속: ${GRADE_TEXT[c.throttle]}`);
    markCorner(k);
    k += 1;
    paintCorners();
  }

  /** 막대: 다음 할 일(브레이크/가속)까지 얼마나 남았는지. 가득 차서 표시선에 닿을 때 누른다 */
  function tick() {
    raf = 0;
    if (!document.body.contains(overlay)) return;
    const d = view.node.obDrive();
    const c = corners[k];
    let fill = 0;
    let label = phase === 'play' ? '다음 코너까지 달려요' : '';
    let mode = '';
    if (phase === 'play' && c) {
      const bz = c.brakeSeg * SEG;
      const az = c.apexSeg * SEG;
      if (c.phase === 'wait' && d.z >= bz - WINDOW * SEG) {
        fill = (d.z - (bz - WINDOW * SEG)) / (WINDOW * SEG);
        label = `코너 ${k + 1} · 🛑 선에 닿을 때 브레이크`;
        mode = 'brake';
      } else if (c.phase === 'braked') {
        fill = (d.z - c.pressZ) / Math.max(SEG, az - c.pressZ);
        label = `코너 ${k + 1} · ⚡ 선에 닿을 때 가속`;
        mode = 'gas';
      }
    }
    meterFill.style.width = `${Math.max(0, Math.min(1.08, fill)) / 1.08 * 100}%`;
    meter.className = `qdrive-meter${mode ? ` qdrive-meter-${mode}` : ''}`;
    meterLabel.textContent = label;
    brakeBtn.classList.toggle('qdrive-next', mode === 'brake');
    gasBtn.classList.toggle('qdrive-next', mode === 'gas');
    if (phase === 'play') raf = requestAnimationFrame(tick);
  }

  function close(result) {
    phase = 'closed';
    if (raf) cancelAnimationFrame(raf);
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('keyup', onKeyUp, true);
    window.removeEventListener('blur', onBlur);
    view.setActive(false);
    overlay.remove();
    if (before && typeof before.focus === 'function' && document.body.contains(before)) before.focus();
    onDone(result, offs);
  }

  function showReady() {
    setPads(false);
    status.textContent = `중요한 레이스의 Q3예요. 직접 한 바퀴를 달려요! 커브에서는 차가 바깥으로 밀려요. ◀ ▶를 누르고 있으면 옆으로 가니, 차를 초록 레이싱 라인 위에 두세요. 큰 코너 ${corners.length}곳에서는 아래 막대가 선에 닿을 때 🛑 브레이크, 코너 가운데에서 다시 선에 닿을 때 ⚡ 가속을 누르세요 (키보드: ← → 방향, ↓ 브레이크, ↑ 가속). 도로 밖으로 나가면 크게 느려져요.`;
    const go = button('▶ 출발', begin, 'primary');
    setActions(button('팀에 맡기기', () => close(null), 'ghost'), go);
    go.focus();
  }

  function begin() {
    phase = 'play';
    setPads(true);
    setActions();
    status.textContent = '달려요!';
    paintCorners();
    view.wake();
    tick();
  }

  function finish() {
    if (phase !== 'play') return;
    phase = 'result';
    setPads(false);
    for (; k < corners.length; k++) {
      const c = corners[k];
      if (!c.brake) c.brake = 'miss';
      if (!c.throttle) c.throttle = 'miss';
    }
    corners.forEach((c, i) => {
      if (!c.line) c.line = gradeLine(c);
      markCorner(i);
    });
    paintCorners();
    tick();
    const result = corners.map((c) => ({ brake: c.brake, throttle: c.throttle, line: c.line }));
    const delta = driveDelta(world, result, offs);
    const all = result.flatMap((c) => [c.brake, c.throttle]);
    const count = (x) => all.filter((y) => y === x).length;
    const parts = ['perfect', 'good', 'early', 'late', 'miss'].filter((x) => count(x)).map((x) => `${GRADE_TEXT[x]} ${count(x)}`);
    const lines = result.map((c) => c.line);
    const lineParts = ['perfect', 'good', 'poor', 'miss'].filter((x) => lines.includes(x)).map((x) => `${LINE_TEXT[x]} ${lines.filter((y) => y === x).length}`);
    let word = '무난한 랩';
    if (delta <= -0.3) word = '환상적인 랩!';
    else if (delta < 0) word = '좋은 랩!';
    else if (delta >= 0.3) word = '실수가 많았어요…';
    const fx = delta < -0.005 ? `기록 약 ${(-delta).toFixed(2)}초 단축` : delta > 0.005 ? `기록 약 ${delta.toFixed(2)}초 느려짐` : '기록 그대로';
    status.textContent = `${word} ${fx} (타이밍: ${parts.join(' · ')} / ${lineParts.join(' · ')}${offs ? ` / 다른 곳 코스 이탈 ${offs}번` : ''}).`;
    const go = button('▶ Q3 결과 보기', () => close(result), 'primary');
    setActions(go);
    go.focus();
  }

  function setPads(on) {
    for (const b of [brakeBtn, gasBtn, leftBtn, rightBtn]) b.disabled = !on;
    if (!on) { held.left = false; held.right = false; }
    paintSteer();
  }
  function paintSteer() {
    leftBtn.classList.toggle('qdrive-held', held.left);
    rightBtn.classList.toggle('qdrive-held', held.right);
  }
  const press = (fn) => (ev) => { ev.preventDefault(); fn(); };
  // ◀ ▶: 누르고 있는 동안 (손가락을 떼거나 버튼 밖으로 나가면 멈춤)
  for (const [btn, side] of [[leftBtn, 'left'], [rightBtn, 'right']]) {
    const on = (ev) => { ev.preventDefault(); if (phase !== 'play') return; held[side] = true; paintSteer(); if (ev.pointerId !== undefined && btn.setPointerCapture) { try { btn.setPointerCapture(ev.pointerId); } catch { /* 무시 */ } } };
    const offFn = (ev) => { if (ev) ev.preventDefault(); held[side] = false; paintSteer(); };
    if (window.PointerEvent) {
      btn.addEventListener('pointerdown', on);
      for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) btn.addEventListener(t, offFn);
    } else {
      btn.addEventListener('touchstart', on);
      btn.addEventListener('touchend', offFn);
      btn.addEventListener('touchcancel', offFn);
      btn.addEventListener('mousedown', on);
      btn.addEventListener('mouseup', offFn);
      btn.addEventListener('mouseleave', offFn);
    }
    btn.addEventListener('contextmenu', (ev) => ev.preventDefault());
  }
  brakeBtn.addEventListener('pointerdown', press(brake));
  gasBtn.addEventListener('pointerdown', press(gas));
  if (!window.PointerEvent) {
    brakeBtn.addEventListener('touchstart', press(brake));
    gasBtn.addEventListener('touchstart', press(gas));
  }
  const onKey = (e) => {
    if (phase === 'play' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      held[e.key === 'ArrowLeft' ? 'left' : 'right'] = true;
      paintSteer();
      return;
    }
    if (phase === 'play' && (e.key === 'ArrowDown' || e.key === 'b' || e.key === 'B')) { e.preventDefault(); brake(); }
    else if (phase === 'play' && (e.key === 'ArrowUp' || e.key === 'g' || e.key === 'G')) { e.preventDefault(); gas(); }
    else if (phase === 'play' && e.key === ' ') { e.preventDefault(); const c = corners[k]; if (c && c.phase === 'braked') gas(); else brake(); }
    else if ((e.key === 'Escape' || e.key === 'Esc') && phase === 'ready') { e.preventDefault(); close(null); }
  };
  const onKeyUp = (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { held[e.key === 'ArrowLeft' ? 'left' : 'right'] = false; paintSteer(); }
  };
  const onBlur = () => { held.left = false; held.right = false; paintSteer(); };
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('keyup', onKeyUp, true);
  window.addEventListener('blur', onBlur);
  showReady();
}
