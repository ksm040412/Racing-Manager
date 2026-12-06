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

/** 경험치·훈련 포인트·신뢰도 요약 (숫자 칸 + 막대) */
export function growthSummary(world, driver) {
  const xs = xpStatus(world, driver);
  const trustColor = driver.trust >= 55 ? 'var(--ok)' : driver.trust >= 30 ? 'var(--warn)' : 'var(--danger)';
  return box('drv-growth',
    box('drv-growth-item',
      box('drv-growth-head', el('span', 'meta-label', '경험치'), el('span', 'meta-value', `${driver.xp}`)),
      meterBar(xs.into / xs.per, 'var(--accent)'),
      el('span', 'hint', `다음 훈련 포인트까지 ${xs.left}`)),
    box('drv-growth-item',
      box('drv-growth-head', el('span', 'meta-label', '훈련 포인트'), el('span', 'meta-value drv-tp', `${driver.trainingPoints}점`)),
      el('span', 'hint', '레이스 주말마다 +3, 경험치 100마다 +1')),
    box('drv-growth-item',
      box('drv-growth-head', el('span', 'meta-label', '팀 신뢰도'), el('span', 'meta-value', `${driver.trust} / 100`)),
      meterBar(driver.trust / 100, trustColor),
      el('span', 'hint', `${trustWord(driver.trust)} · 요청 수락 약 ${acceptChance(world, driver.trust)}%`)),
    box('drv-growth-item',
      box('drv-growth-head', el('span', 'meta-label', '평판'), el('span', 'meta-value', `${driver.reputation} / 100`)),
      meterBar(driver.reputation / 100, 'var(--accent)'),
      el('span', 'hint', '우승·포디움·기대 이상 성적으로 올라요. 높을수록 좋은 팀이 제안해요')),
  );
}

/** 시즌 목표 진행 막대. p: career.js goalProgress 결과 */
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
