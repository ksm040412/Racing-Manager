// 드라이버 모드: 드라이버 만들기 화면과 첫 팀 제안 화면 (5단계-2).
// 계산(포인트 규칙, 잠재력, 제안)은 sim/career.js가 한다. 이 파일은 그리기와 입력만.
// 만드는 중인 드라이버는 ctx.driverDraft (브라우저 메모리에만, 계약하면 세이브가 된다)
import { el, box, button, confirmDialog } from './dom.js';
import { DRIVER_STAT_LABELS, CAR_STATS, TIER_LABEL, formatMoney, starText, teamView } from './format.js';
import {
  creationRules, startingStats, statPoints, setCreationStat, spreadCreationStats, creationProblems,
  rollTalent, previewStars, createDriver, generateOffers, NAME_MAX,
} from '../sim/career.js';
import { randomSeed } from '../state.js';

/** 새 초안 (시드는 새로) */
export function newDriverDraft(world) {
  const seed = randomSeed();
  return { seed, name: '', nationality: '', stats: startingStats(world), talent: rollTalent(world, seed), offers: null, picked: null };
}

function statBar(label, value, color) {
  const fill = el('span', 'bar-fill');
  fill.style.width = `${Math.max(0, Math.min(100, value))}%`;
  fill.style.background = color;
  return box('stat-row drv-bar', el('span', 'stat-label', label), box('bar', fill), el('span', 'stat-value', String(value)));
}

export function renderDriverCreate(ctx) {
  const world = ctx.baseWorld;
  if (!ctx.driverDraft) ctx.driverDraft = newDriverDraft(world);
  const draft = ctx.driverDraft;
  const rules = creationRules(world);
  const root = el('div', 'screen driver-create');
  root.append(
    box('screen-header', button('← 뒤로', () => ctx.go('modeSelect'), 'ghost'), el('h1', 'screen-title', '드라이버 만들기')),
    el('p', 'hint', `${rules.age}세 신인 드라이버로 시작해요. 이름과 국적을 정하고 능력치 포인트를 나눠 주세요.`),
  );

  // 이름·국적
  const who = box('panel');
  who.appendChild(el('h2', 'panel-title', '기본 정보'));
  const nameLabel = el('label', 'field-label', `이름 (${NAME_MAX}글자까지)`);
  nameLabel.htmlFor = 'drv-name';
  const name = el('input', 'name-input drv-input');
  name.id = 'drv-name';
  name.type = 'text';
  name.maxLength = NAME_MAX;
  name.autocomplete = 'off';
  name.placeholder = '예: 김민수';
  name.value = draft.name;
  const natLabel = el('label', 'field-label', '국적');
  natLabel.htmlFor = 'drv-nat';
  const nat = el('select', 'name-input drv-input');
  nat.id = 'drv-nat';
  const none = el('option', null, '골라 주세요');
  none.value = '';
  nat.appendChild(none);
  for (const n of world.driverMode.nationalities) {
    const o = el('option', null, n);
    o.value = n;
    nat.appendChild(o);
  }
  nat.value = draft.nationality;
  who.append(nameLabel, name, natLabel, nat, box('drv-age', el('span', 'field-label', '나이'), el('span', 'drv-age-value', `${rules.age}세 (고정)`)));

  // 능력치
  const statsPanel = box('panel');
  statsPanel.appendChild(el('h2', 'panel-title', '능력치 나누기'));
  const summary = el('p', 'drv-points');
  summary.setAttribute('aria-live', 'polite');
  statsPanel.appendChild(summary);
  statsPanel.appendChild(el('p', 'hint', `항목마다 ${rules.min}~${rules.max}점. 합계 ${rules.total}점을 모두 나눠야 해요.`));
  const rows = {};
  for (const [key, label] of DRIVER_STAT_LABELS) {
    const value = el('span', 'drv-stat-value');
    const minus = button('−', () => change(key, draft.stats[key] - 1), 'ghost');
    const plus = button('+', () => change(key, draft.stats[key] + 1), 'ghost');
    minus.setAttribute('aria-label', `${label} 1 내리기`);
    plus.setAttribute('aria-label', `${label} 1 올리기`);
    const range = el('input', 'drv-range');
    range.type = 'range';
    range.min = String(rules.min);
    range.max = String(rules.max);
    range.step = '1';
    range.setAttribute('aria-label', label);
    range.addEventListener('input', () => change(key, Number(range.value)));
    rows[key] = { value, minus, plus, range };
    statsPanel.appendChild(box('drv-stat', box('drv-stat-head', el('span', 'drv-stat-name', label), value), box('drv-stat-controls', minus, range, plus)));
  }
  statsPanel.appendChild(box('drv-stat-actions',
    button('남은 포인트 고르게 나누기', () => { draft.stats = spreadCreationStats(world, draft.stats); paint(); }, 'ghost'),
    button('처음으로', () => { draft.stats = startingStats(world); paint(); }, 'ghost'),
  ));

  // 잠재력 (별만)
  const potPanel = box('panel');
  const stars = el('p', 'drv-stars');
  potPanel.append(
    el('h2', 'panel-title', '잠재력'),
    stars,
    el('p', 'hint', '앞으로 얼마나 성장할 수 있는지 대략 보여줘요. 정확한 숫자는 숨겨져 있어요.'),
  );

  const problems = el('p', 'warning-text');
  problems.setAttribute('aria-live', 'polite');
  const next = button('다음: 팀 제안 보기 →', () => {
    if (creationProblems(world, draft).length) return paint(true);
    const driver = createDriver(world, draft, draft.seed);
    draft.offers = generateOffers(world, driver, draft.seed);
    draft.picked = null;
    ctx.go('driverOffers');
  }, 'primary');
  next.classList.add('drv-next');

  root.append(who, statsPanel, potPanel, problems, next);

  function change(key, v) {
    draft.stats = setCreationStat(world, draft.stats, key, v);
    paint();
  }
  function paint(showProblems = false) {
    const { sum, left } = statPoints(world, draft.stats);
    summary.textContent = `남은 포인트 ${left}점 · 합계 ${sum} / ${rules.total}`;
    summary.classList.toggle('drv-points-done', left === 0);
    for (const [key] of DRIVER_STAT_LABELS) {
      const r = rows[key];
      const v = draft.stats[key];
      r.value.textContent = String(v);
      r.range.value = String(v);
      r.minus.disabled = v <= rules.min;
      r.plus.disabled = v >= rules.max || left <= 0;
    }
    const n = previewStars(world, draft.talent);
    stars.textContent = starText(n);
    stars.setAttribute('aria-label', `잠재력 별 ${n}개 (5개 중)`);
    const list = creationProblems(world, draft);
    problems.textContent = showProblems || problems.textContent ? list.join(' · ') : '';
    problems.hidden = !problems.textContent;
    next.classList.toggle('btn-soft-disabled', list.length > 0);
  }
  name.addEventListener('input', () => { draft.name = name.value; paint(); });
  nat.addEventListener('change', () => { draft.nationality = nat.value; paint(); });
  paint();
  return root;
}

function offerCard(world, offer, picked, onPick) {
  const team = teamView(world, null, offer.teamId);
  const card = el('button', `team-card offer-card${picked ? ' offer-card-picked' : ''}`);
  card.type = 'button';
  card.style.setProperty('--team', team.color);
  card.setAttribute('aria-pressed', picked ? 'true' : 'false');
  card.append(
    box('team-card-head', el('span', 'team-card-name', team.name), el('span', `tier-badge tier-${team.tier}`, TIER_LABEL[team.tier])),
    box('team-card-meta',
      box('meta-item', el('span', 'meta-label', '연봉'), el('span', 'meta-value', `${formatMoney(offer.salary)} / 시즌`)),
      box('meta-item', el('span', 'meta-label', '계약'), el('span', 'meta-value', `${offer.years}시즌`)),
      box('meta-item', el('span', 'meta-label', '팀메이트'), el('span', 'meta-value', `${offer.teammate.name} (${offer.teammate.rating})`)),
      box('meta-item', el('span', 'meta-label', '팀 목표'), el('span', 'meta-value', offer.goal.text)),
    ),
    el('span', 'offer-card-more', picked ? '아래에서 자세히 보기 ↓' : '눌러서 자세히 보기'),
  );
  card.addEventListener('click', onPick);
  return card;
}

function offerDetail(ctx, world, offer) {
  const team = teamView(world, null, offer.teamId);
  const out = world.drivers.find((d) => d.id === offer.replaces);
  const panel = box('panel offer-detail');
  panel.style.setProperty('--team', team.color);
  const title = el('h2', 'panel-title', `${team.name} 제안 자세히`);
  panel.append(
    title,
    box('team-card-meta',
      box('meta-item', el('span', 'meta-label', '연봉'), el('span', 'meta-value', `${formatMoney(offer.salary)} / 시즌`)),
      box('meta-item', el('span', 'meta-label', '계약 기간'), el('span', 'meta-value', `${offer.years}시즌 (${world.season.startYear}~${world.season.startYear + offer.years - 1})`)),
      box('meta-item', el('span', 'meta-label', '팀 목표'), el('span', 'meta-value', offer.goal.text)),
      box('meta-item', el('span', 'meta-label', '예상 팀 순위'), el('span', 'meta-value', `${offer.rank}위 / ${world.teams.length}팀`)),
    ),
    el('h3', 'mini-title', '차량'),
    box('team-card-stats', ...CAR_STATS.map(([key, label]) => statBar(label, team.car[key], team.color))),
    el('h3', 'mini-title', `팀메이트: ${offer.teammate.name} (종합 ${offer.teammate.rating})`),
    box('team-card-stats', ...DRIVER_STAT_LABELS.map(([key, label]) => statBar(label, offer.teammate.stats[key], team.color))),
    el('p', 'hint', `계약하면 ${out ? out.name : '드라이버 한 명'}의 자리를 대신하고, ${out ? out.name : '그 드라이버'}는 예비 드라이버가 돼요.`),
  );
  const sign = button('이 팀과 계약', async () => {
    if (ctx.save) {
      const ok = await confirmDialog({
        title: `${team.name}와 계약할까요?`,
        message: '지금 저장된 게임은 지워지고 드라이버 모드 새 게임이 시작돼요.',
        confirmLabel: '계약하기',
        danger: true,
      });
      if (!ok) return;
    }
    ctx.startDriverGame(offer);
  }, 'primary');
  const back = button('다른 제안 보기', () => { ctx.driverDraft.picked = null; ctx.go('driverOffers'); }, 'ghost');
  panel.appendChild(box('drv-detail-actions', back, sign));
  return panel;
}

export function renderDriverOffers(ctx) {
  const world = ctx.baseWorld;
  const draft = ctx.driverDraft;
  const root = el('div', 'screen');
  root.append(
    box('screen-header', button('← 뒤로', () => ctx.go('driverCreate'), 'ghost'), el('h1', 'screen-title', '첫 팀 제안')),
    el('p', 'hint', `${draft.name.trim()} 선수에게 팀 ${draft.offers.length}곳이 제안했어요. 카드를 눌러 자세히 보고 계약할 팀을 고르세요.`),
  );
  const picked = draft.offers.find((o) => o.teamId === draft.picked) || null;
  root.appendChild(box('team-grid offer-grid', ...draft.offers.map((o) => offerCard(world, o, o === picked, () => {
    draft.picked = o.teamId;
    ctx.go('driverOffers');
    const detail = document.querySelector('.offer-detail');
    if (detail) {
      detail.scrollIntoView({ block: 'start' });
      const btn = detail.querySelector('.btn-primary');
      if (btn) btn.focus({ preventScroll: true });
    }
  }))));
  if (picked) root.appendChild(offerDetail(ctx, world, picked));
  return root;
}
