// 드라이버 모드: 드라이버 만들기 화면과 첫 팀 제안 화면 (5단계-2).
// 계산(포인트 규칙, 잠재력, 제안)은 sim/career.js가 한다. 이 파일은 그리기와 입력만.
// 만드는 중인 드라이버는 ctx.driverDraft (브라우저 메모리에만, 계약하면 세이브가 된다)
import { el, box, button, confirmDialog } from './dom.js';
import { DRIVER_STAT_LABELS, CAR_STATS, TIER_LABEL, formatMoney, starText, teamView } from './format.js';
import {
  creationRules, startingStats, statPoints, setCreationStat, spreadCreationStats, creationProblems,
  rollTalent, previewStars, createDriver, generateOffers, NAME_MAX,
} from '../sim/career.js';
import { randomSeed, loadLegacy } from '../state.js';
import { legacyWorld, emptyBoost, boostCost, legacyBalance } from '../sim/legacy.js';
import { boostPanel } from './legacy.js';
import { PERK_IDS, perkDefs } from '../sim/perks.js';

/** 새 초안 (시드는 새로). boost: 코인 "이번만 강화" 단계 (5단계-7) */
export function newDriverDraft(world) {
  const seed = randomSeed();
  return { seed, name: '', nationality: '', stats: startingStats(world), perks: [], boost: emptyBoost(), offers: null, picked: null };
}

function statBar(label, value, color) {
  const fill = el('span', 'bar-fill');
  fill.style.width = `${Math.max(0, Math.min(100, value))}%`;
  fill.style.background = color;
  return box('stat-row drv-bar', el('span', 'stat-label', label), box('bar', fill), el('span', 'stat-value', String(value)));
}

export function renderDriverCreate(ctx) {
  if (!ctx.driverDraft) ctx.driverDraft = newDriverDraft(ctx.baseWorld);
  const draft = ctx.driverDraft;
  // 코인 강화(영구 + 이번만)를 넣은 만들기 규칙 (sim/legacy.js legacyWorld)
  const legacy = loadLegacy(ctx.baseWorld);
  const world = legacyWorld(ctx.baseWorld, legacy.p, draft.boost);
  const rules = creationRules(world);
  // 강화를 줄여 범위를 벗어났으면 능력치를 처음부터
  if (statPoints(world, draft.stats).left < 0 || Object.values(draft.stats).some((v) => v > rules.max)) draft.stats = startingStats(world);
  const talent = rollTalent(world, draft.seed);
  const coinProblem = () => {
    const cost = boostCost(ctx.baseWorld, draft.boost);
    return cost > legacyBalance(ctx.baseWorld, legacy).balance ? [`코인이 모자라요 (이번만 강화 ${cost}코인). 이번만 강화를 줄여 주세요`] : [];
  };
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

  // 특기 (5단계-40): 하나 고른다
  if (!Array.isArray(draft.perks)) draft.perks = [];
  const defs = perkDefs(world);
  const perkPanel = box('panel');
  const perkGrid = box('perk-grid');
  perkGrid.setAttribute('role', 'group');
  perkGrid.setAttribute('aria-label', '특기 고르기');
  const perkBtns = {};
  for (const id of PERK_IDS) {
    const d = defs[id];
    if (!d) continue;
    const b = el('button', 'seg-btn perk-btn');
    b.type = 'button';
    b.append(el('span', 'perk-name', d.name), el('span', 'perk-desc', d.desc));
    b.addEventListener('click', () => { draft.perks = [id]; paint(); });
    perkBtns[id] = b;
    perkGrid.appendChild(b);
  }
  perkPanel.append(el('h2', 'panel-title', '특기'), el('p', 'hint', '레이스에서 그 상황이 오면 조금 더 잘해요. 하나 골라 주세요.'), perkGrid);

  const problems = el('p', 'warning-text');
  problems.setAttribute('aria-live', 'polite');
  const next = button('다음: 팀 제안 보기 →', () => {
    if (creationProblems(world, draft).length || coinProblem().length) return paint(true);
    const driver = createDriver(world, draft, draft.seed);
    draft.offers = generateOffers(world, driver, draft.seed);
    draft.picked = null;
    ctx.go('driverOffers');
  }, 'primary');
  next.classList.add('drv-next');

  // 코인 강화: 바꾸면 규칙이 바뀌므로 화면을 다시 그린다 (스크롤 위치는 그대로)
  const boost = boostPanel(ctx, draft, () => {
    const y = window.scrollY;
    ctx.go('driverCreate');
    window.scrollTo(0, y);
  });
  root.append(who, boost, statsPanel, potPanel, perkPanel, problems, next);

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
    for (const [id, b] of Object.entries(perkBtns)) {
      const on = draft.perks.includes(id);
      b.classList.toggle('seg-on', on);
      b.setAttribute('aria-pressed', String(on));
    }
    const n = previewStars(world, talent);
    stars.textContent = starText(n);
    stars.setAttribute('aria-label', `잠재력 별 ${n}개 (5개 중)`);
    const list = [...creationProblems(world, draft), ...coinProblem()];
    problems.textContent = showProblems || problems.textContent ? list.join(' · ') : '';
    problems.hidden = !problems.textContent;
    next.classList.toggle('btn-soft-disabled', list.length > 0);
  }
  name.addEventListener('input', () => { draft.name = name.value; paint(); });
  nat.addEventListener('change', () => { draft.nationality = nat.value; paint(); });
  paint();
  return root;
}

/** 제안 카드 (첫 팀 제안과 시즌 끝 계약 제안에서 같이 쓴다). save: 세이브(시즌 끝이면 개발된 차량·지금 드라이버), 첫 제안이면 null */
export function offerCard(world, save, offer, picked, onPick) {
  const team = teamView(world, save, offer.teamId);
  const card = el('button', `team-card offer-card${picked ? ' offer-card-picked' : ''}`);
  card.type = 'button';
  card.style.setProperty('--team', team.color);
  card.setAttribute('aria-pressed', picked ? 'true' : 'false');
  card.append(
    box('team-card-head', el('span', 'team-card-name', team.name),
      offer.renew && !offer.lastChance ? el('span', 'offer-tag', '재계약') : null,
      offer.lastChance ? el('span', 'offer-tag offer-tag-last', '마지막 기회') : null,
      el('span', `tier-badge tier-${team.tier}`, TIER_LABEL[team.tier])),
    box('team-card-meta',
      box('meta-item', el('span', 'meta-label', '연봉'), el('span', 'meta-value', `${formatMoney(offer.salary)} / 시즌`)),
      box('meta-item', el('span', 'meta-label', '계약'), el('span', 'meta-value', `${offer.years}시즌`)),
      box('meta-item', el('span', 'meta-label', '팀메이트'), el('span', 'meta-value', offer.teammate ? `${offer.teammate.name} (${offer.teammate.rating})` : '-')),
      box('meta-item', el('span', 'meta-label', '팀 목표'), el('span', 'meta-value', offer.goal.text)),
    ),
    el('span', 'offer-card-more', picked ? '아래에서 자세히 보기 ↓' : '눌러서 자세히 보기'),
  );
  card.addEventListener('click', onPick);
  return card;
}

/**
 * 제안 자세히 + 계약 버튼. opts: { startYear 계약 첫 시즌, sign(offer) 계약, back() 다른 제안 보기, confirmMessage 계약 전에 물을 말(없으면 안 묻는다) }
 */
export function offerDetail(ctx, world, save, offer, opts) {
  const team = teamView(world, save, offer.teamId);
  const out = offer.replaces ? world.drivers.find((d) => d.id === offer.replaces) : null;
  const seatText = offer.renew
    ? '지금 팀에 그대로 남아요.'
    : out
      ? `계약하면 ${out.name} 선수 자리에 들어가요 (원래 드라이버는 팀을 떠나요).`
      : '계약하면 팀의 빈자리에 들어가요.';
  const panel = box('panel offer-detail');
  panel.style.setProperty('--team', team.color);
  const title = el('h2', 'panel-title', `${team.name} 제안 자세히`);
  const parts = [
    title,
    box('team-card-meta',
      box('meta-item', el('span', 'meta-label', '연봉'), el('span', 'meta-value', `${formatMoney(offer.salary)} / 시즌`)),
      box('meta-item', el('span', 'meta-label', '계약 기간'), el('span', 'meta-value', `${offer.years}시즌 (${opts.startYear}~${opts.startYear + offer.years - 1})`)),
      box('meta-item', el('span', 'meta-label', '팀 목표'), el('span', 'meta-value', offer.goal.text)),
      box('meta-item', el('span', 'meta-label', '예상 팀 순위'), el('span', 'meta-value', `${offer.rank}위 / ${world.teams.length}팀`)),
    ),
    el('h3', 'mini-title', '차량'),
    box('team-card-stats', ...CAR_STATS.map(([key, label]) => statBar(label, Math.round(team.car[key] * 10) / 10, team.color))),
    offer.teammate ? el('h3', 'mini-title', `팀메이트: ${offer.teammate.name} (종합 ${offer.teammate.rating})`) : null,
    offer.teammate ? box('team-card-stats', ...DRIVER_STAT_LABELS.map(([key, label]) => statBar(label, offer.teammate.stats[key], team.color))) : null,
    el('p', 'hint', seatText),
    offer.lead ? el('p', 'ok-text', '⭐ 1번 드라이버 대우: 레이스에서 팀메이트에게 양보하라는 팀 오더가 없어요.') : null,
    opts.nego ? negotiationBox(offer, opts.nego) : null,
  ];
  for (const part of parts) if (part) panel.appendChild(part);
  const sign = button(offer.renew ? '재계약하기' : '이 팀과 계약', async () => {
    if (opts.confirmMessage) {
      const ok = await confirmDialog({
        title: `${team.name}와 계약할까요?`,
        message: opts.confirmMessage,
        confirmLabel: '계약하기',
        danger: true,
      });
      if (!ok) return;
    }
    opts.sign(offer);
  }, 'primary');
  const back = button('다른 제안 보기', opts.back, 'ghost');
  panel.appendChild(box('drv-detail-actions', back, sign));
  return panel;
}

const NEGO_LABEL = {
  salary: ['💰 연봉 25% 더', '연봉을 올려 달라고 해요'],
  years: ['📅 계약 1시즌 더 길게', '오래 머물 자리를 지켜요'],
  lead: ['⭐ 1번 드라이버 대우', '팀 오더로 양보하지 않아요'],
};

/** 연봉 협상 칸 (5단계-30): 요구 3가지와 성공 확률. nego: { view(career.js negotiationView), ask(kind) } */
function negotiationBox(offer, nego) {
  const v = nego.view;
  const panel = box('drv-nego', el('h3', 'mini-title', '연봉 협상 (팀마다 한 번)'));
  if (v.done) {
    const [label] = NEGO_LABEL[v.done.kind];
    panel.appendChild(el('p', v.done.ok ? 'ok-text' : 'warning-text', v.done.ok ? `✅ 협상 성공: ${label}. 위 조건에 반영했어요.` : `❌ 협상 실패: ${label}. 처음 조건 그대로예요.`));
    return panel;
  }
  const list = box('drv-answers');
  for (const o of v.options) {
    const [label, sub] = NEGO_LABEL[o.kind];
    const b = el('button', 'btn btn-ghost drv-answer');
    b.type = 'button';
    b.append(el('span', 'drv-answer-text', label), el('span', 'drv-answer-hint', o.can ? `${sub} · 성공 확률 약 ${o.chance}%` : o.why));
    b.disabled = !o.can;
    b.addEventListener('click', () => nego.ask(o.kind));
    list.appendChild(b);
  }
  panel.append(list, el('p', 'hint', v.canWalk
    ? `평판이 높을수록, 다른 팀 제안이 많을수록 잘 받아 줘요${offer.renew ? ' (재계약은 팀 신뢰도도 봐요)' : ''}. 실패하면 약 ${v.walkAway}% 확률로 팀이 제안을 거둬들여요.`
    : `평판이 높을수록 잘 받아 줘요${offer.renew ? ' (재계약은 팀 신뢰도도 봐요)' : ''}. 다른 제안이 없어서 실패해도 이 제안은 남아요.`));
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
  root.appendChild(offerGrid(ctx, world, null, draft, 'driverOffers'));
  if (picked) {
    root.appendChild(offerDetail(ctx, world, null, picked, {
      startYear: world.season.startYear,
      sign: (offer) => ctx.startDriverGame(offer),
      back: () => { draft.picked = null; ctx.go('driverOffers'); },
      confirmMessage: ctx.save ? '지금 저장된 게임은 지워지고 드라이버 모드 새 게임이 시작돼요.' : null,
    }));
  }
  return root;
}

/** 제안 카드 목록. holder: { offers, picked } (누르면 picked를 바꾸고 screen을 다시 그린 뒤 자세히 보기로 내려간다) */
export function offerGrid(ctx, world, save, holder, screen) {
  const picked = holder.offers.find((o) => o.teamId === holder.picked) || null;
  return box('team-grid offer-grid', ...holder.offers.map((o) => offerCard(world, save, o, o === picked, () => {
    holder.picked = o.teamId;
    ctx.go(screen);
    const detail = document.querySelector('.offer-detail');
    if (detail) {
      detail.scrollIntoView({ block: 'start' });
      const btn = detail.querySelector('.btn-primary');
      if (btn) btn.focus({ preventScroll: true });
    }
  })));
}
