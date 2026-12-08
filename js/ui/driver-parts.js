// 드라이버 모드 화면 조각 (홈·훈련·팀·결과에서 같이 쓴다): 능력치 막대, 신뢰도, 경험치, 평판, 시즌 목표 막대. 계산은 sim/career.js
import { el, box } from './dom.js';
import { DRIVER_STAT_LABELS } from './format.js';
import { acceptChance, xpStatus } from '../sim/career.js';

export function meterBar(ratio, color, cls = '') {
  const fill = el('span', 'bar-fill');
  fill.style.width = `${Math.max(0, Math.min(100, ratio * 100))}%`;
  fill.style.background = color;
  return box(`bar drv-meter ${cls}`.trim(), fill);
}

/** 능력치 5개 막대 */
export function statBars(driver, color) {
  return box('team-card-stats', ...DRIVER_STAT_LABELS.map(([k, label]) => {
    return box('stat-row drv-bar', el('span', 'stat-label', label), meterBar(driver.stats[k] / 100, color), el('span', 'stat-value', String(driver.stats[k])));
  }));
}

export function trustWord(trust) {
  if (trust >= 75) return '아주 믿어요';
  if (trust >= 55) return '믿는 편이에요';
  if (trust >= 40) return '보통이에요';
  if (trust >= 25) return '조금 의심해요';
  return '믿지 않아요';
}

// 팀 신뢰도·평판 단계 (5단계-25): 숫자만으로는 와닿지 않아서 이름 붙은 단계와 "지금 무엇이 달라지는지"를 같이 보여 준다
export const TRUST_LEVELS = [[0, '믿지 않음'], [25, '의심'], [40, '보통'], [55, '믿음'], [75, '핵심 드라이버']];
export const REP_LEVELS = [[0, '무명'], [15, '알려짐'], [35, '주목받음'], [60, '스타'], [85, '레전드']];

function levelOf(levels, v) {
  let i = 0;
  for (let k = 0; k < levels.length; k++) if (v >= levels[k][0]) i = k;
  return i;
}

/**
 * 단계 막대 카드: 이름 · 큰 숫자 · 단계 이름 / 단계 칸이 나뉜 막대 / 다음 단계까지 / 지금 효과 / 오르는 법·내리는 법
 * opts: { label, value, levels, delta(이번 변화, 없으면 null), effects: [글], up: 글, down: 글 }
 */
export function levelMeter(opts) {
  const { label, value, levels } = opts;
  const i = levelOf(levels, value);
  const v = Math.round(value * 10) / 10;
  const card = box(`lvl-meter lvl-${i}`);
  const head = box('lvl-head', el('span', 'lvl-label', label), el('span', 'lvl-value', String(v)), el('span', `lvl-badge lvl-b${i}`, levels[i][1]));
  if (opts.delta !== null && opts.delta !== undefined && opts.delta !== 0) {
    const d = Math.round(opts.delta * 10) / 10;
    head.appendChild(el('span', `lvl-delta ${d > 0 ? 'lvl-d-up' : 'lvl-d-down'}`, d > 0 ? `▲${d}` : `▼${-d}`));
  }
  card.appendChild(head);
  const bar = box('lvl-bar');
  levels.forEach(([from], k) => {
    const to = k + 1 < levels.length ? levels[k + 1][0] : 100;
    const seg = el('span', `lvl-seg lvl-s${k}${k === i ? ' lvl-on' : ''}`);
    seg.style.flex = String(to - from);
    bar.appendChild(seg);
  });
  const mark = el('span', 'lvl-mark');
  mark.style.left = `${Math.max(0, Math.min(100, value))}%`;
  bar.appendChild(mark);
  card.appendChild(bar);
  card.appendChild(box('lvl-names', ...levels.map(([from, name], k) => {
    const n = el('span', `lvl-name${k === i ? ' lvl-name-on' : ''}`, name);
    n.style.left = `${from}%`;
    return n;
  })));
  if (opts.delta) {
    const was = levelOf(levels, value - opts.delta);
    if (was !== i) card.appendChild(el('p', `lvl-change ${i > was ? 'lvl-d-up' : 'lvl-d-down'}`, `${i > was ? '단계가 올랐어요' : '단계가 내려갔어요'}: ${levels[was][1]} → ${levels[i][1]}`));
  }
  const next = levels[i + 1];
  card.appendChild(el('p', 'lvl-next', next ? `다음 단계 "${next[1]}"까지 ${Math.ceil((next[0] - value) * 10) / 10}` : '가장 높은 단계예요'));
  if (opts.effects && opts.effects.length) {
    const ul = el('ul', 'lvl-effects');
    for (const t of opts.effects) ul.appendChild(el('li', null, t));
    card.append(el('p', 'lvl-sub', '지금 효과'), ul);
  }
  if (opts.up || opts.down) {
    card.appendChild(box('lvl-how',
      opts.up ? el('span', 'lvl-up', `▲ ${opts.up}`) : null,
      opts.down ? el('span', 'lvl-down', `▼ ${opts.down}`) : null));
  }
  return card;
}

/** 팀 신뢰도 카드. world: driverMode 규칙이 있는 세계 */
export function trustMeter(world, trust, delta = null, brief = false) {
  const effects = [
    `피트 요청·출발 타이어 요청을 팀이 받아 줄 확률 약 ${acceptChance(world, trust)}%`,
    trust >= 55 ? '재계약 때 팀이 너그러워요 (성적이 조금 모자라도 붙잡아요)' : trust < 40 ? '재계약 때 팀이 까다로워요 (성적이 좋아야 붙잡아요)' : '재계약은 성적대로 판단해요',
  ];
  return levelMeter({
    label: '팀 신뢰도', value: trust, levels: TRUST_LEVELS, delta, effects,
    up: brief ? null : '팀메이트보다 앞, 기대보다 좋은 성적, 시즌 목표, 팀 오더 따르기',
    down: brief ? null : '팀메이트보다 뒤, 사고·실수, 내 잘못 충돌, 팀 오더 거절',
  });
}

/** 평판 카드 */
export function reputationMeter(world, rep, delta = null, brief = false) {
  const c = world.driverMode.contracts;
  const effects = [
    rep >= c.topReputation
      ? `강팀(예상 ${c.topRank}위 안 팀)도 계약을 제안할 수 있어요`
      : `강팀 제안 조건: 평판 ${c.topReputation} 이상 또는 시즌 ${c.topPlace}위 안 (지금 ${Math.ceil(c.topReputation - rep)} 모자라요)`,
    '높을수록 시즌 끝에 더 많은 팀이, 더 좋은 조건으로 제안해요',
  ];
  return levelMeter({
    label: '평판', value: rep, levels: REP_LEVELS, delta, effects,
    up: brief ? null : '우승·포디움, 기대보다 좋은 성적, 높은 시즌 순위',
    down: brief ? null : '포인트 없는 레이스가 이어짐, 시간이 지나면 조금씩 잊힘',
  });
}

/** 경험치·훈련 포인트 + 팀 신뢰도·평판 카드 */
export function growthSummary(world, driver) {
  const xs = xpStatus(world, driver);
  return box('drv-growth',
    box('drv-growth-item',
      box('drv-growth-head', el('span', 'meta-label', '경험치'), el('span', 'meta-value', `${driver.xp}`)),
      meterBar(xs.into / xs.per, 'var(--accent)'),
      el('span', 'hint', `다음 훈련 포인트까지 ${xs.left}`)),
    box('drv-growth-item',
      box('drv-growth-head', el('span', 'meta-label', '훈련 포인트'), el('span', 'meta-value drv-tp', `${driver.trainingPoints}점`)),
      el('span', 'hint', '레이스 주말마다 +3, 경험치 100마다 +1')),
    box('lvl-pair', trustMeter(world, driver.trust), reputationMeter(world, driver.reputation)),
  );
}

/** 시즌 목표 진행 막대. p: career.js goalProgress 결과 */
/**
 * 라이벌 카드 (5단계-30): 이름·팀, 이번 시즌 레이스 대결(누가 앞에서 끝났는지)과 포인트.
 * v: career.js rivalView 결과, team: { name, color }, rule: 보상 설명 한 줄 (world.json driverMode.rival)
 */
export function rivalPanel(v, team, rival) {
  const panel = box('panel drv-rival');
  panel.appendChild(el('h2', 'panel-title', '이번 시즌 라이벌'));
  const name = box('drv-rival-name', el('span', 'team-dot'), el('strong', null, v.name), el('span', 'hint', ` ${team ? team.name : ''} · 종합 ${v.rating}`));
  if (team) name.firstChild.style.background = team.color;
  panel.appendChild(name);
  const total = v.points.me + v.points.rival;
  panel.append(
    box('drv-goal-vs', meterBar(total ? v.points.me / total : 0.5, v.leading ? 'var(--ok)' : 'var(--warn)', 'drv-goal-bar'), el('span', 'drv-goal-mid')),
    box('team-card-meta',
      box('meta-item', el('span', 'meta-label', '포인트 (나 : 라이벌)'), el('span', 'meta-value', `${v.points.me} : ${v.points.rival}`)),
      box('meta-item', el('span', 'meta-label', '레이스 대결 (먼저 들어온 횟수)'), el('span', 'meta-value', v.races ? `${v.ahead} : ${v.behind}` : '아직 없음'))),
    el('p', 'hint', `${!v.races ? '시즌 시작 때 실력과 팀 수준이 나와 비슷한 드라이버로 정해요.' : v.leading ? '지금은 내가 앞서요.' : '지금은 라이벌이 앞서요.'} 레이스에서 라이벌보다 먼저 들어오면 평판 +${rival.beat}, 시즌 포인트에서 이기면 시즌 끝에 평판 +${rival.season}.`),
  );
  return panel;
}

/** 효과 한 줄 (인터뷰·이벤트, 5단계-30): { trust, rep, money, tp, xp, injury } → "신뢰도 +2 · 평판 +1" (없으면 '변화 없음') */
export function effectText(e) {
  if (!e) return '변화 없음';
  const sg = (v) => `${v > 0 ? '+' : ''}${Math.round(v * 100) / 100}`;
  const out = [];
  if (e.trust) out.push(`신뢰도 ${sg(e.trust)}`);
  if (e.rep) out.push(`평판 ${sg(e.rep)}`);
  if (e.money) out.push(`지갑 ${sg(e.money)}M`);
  if (e.tp) out.push(`훈련 포인트 ${sg(e.tp)}`);
  if (e.xp) out.push(`경험치 ${sg(e.xp)}`);
  if (e.injury) out.push(`부상: ${e.injury[0]}레이스 동안 속도·일관성 −${e.injury[1]}`);
  return out.length ? out.join(' · ') : '변화 없음';
}

export function goalPanel(p) {
  const panel = box('panel drv-goal');
  panel.appendChild(el('h2', 'panel-title', '시즌 목표'));
  panel.appendChild(box('drv-goal-head', el('strong', null, p.text), p.achieved ? el('span', 'win-badge', '달성!') : null));
  if (p.type === 'beatTeammate') {
    panel.appendChild(box('drv-goal-vs', meterBar(p.ratio, p.ahead ? 'var(--ok)' : 'var(--warn)', 'drv-goal-bar'), el('span', 'drv-goal-mid')));
    panel.appendChild(el('p', 'hint', `내 포인트 ${p.mine}점 vs 팀메이트 ${p.mate}점 · ${p.mine === 0 && p.mate === 0 ? '아직 둘 다 0점' : p.ahead ? '앞서고 있어요' : '뒤지고 있어요'} (시즌이 끝날 때 앞서면 달성)`));
  } else {
    panel.appendChild(meterBar(p.ratio, p.achieved ? 'var(--ok)' : 'var(--accent)', 'drv-goal-bar'));
    panel.appendChild(el('p', 'hint', `${p.value} / ${p.target}${p.type === 'podiums' ? '번 (포디움 = 3위 안)' : '번 (포인트 = 10위 안 완주)'}`));
  }
  return panel;
}
