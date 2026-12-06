// 레이스 주말 ① 예선 단계 위의 "차량 세팅" 칸 (차량 세팅 맞추기 미니게임, 설정에서 끌 수 있음).
// 다운포스·기어비를 −/+로 정하고 연습 주행을 하면 드라이버 피드백이 나온다. 예선을 시작하면 잠긴다.
// 계산은 sim/setup.js 함수를 불러서 한다. 상태는 ctx.weekend.setup { setting, runs } (메모리에만)
import { el, box, button } from './dom.js';
import { SETUP_KEYS, setupTarget, defaultSetup, practiceRun, feedbackSize, setupDelta } from '../sim/setup.js';

const NAMES = { downforce: '다운포스', gear: '기어비' };
const ENDS = { downforce: ['낮게 (직선 빠름)', '높게 (코너 빠름)'], gear: ['짧게 (가속 빠름)', '길게 (최고 속도)'] };

/** 드라이버 한마디 (off = 세팅 − 정답) */
export function feedbackText(world, key, off) {
  const size = feedbackSize(world, off);
  if (size === 'ok') return key === 'downforce' ? '다운포스는 딱 좋아요.' : '기어비는 딱 좋아요.';
  const much = size === 'big' ? '많이' : '조금';
  if (key === 'downforce') {
    return off > 0 ? `직선에서 ${much} 느려요. 다운포스를 줄여 주세요.` : `코너에서 ${much} 미끄러워요. 다운포스를 늘려 주세요.`;
  }
  return off > 0 ? `코너를 빠져나올 때 ${much} 굼떠요. 기어를 짧게 해 주세요.` : `직선 끝에서 엔진이 ${much} 막혀요. 기어를 길게 해 주세요.`;
}

/** 세팅이 이번 주말에 주는 효과 글 (예선을 시작한 뒤에만 보여준다) */
export function setupEffectText(world, wk) {
  const st = wk.setup;
  if (!st || !st.runs.length) return null;
  const d = st.delta;
  if (d === undefined) return null;
  if (d < 0) return `차량 세팅: 잘 맞았어요. 이번 주말 랩마다 약 ${(-d).toFixed(2)}초 빨라요.`;
  if (d > 0) return `차량 세팅: 잘 안 맞았어요. 이번 주말 랩마다 약 ${d.toFixed(2)}초 느려요.`;
  return '차량 세팅: 보통이에요 (효과 없음).';
}

/** 예선을 시작할 때 부른다: 세팅을 잠그고 효과(랩마다 초)를 정한다. 연습 주행을 안 했으면 0 */
export function lockSetup(world, wk) {
  const st = wk.setup;
  if (!st || st.delta !== undefined) return st ? st.delta || 0 : 0;
  st.delta = st.runs.length ? setupDelta(world, setupTarget(world, wk.circuitId, wk.seed), st.setting) : 0;
  return st.delta;
}

export function setupPanel(ctx, redraw) {
  const { world } = ctx;
  const wk = ctx.weekend;
  const s = world.balance.setup;
  if (!wk.setup) wk.setup = { setting: defaultSetup(world), runs: [] };
  const st = wk.setup;
  const locked = wk.quali.sessions.length > 0;
  const panel = el('section', 'panel setup-panel');
  panel.appendChild(el('h2', 'panel-title', '차량 세팅'));

  if (locked) {
    const fx = setupEffectText(world, wk);
    panel.appendChild(el('p', 'hint', fx
      ? `${fx} (다운포스 ${st.setting.downforce} · 기어비 ${st.setting.gear})`
      : '이번 주말은 연습 주행을 하지 않아 기본 세팅으로 달려요 (효과 없음).'));
    return panel;
  }

  const left = s.practiceRuns - st.runs.length;
  panel.appendChild(el('p', 'hint', `서킷에 맞게 다운포스와 기어비를 정하고 연습 주행을 해 보세요. 드라이버가 어느 쪽이 안 맞는지 알려 줘요 (${s.practiceRuns}번까지). 예선을 시작할 때의 세팅이 정답에 가까울수록 이번 주말 내내 조금 빨라지고, 멀면 조금 느려져요. 연습 주행을 안 하면 효과 없음.`));

  for (const key of SETUP_KEYS) {
    const value = st.setting[key];
    const minus = button('−', () => { st.setting[key] = Math.max(s.min, value - 1); redraw(); }, 'ghost');
    const plus = button('+', () => { st.setting[key] = Math.min(s.max, value + 1); redraw(); }, 'ghost');
    minus.classList.add('setup-step');
    plus.classList.add('setup-step');
    minus.setAttribute('aria-label', `${NAMES[key]} 낮추기`);
    plus.setAttribute('aria-label', `${NAMES[key]} 올리기`);
    minus.disabled = value <= s.min;
    plus.disabled = value >= s.max;
    const meter = box('setup-meter');
    for (let v = s.min; v <= s.max; v++) meter.appendChild(el('span', `setup-cell${v === value ? ' setup-cell-on' : ''}${v < value ? ' setup-cell-fill' : ''}`));
    const valueText = el('span', 'setup-value', String(value));
    valueText.setAttribute('aria-live', 'polite');
    panel.appendChild(box('setup-row',
      box('setup-label', el('span', 'setup-name', NAMES[key]), valueText),
      box('setup-control', minus, meter, plus),
      box('setup-ends', el('span', null, ENDS[key][0]), el('span', null, ENDS[key][1]))));
  }

  const runBtn = button(left > 0 ? `연습 주행 (남은 ${left}번)` : '연습 주행 끝', () => {
    const r = practiceRun(world, setupTarget(world, wk.circuitId, wk.seed), st.setting, st.runs.length);
    if (r) st.runs.push(r);
    redraw();
  }, 'primary');
  runBtn.disabled = left <= 0;
  runBtn.classList.add('setup-run');
  panel.appendChild(runBtn);

  // 연습 주행 기록 (최근 것이 위)
  if (st.runs.length) {
    const list = el('ol', 'setup-runs');
    st.runs.map((r, i) => ({ r, i })).reverse().forEach(({ r, i }) => {
      const li = el('li', 'setup-run-item');
      li.appendChild(el('p', 'setup-run-head', `연습 ${i + 1} · 다운포스 ${r.setting.downforce} · 기어비 ${r.setting.gear}`));
      for (const f of r.feedback) {
        const size = feedbackSize(world, f.off);
        li.appendChild(el('p', `setup-fb setup-fb-${size}`, `📻 ${feedbackText(world, f.key, f.off)}`));
      }
      list.appendChild(li);
    });
    panel.appendChild(list);
  }
  return panel;
}
