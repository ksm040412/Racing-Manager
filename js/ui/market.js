// 드라이버 시장: 계약이 끝나는 내 드라이버 재계약, 계약이 끝나는 다른 팀 드라이버·무소속 드라이버에게 연봉 제안.
// 수락·거절 계산은 js/sim/career.js(makeOffer)가 한다. 계약은 다음 시즌부터 적용된다.
import { el, box, button, setChildren, toast } from './dom.js';
import { teamById, formatMoney } from './format.js';
import { teamTag } from './widgets.js';
import { marketView } from '../sim/career.js';
import { isSeasonOver } from '../sim/season.js';

const REASON = {
  money: '연봉이 너무 적대요. 금액을 올려 보세요.',
  team: '연봉은 괜찮은데, 팀 순위가 낮아서 망설여요. 더 많이 주거나 팀 순위를 올려 보세요.',
  close: '조금만 더 주면 받아들일 것 같대요.',
  seat: '다음 시즌 빈자리가 없어요.',
  cap: '연봉 한도를 넘어요. 금액을 낮추거나 다른 계약을 취소하세요.',
  range: '금액이나 계약 기간이 잘못됐어요.',
  notAvailable: '지금은 계약할 수 없는 드라이버예요.',
};

export function renderMarket(ctx) {
  const root = box('screen market-screen');
  // 제안 상자 상태는 메모리에만 둔다 (이 화면 안에서 다시 그릴 때만 유지)
  ctx.market = { open: null, salary: 0, years: 1, msg: null };
  const draw = () => setChildren(root, ...content(ctx, draw));
  draw();
  return root;
}

function content(ctx, redraw) {
  const { world, save } = ctx;
  const view = marketView(world, save);
  const myTeam = teamById(world, save.playerTeamId);
  const st = ctx.market;
  const out = [];
  out.push(box('screen-header',
    button('← 팀', () => ctx.go('team'), 'ghost'),
    el('h1', 'screen-title', '드라이버 시장')));
  out.push(el('p', 'hint', `여기서 맺은 계약은 다음 시즌(${view.year + 1})부터 적용돼요. ${view.year} 시즌으로 계약이 끝나는 드라이버와 무소속 드라이버에게 제안할 수 있어요. 한 번 거절당하면 다음 레이스가 끝난 뒤 다시 제안할 수 있어요.`));

  // 요약
  const summary = box('panel market-summary');
  summary.style.setProperty('--team', myTeam.color);
  summary.appendChild(box('market-stats',
    box('big-stat', el('span', 'big-stat-value', `${Math.max(0, view.seatsFree)}자리`), el('span', 'big-stat-label', `${view.year + 1} 시즌 빈자리`)),
    box('big-stat', el('span', 'big-stat-value', `${formatMoney(view.committed)} / ${formatMoney(view.cap)}`), el('span', 'big-stat-label', '다음 시즌 연봉 합 / 한도'))));
  if (view.seatsFree > 0) {
    summary.appendChild(el('p', 'hint', `빈자리를 시즌이 끝날 때까지 못 채우면 남은 드라이버 중에서 자동으로 채워요.`));
  }
  out.push(summary);

  if (st.msg) out.push(box(`panel market-msg ${st.msg.ok ? 'msg-ok' : 'msg-fail'}`, el('p', null, st.msg.text)));

  // 내 드라이버
  const mine = box('panel', el('h2', 'panel-title', '내 드라이버'));
  for (const m of view.mine) {
    const d = m.driver;
    const row = box('market-row');
    row.appendChild(box('market-info',
      teamTag(myTeam, d.name),
      el('span', 'market-meta', `${d.age}세 · 능력 ${m.rating} · 연 ${formatMoney(d.salary)} · ${d.contractEnd}년까지`)));
    if (m.signing) {
      row.appendChild(box('market-actions',
        el('span', 'market-done', `재계약 · 연 ${formatMoney(m.signing.s)} · ${view.year + m.signing.y}년까지`),
        button('취소', () => cancel(ctx, d, redraw), 'ghost')));
    } else if (m.expiring) {
      row.appendChild(box('market-actions', offerButton(ctx, m, '재계약 제안', view, redraw)));
    }
    mine.appendChild(row);
    if (st.open === d.id) mine.appendChild(offerBox(ctx, m, view, redraw));
  }
  if (!view.mine.some((m) => m.expiring)) mine.appendChild(el('p', 'hint', '이번 시즌에 계약이 끝나는 내 드라이버는 없어요.'));
  out.push(mine);

  // 새로 맺은 계약
  const fresh = view.signings.filter((s) => !save.teams[save.playerTeamId].driverIds.includes(s.d));
  if (fresh.length) {
    const panel = box('panel', el('h2', 'panel-title', '다음 시즌 새 계약'));
    for (const s of fresh) {
      panel.appendChild(box('market-row',
        box('market-info', teamTag(myTeam, s.driver.name), el('span', 'market-meta', `연 ${formatMoney(s.s)} · ${view.year + s.y}년까지`)),
        box('market-actions', button('취소', () => cancel(ctx, s.driver, redraw), 'ghost'))));
    }
    out.push(panel);
  }

  // 후보
  const list = box('panel', el('h2', 'panel-title', `계약할 수 있는 드라이버 (${view.candidates.filter((c) => !c.signing).length}명)`));
  const traits = world.career.traits;
  for (const c of view.candidates) {
    if (c.signing) continue;
    const d = c.driver;
    const team = c.teamId ? teamById(world, c.teamId) : null;
    const tr = traits[d.trait] || traits.balanced;
    const row = box('market-row');
    const info = box('market-info',
      team ? teamTag(team, d.name) : box('team-tag', el('span', 'dot dot-free'), document.createTextNode(d.name)),
      el('span', 'market-meta', `${team ? team.name : '무소속'} · ${d.age}세 · 능력 ${c.rating}`),
      el('span', 'market-meta', `성향: ${tr.name} (${tr.note}) · 시장 가치 약 ${formatMoney(c.value)}`));
    row.appendChild(info);
    row.appendChild(box('market-actions', offerButton(ctx, c, '연봉 제안', view, redraw)));
    list.appendChild(row);
    if (st.open === d.id) list.appendChild(offerBox(ctx, c, view, redraw));
  }
  if (!view.candidates.length) list.appendChild(el('p', 'hint', '지금은 계약할 수 있는 드라이버가 없어요.'));
  out.push(list);
  return out;
}

function offerButton(ctx, item, label, view, redraw) {
  const open = ctx.market.open === item.driver.id;
  const lockedLabel = isSeasonOver(ctx.world, ctx.save) ? '이번 시즌 거절함' : '거절함 · 다음 레이스 뒤';
  const b = button(item.locked ? lockedLabel : open ? '닫기' : label, () => {
    const st = ctx.market;
    st.msg = null;
    if (open) {
      st.open = null;
    } else {
      st.open = item.driver.id;
      const room = Math.max(1, Math.floor(view.cap - view.committed));
      st.salary = Math.max(1, Math.min(room, Math.round(item.value), ctx.world.career.maxOfferSalary));
      st.years = item.driver.age >= 33 ? 1 : 2;
    }
    redraw();
  }, open ? 'ghost' : 'primary');
  b.disabled = item.locked || (!open && view.seatsFree <= 0);
  return b;
}

function offerBox(ctx, item, view, redraw) {
  const st = ctx.market;
  const c = ctx.world.career;
  const d = item.driver;
  const panel = box('offer-box');
  panel.appendChild(el('p', 'mini-title', `${d.name}에게 제안`));

  const value = el('span', 'offer-value', formatMoney(st.salary));
  const step = (delta) => {
    st.salary = Math.max(c.rookies.salary, Math.min(c.maxOfferSalary, Math.round(st.salary + delta)));
    redraw();
  };
  const stepper = box('offer-stepper',
    button('−5', () => step(-5), 'ghost'),
    button('−1', () => step(-1), 'ghost'),
    value,
    button('+1', () => step(1), 'ghost'),
    button('+5', () => step(5), 'ghost'));
  panel.appendChild(box('offer-line', el('span', 'mini-label', '한 시즌 연봉'), stepper));

  const seg = box('seg');
  for (let y = 1; y <= c.maxContractYears; y++) {
    const b = el('button', `seg-btn${st.years === y ? ' seg-on' : ''}`, `${y}년`);
    b.type = 'button';
    b.addEventListener('click', () => {
      st.years = y;
      redraw();
    });
    seg.appendChild(b);
  }
  panel.appendChild(box('offer-line', el('span', 'mini-label', `계약 기간 (${view.year + st.years}년까지)`), seg));

  const after = view.committed + st.salary;
  panel.appendChild(el('p', `hint${after > view.cap ? ' warn-text' : ''}`,
    `시장 가치 약 ${formatMoney(item.value)} · 제안하면 다음 시즌 연봉 합 ${formatMoney(after)} / 한도 ${formatMoney(view.cap)}`));
  const send = button('제안하기', () => {
    const result = ctx.offer(d.id, st.salary, st.years);
    if (result.ok) {
      st.open = null;
      st.msg = { ok: true, text: `${d.name}: 수락! 다음 시즌부터 연 ${formatMoney(st.salary)}, ${view.year + st.years}년까지 계약이에요.` };
      toast(`${d.name} 계약 성공!`);
    } else {
      const last = isSeasonOver(ctx.world, ctx.save) && ['money', 'team', 'close'].includes(result.reason)
        ? ' (이번 시즌에는 더 제안할 수 없어요)' : '';
      st.msg = { ok: false, text: `${d.name}: 거절. ${REASON[result.reason] || ''}${last}` };
      if (['money', 'team', 'close'].includes(result.reason)) st.open = null;
    }
    redraw();
  }, 'primary');
  send.disabled = after > view.cap;
  panel.appendChild(box('row', send));
  return panel;
}

function cancel(ctx, d, redraw) {
  ctx.cancelSigning(d.id);
  ctx.market.msg = { ok: false, text: `${d.name} 계약을 취소했어요.` };
  redraw();
}
