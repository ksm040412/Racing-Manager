// 드라이버 모드 훈련 탭 (5단계-4): 훈련 포인트로 능력치를 하나씩 올린다. 비용·한도 계산은 sim/career.js (trainingView, spendTrainingPoint)
// 누를 때마다 화면 전체를 다시 그리지 않고 글자만 바꾼다 (손가락으로 여러 번 누르기 편하게, 스크롤 유지)
import { el, box, button, toast } from './dom.js';
import { DRIVER_STAT_LABELS, starText } from './format.js';
import { trainingView, xpStatus, potentialStars } from '../sim/career.js';
import { meterBar } from './driver-parts.js';

export function renderDriverTraining(ctx) {
  const world = ctx.baseWorld;
  const root = el('div', 'screen driver-training');
  const color = world.teams.find((t) => t.id === ctx.save.playerDriver.contract.teamId);
  root.style.setProperty('--team', color ? color.color : 'var(--accent)');
  const points = el('div', 'drv-big');
  const xpLine = el('p', 'hint');
  const head = box('panel', el('h2', 'panel-title', '훈련 포인트'), points, xpLine,
    el('p', 'hint', '능력치를 골라 1씩 올려요. 높은 능력치일수록 한 칸 비용이 커요. 잠재력 한도에 닿으면 더 오르지 않아요. 남은 포인트는 다음 주말로 넘어가요.'));
  const list = box('panel drv-train-list');
  list.appendChild(el('h2', 'panel-title', '능력치'));
  const stars = el('p', 'hint');
  const rows = {};
  for (const [key, label] of DRIVER_STAT_LABELS) {
    const value = el('span', 'drv-stat-value');
    const barSlot = el('div', 'drv-train-bar');
    const note = el('span', 'hint drv-train-note');
    const btn = button('', () => {
      if (ctx.train(key)) paint();
      else toast('포인트가 모자라거나 한계에 닿았어요');
    }, 'primary');
    btn.classList.add('drv-train-btn');
    btn.setAttribute('aria-label', `${label} 1 올리기`);
    rows[key] = { value, barSlot, note, btn };
    list.appendChild(box('drv-train-row',
      box('drv-train-info', box('drv-stat-head', el('span', 'drv-stat-name', label), value), barSlot, note),
      btn));
  }
  list.appendChild(stars);
  root.append(head, list);

  function paint() {
    const d = ctx.save.playerDriver;
    points.textContent = `${d.trainingPoints}점`;
    const xs = xpStatus(world, d);
    xpLine.textContent = `경험치 ${d.xp} · 다음 포인트까지 ${xs.left}`;
    for (const v of trainingView(world, d)) {
      const r = rows[v.stat];
      r.value.textContent = String(v.value);
      while (r.barSlot.firstChild) r.barSlot.removeChild(r.barSlot.firstChild);
      r.barSlot.appendChild(meterBar(v.value / 100, 'var(--team)'));
      r.btn.textContent = v.atLimit ? '한계' : `+1 (${v.cost}점)`;
      r.btn.disabled = !v.canAfford;
      r.note.textContent = v.atLimit ? '잠재력 한도에 닿았어요' : v.canAfford ? '' : `포인트 ${v.cost - d.trainingPoints}점 더 필요`;
    }
    stars.textContent = `잠재력 ${starText(potentialStars(world, d.potential))} (정확한 한도는 숨겨져 있어요)`;
  }
  paint();
  return root;
}
