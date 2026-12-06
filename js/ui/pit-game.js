// 피트스톱 미니게임 (내 차가 피트인하는 랩 직전, 설정에서 끌 수 있음).
// 막대 위를 왔다 갔다 하는 표시가 초록 칸 가운데에 올 때 누르는 것을 타이어 4개만큼 한다 (누르는 곳 또는 스페이스·엔터).
// 초록 칸 위치는 sim(pitGameZones)이 시드로 정하고, 등급과 효과 계산도 sim(pitGameGrade, setPitGame)이 한다.
import { el, box, button } from './dom.js';
import { pitGameZones, pitGameGrade } from '../sim/race.js';

const WHEELS = ['앞 왼쪽', '앞 오른쪽', '뒤 왼쪽', '뒤 오른쪽'];
const GRADE_TEXT = { perfect: '완벽', good: '좋음', ok: '아슬아슬', miss: '놓침' };

/**
 * 미니게임 창을 띄운다. onDone(grades): ['perfect' | 'good' | 'ok' | 'miss', ...] 또는 null(건너뛰기)
 * info: { driverId, name, color, tyreName }
 */
export function pitGame(world, race, info, onDone) {
  const g = world.balance.pitGame;
  const zones = pitGameZones(world, race, info.driverId);
  const overlay = el('div', 'overlay pit-overlay');
  const dialog = el('div', 'dialog pit-dialog');
  dialog.style.setProperty('--team', info.color);
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  const title = el('h2', 'dialog-title', `피트스톱 · ${info.name}`);
  title.id = `pit-title-${Date.now()}`;
  dialog.setAttribute('aria-labelledby', title.id);
  dialog.appendChild(title);
  dialog.appendChild(el('p', 'hint', `랩 ${race.lap + 1} 끝에 들어와서 ${info.tyreName}(으)로 바꿔요.`));

  // 타이어 4개 상태
  const wheelRow = box('pit-wheels');
  const wheelEls = WHEELS.slice(0, g.wheels).map((name) => {
    const w = box('pit-wheel', el('span', 'pit-wheel-name', name), el('span', 'pit-wheel-state', '대기'));
    wheelRow.appendChild(w);
    return w;
  });
  dialog.appendChild(wheelRow);

  // 누르는 곳: 막대 전체 (크게)
  const pad = el('button', 'pit-pad');
  pad.type = 'button';
  pad.setAttribute('aria-label', '누르기 (표시가 초록 칸에 왔을 때)');
  const bar = box('pit-bar');
  const zone = el('span', 'pit-zone');
  const center = el('span', 'pit-zone-center');
  zone.appendChild(center);
  const marker = el('span', 'pit-marker');
  bar.appendChild(zone);
  bar.appendChild(marker);
  pad.appendChild(bar);
  pad.appendChild(el('span', 'pit-pad-label', '여기를 누르세요'));
  dialog.appendChild(pad);
  const status = el('p', 'pit-status');
  status.setAttribute('aria-live', 'assertive');
  dialog.appendChild(status);
  const actions = box('dialog-actions');
  dialog.appendChild(actions);
  overlay.appendChild(dialog);

  const before = document.activeElement;
  let phase = 'ready'; // ready → play → result
  let wheel = 0;
  let startAt = 0;
  let frame = 0;
  let timeout = 0;
  const grades = [];

  const posAt = (now) => {
    const t = (now - startAt) / 1000 / g.sweepSeconds[wheel];
    const p = t % 2;
    return p < 1 ? p : 2 - p;
  };
  const showZone = () => {
    zone.style.left = `${(zones[wheel] - g.zoneWidth / 2) * 100}%`;
    zone.style.width = `${g.zoneWidth * 100}%`;
  };
  const stopTimers = () => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    if (timeout) clearTimeout(timeout);
    timeout = 0;
  };

  function close(result) {
    stopTimers();
    document.removeEventListener('keydown', onKey, true);
    overlay.remove();
    if (before && typeof before.focus === 'function' && document.body.contains(before)) before.focus();
    onDone(result);
  }

  function setActions(...btns) {
    while (actions.firstChild) actions.removeChild(actions.firstChild);
    btns.forEach((b) => actions.appendChild(b));
  }

  function showReady() {
    pad.disabled = true;
    marker.style.left = '0%';
    showZone();
    status.textContent = `표시가 막대 위를 왔다 갔다 해요. 초록 칸 가운데(흰 선)에 왔을 때 누르세요. 타이어 ${g.wheels}개, 갈수록 빨라져요.`;
    const go = button('준비됐어요', begin, 'primary');
    setActions(button('이번엔 건너뛰기', () => close(null), 'ghost'), go);
    go.focus();
  }

  function begin() {
    phase = 'play';
    pad.disabled = false;
    setActions();
    pad.focus();
    nextWheel();
  }

  function nextWheel() {
    showZone();
    wheelEls.forEach((w, i) => w.classList.toggle('pit-wheel-now', i === wheel));
    status.textContent = `${WHEELS[wheel]} 타이어 (${wheel + 1}/${g.wheels})`;
    startAt = performance.now();
    const move = (now) => {
      marker.style.left = `${posAt(now) * 100}%`;
      frame = requestAnimationFrame(move);
    };
    frame = requestAnimationFrame(move);
    timeout = setTimeout(() => record(null), g.timeout * 1000);
  }

  function press() {
    if (phase !== 'play') return;
    record(posAt(performance.now()) - zones[wheel]);
  }

  function record(distance) {
    stopTimers();
    const grade = pitGameGrade(world, distance);
    grades.push(grade);
    const w = wheelEls[wheel];
    w.classList.remove('pit-wheel-now');
    w.classList.add(`pit-grade-${grade}`);
    w.lastChild.textContent = GRADE_TEXT[grade];
    wheel += 1;
    if (wheel < g.wheels) nextWheel();
    else finish();
  }

  function finish() {
    phase = 'result';
    pad.disabled = true;
    const delta = grades.reduce((sum, x) => sum + g.grades[x], 0);
    const count = (x) => grades.filter((y) => y === x).length;
    const parts = ['perfect', 'good', 'ok', 'miss'].filter((x) => count(x)).map((x) => `${GRADE_TEXT[x]} ${count(x)}`);
    let word = '보통 피트스톱';
    if (delta <= -0.4) word = '번개 같은 피트스톱!';
    else if (delta < 0) word = '좋은 피트스톱!';
    else if (delta >= 0.8) word = '피트에서 헤맸어요…';
    const fx = delta < -0.005 ? `정비 시간 약 ${(-delta).toFixed(2)}초 단축` : delta > 0.005 ? `정비 시간 약 ${delta.toFixed(2)}초 늘어남` : '정비 시간 그대로';
    status.textContent = `${word} ${fx} (${parts.join(' · ')}).`;
    const go = button('▶ 계속', () => close(grades.slice()), 'primary');
    setActions(go);
    go.focus();
  }

  pad.addEventListener('pointerdown', (e) => { e.preventDefault(); press(); });
  if (!window.PointerEvent) pad.addEventListener('touchstart', (e) => { e.preventDefault(); press(); });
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
  document.body.appendChild(overlay);
  showReady();
}
