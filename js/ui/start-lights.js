// 스타트 신호 미니게임 (레이스 출발 직전, 설정에서 끌 수 있음).
// 빨간 신호 5개가 하나씩 켜지고, 잠시 뒤 모두 꺼지는 순간 화면(또는 스페이스·엔터 키)을 누른다.
// 꺼진 뒤 누르기까지 걸린 시간(반응)을 돌려주고, 효과 계산은 sim(setStartReaction)이 한다.
// 기다리는 시간은 sim(startLightsHold)이 시드로 정한다 (Math.random을 쓰지 않음).
import { el, box, button } from './dom.js';
import { startLightsHold } from '../sim/race.js';

const LATE = 2; // 꺼진 뒤 이 초가 지나도 안 누르면 이 값으로 친다

/**
 * 미니게임 창을 띄운다. onDone(result): result = { reaction, jump } 또는 null(건너뛰기)
 * tries: 같은 레이스에서 몇 번째 시도인지 (기다리는 시간을 바꾸려고)
 */
export function startLightsGame(world, race, tries, onDone) {
  const rc = world.balance.racecraft;
  const overlay = el('div', 'overlay lights-overlay');
  const dialog = el('div', 'dialog lights-dialog');
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  const title = el('h2', 'dialog-title', '스타트 신호');
  title.id = `lights-title-${Date.now()}`;
  dialog.setAttribute('aria-labelledby', title.id);
  dialog.appendChild(title);

  const lights = [];
  const row = box('lights-row');
  for (let i = 0; i < 5; i++) {
    const l = el('span', 'light');
    lights.push(l);
    row.appendChild(l);
  }
  // 누르는 곳: 신호 전체 영역 (크게)
  const pad = el('button', 'lights-pad');
  pad.type = 'button';
  pad.setAttribute('aria-label', '출발 (신호가 모두 꺼지면 누르세요)');
  pad.appendChild(row);
  const status = el('p', 'lights-status');
  status.setAttribute('aria-live', 'assertive');
  const actions = box('dialog-actions');
  dialog.appendChild(pad);
  dialog.appendChild(status);
  dialog.appendChild(actions);
  overlay.appendChild(dialog);

  const before = document.activeElement;
  let phase = 'ready'; // ready → lights → out → result
  let outAt = 0;
  const timers = [];
  const later = (fn, ms) => timers.push(setTimeout(fn, ms));
  const clearTimers = () => { while (timers.length) clearTimeout(timers.pop()); };

  function close(result) {
    clearTimers();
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
    phase = 'ready';
    lights.forEach((l) => l.classList.remove('light-on'));
    pad.disabled = true;
    status.textContent = '빨간 신호 5개가 하나씩 켜져요. 모두 꺼지는 순간 신호 칸(또는 스페이스 키)을 누르세요. 꺼지기 전에 누르거나 짐작해서 누르면 부정 출발이에요.';
    const go = button('준비됐어요', begin, 'primary');
    setActions(button('이번엔 건너뛰기', () => close(null), 'ghost'), go);
    go.focus();
  }

  function begin() {
    phase = 'lights';
    pad.disabled = false;
    setActions();
    pad.focus();
    status.textContent = '기다리세요…';
    const step = rc.lightsStep * 1000;
    lights.forEach((l, i) => later(() => l.classList.add('light-on'), 600 + i * step));
    const hold = startLightsHold(world, race, tries) * 1000;
    later(() => {
      lights.forEach((l) => l.classList.remove('light-on'));
      phase = 'out';
      outAt = performance.now();
      status.textContent = '지금!';
      later(() => { if (phase === 'out') finish(LATE, false); }, LATE * 1000);
    }, 600 + 4 * step + hold);
  }

  function press() {
    if (phase === 'lights') finish(0, true);
    else if (phase === 'out') finish((performance.now() - outAt) / 1000, false);
  }

  function finish(reaction, jump) {
    clearTimers();
    const guessed = !jump && reaction < rc.reactionMin;
    if (guessed) jump = true;
    phase = 'result';
    pad.disabled = true;
    lights.forEach((l) => l.classList.toggle('light-jump', jump));
    const delta = jump ? rc.jumpStartPenalty
      : Math.min(rc.reactionMaxLoss, Math.max(-rc.reactionMaxGain, (reaction - rc.reactionRef) * rc.reactionPerSecond));
    if (guessed) status.textContent = `부정 출발! 반응 ${reaction.toFixed(3)}초는 사람이 반응할 수 없을 만큼 빨라요 (${rc.reactionMin}초 미만 = 미리 짐작해서 누름). 내 두 드라이버 모두 ${rc.jumpStartPenalty}초 손해예요.`;
    else if (jump) status.textContent = `부정 출발! 신호가 꺼지기 전에 출발했어요. 내 두 드라이버 모두 ${rc.jumpStartPenalty}초 손해예요.`;
    else if (reaction >= LATE) status.textContent = `너무 늦었어요… 첫 랩에서 약 ${delta.toFixed(1)}초 손해예요.`;
    else {
      const word = reaction < 0.2 ? '완벽한 출발!' : reaction < rc.reactionRef ? '좋은 출발!' : reaction < 0.45 ? '보통 출발' : '조금 늦었어요';
      const fx = delta < -0.005 ? `약 ${(-delta).toFixed(2)}초 이득` : delta > 0.005 ? `약 ${delta.toFixed(2)}초 손해` : '이득도 손해도 없어요';
      status.textContent = `반응 ${reaction.toFixed(3)}초 · ${word} 내 두 드라이버 첫 랩에서 ${fx}.`;
    }
    const go = button('▶ 레이스 출발', () => close({ reaction: jump ? 0 : reaction, jump }), 'primary');
    setActions(go);
    go.focus();
  }

  pad.addEventListener('pointerdown', (e) => { e.preventDefault(); press(); });
  // 포인터 이벤트가 없는 오래된 브라우저
  if (!window.PointerEvent) pad.addEventListener('touchstart', (e) => { e.preventDefault(); press(); });
  const onKey = (e) => {
    if ((e.key === ' ' || e.key === 'Enter') && (phase === 'lights' || phase === 'out')) {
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
