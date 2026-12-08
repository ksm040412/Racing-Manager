// 드라이버 모드 시즌 끝 (5단계-5): 시즌 종료 화면, 계약 제안 화면(첫 팀 제안 카드 재사용), 커리어 요약(은퇴) 화면.
// 계산(성적, 평판, 제안, 은퇴 권유)은 sim/career.js가 한다. 이 파일은 그리기와 입력만.
import { el, box, button, confirmDialog, setChildren } from './dom.js';
import { saveCodeExport } from './save-code.js';
import { DRIVER_STAT_LABELS, teamById } from './format.js';
import { teamTag } from './widgets.js';
import { endSeasonReview, careerSummary, evaluateCareer, negotiationView } from '../sim/career.js';
import { gradeBadge } from './hall.js';
import { coinBadge, bonusText } from './legacy.js';
import { collectLine, collectShelf } from './collect.js';
import { collectStats } from '../sim/collect.js';
import { careerCoins, legacyBalance } from '../sim/legacy.js';
import { loadLegacy } from '../state.js';
import { meterBar, goalPanel, trustMeter, reputationMeter, rivalPanel } from './driver-parts.js';
import { offerGrid, offerDetail } from './driver-create.js';

const RETIRE_TEXT = {
  age: '42세가 되어 은퇴할 때가 됐어요. 이번 시즌이 마지막이에요.',
  decline: '나이가 들면서 능력치가 최고 때보다 많이 떨어졌어요. 은퇴를 생각해 볼 때예요.',
  noOffers: '다음 시즌 제안한 팀이 하나도 없어요. 은퇴를 생각해 볼 때예요.',
};

const WHY_LABEL = { age: '나이(42세)', decline: '능력치 하락', noOffers: '제안 없음', choice: '스스로 결정' };

const signed = (n) => `${n > 0 ? '+' : ''}${n}`;

/** 시즌 종료 화면: 순위, 팀 성적, 시즌 목표, 능력치·평판 변화, 다음 시즌(계약·은퇴) 선택 */
export function renderDriverSeasonEnd(ctx) {
  const { world, save } = ctx;
  const rv = endSeasonReview(ctx.baseWorld, save);
  const pd = save.playerDriver;
  const team = teamById(world, pd.contract.teamId);
  const s = rv.summary;
  const root = el('div', 'screen driver-season-end');
  root.style.setProperty('--team', team.color);
  root.appendChild(box('screen-header', button('← 홈', () => ctx.go('driverHome'), 'ghost'),
    box('header-text', el('h1', 'screen-title', `${rv.year} 시즌 종료`), el('p', 'header-sub', `${pd.name} · ${pd.age}세 · ${team.name}`))));

  // 성적 (5단계-25): 큰 순위 + 칩으로 한눈에
  const result = box('panel se-hero');
  if (s.champion) result.appendChild(el('p', 'se-champ', '🏆 드라이버 월드 챔피언!'));
  result.append(
    box('se-hero-main',
      box('se-big', el('span', 'se-big-num', `${s.position}`), el('span', 'se-big-unit', `위 / ${s.of}명`)),
      box('se-hero-text', el('span', 'se-hero-title', '드라이버 순위'), el('span', 'se-hero-pts', `${s.points}점`))),
    box('se-chips',
      el('span', `res-chip${s.wins ? ' good' : ''}`, `우승 ${s.wins}`),
      el('span', `res-chip${s.podiums ? ' good' : ''}`, `포디움 ${s.podiums}`),
      el('span', 'res-chip', `${team.name} ${s.team.position}위 / ${s.team.of}팀 · ${s.team.points}점`)),
  );
  const tableBtn = button('전체 순위표 보기 →', () => ctx.go('driverStandings'), 'ghost');
  tableBtn.classList.add('drv-next');
  result.appendChild(tableBtn);

  // 시즌 목표: 이뤘는지 배지로
  const goal = goalPanel(rv.goal);
  goal.classList.add('se-goal', rv.goalMet ? 'se-goal-ok' : 'se-goal-miss');
  goal.querySelector('.panel-title').appendChild(el('span', `se-badge ${rv.goalMet ? 'se-badge-ok' : 'se-badge-miss'}`, rv.goalMet ? '✓ 달성' : '✗ 못 이룸'));

  // 능력치 변화: 줄마다 시작 → 지금, 변화 칩
  const change = box('panel drv-change');
  change.appendChild(el('h2', 'panel-title', '능력치 변화'));
  const list = box('se-stats');
  const row = (label, from, to, total = false) => {
    const d = Math.round((to - from) * 10) / 10;
    list.appendChild(box(`se-stat${total ? ' se-stat-total' : ''}`,
      el('span', 'se-stat-label', label),
      el('span', 'se-stat-val', `${from} → ${to}`),
      el('span', `se-delta${d > 0 ? ' up' : d < 0 ? ' down' : ''}`, d ? signed(d) : '±0')));
  };
  for (const [k, label] of DRIVER_STAT_LABELS) {
    const x = rv.stats.find((y) => y.stat === k);
    row(label, x.from, x.to);
  }
  row('합계', rv.statSum.from, rv.statSum.to, true);
  change.append(list, el('p', 'hint', '다음 시즌이 되면 나이가 1살 많아지고, 나이에 따라 능력치가 조금 오르거나 내려가요 (훈련으로 올린 값은 그대로).'));

  // 평판·팀 신뢰도: 단계 카드 (시즌 순위 보너스까지 반영한 평판)
  const standing = box('panel');
  standing.appendChild(el('h2', 'panel-title', '평판과 팀 신뢰도'));
  const repRace = Math.round((rv.reputation.now - rv.reputation.from) * 10) / 10;
  const repSeason = Math.round((rv.reputation.to - rv.reputation.now) * 10) / 10;
  const rep = reputationMeter(world, rv.reputation.to, Math.round((rv.reputation.to - rv.reputation.from) * 10) / 10, true);
  rep.insertBefore(el('p', 'lvl-next', `이번 시즌: 레이스 ${signed(repRace)} · 시즌 순위${rv.rivalWon ? '·라이벌' : ''} ${signed(repSeason)}`), rep.querySelector('.lvl-next'));
  standing.appendChild(box('lvl-pair', rep,
    trustMeter(world, rv.trust, rv.trustFrom === null ? null : Math.round((rv.trust - rv.trustFrom) * 10) / 10, true)));

  // 라이벌 대결 결과 (5단계-30)
  let rival = null;
  if (rv.rival) {
    rival = rivalPanel(rv.rival, rv.rival.teamId ? teamById(world, rv.rival.teamId) : null, world.driverMode.rival);
    rival.classList.add('se-goal', rv.rivalWon ? 'se-goal-ok' : 'se-goal-miss');
    rival.querySelector('.panel-title').textContent = '라이벌 대결';
    rival.querySelector('.panel-title').appendChild(el('span', `se-badge ${rv.rivalWon ? 'se-badge-ok' : 'se-badge-miss'}`, rv.rivalWon ? `✓ 이김 · 평판 +${rv.reputation.rival}` : '✗ 짐'));
  }
  root.append(result, goal, ...(rival ? [rival] : []), standing, change, nextPanel(ctx, rv));
  return root;
}

/** 다음 시즌 선택: 계약이 남았으면 시작, 끝났으면 제안 보기, 은퇴 권유면 은퇴 / 한 시즌 더 */
function nextPanel(ctx, rv) {
  const panel = box('panel drv-next-season');
  panel.appendChild(el('h2', 'panel-title', '다음 시즌'));
  const actions = box('drv-detail-actions');
  const retireBtn = (primary) => button('은퇴하기', async () => {
    if (!rv.retire.forced) {
      const ok = await confirmDialog({
        title: '정말 은퇴할까요?',
        message: '은퇴하면 이 드라이버로는 더 달릴 수 없어요. 커리어 요약을 보여줄게요.',
        confirmLabel: '은퇴하기',
        danger: true,
      });
      if (!ok) return;
    }
    ctx.retireDriver();
  }, primary ? 'primary' : 'ghost');

  if (rv.retire.forced) {
    panel.appendChild(el('p', 'warning-text', RETIRE_TEXT.age));
    actions.appendChild(retireBtn(true));
    panel.appendChild(actions);
    return panel;
  }
  if (rv.retire.advise) panel.appendChild(box('drv-retire-advice', el('strong', null, '은퇴 권유'), el('p', null, RETIRE_TEXT[rv.retire.reason])));

  let go;
  const retireLink = rv.retire.advise ? null : retireBtn(false); // 권유가 없어도 시즌 끝에는 언제든 은퇴할 수 있다
  if (rv.contractLeft) {
    panel.appendChild(el('p', null, `계약이 ${rv.contract.untilYear}년까지 남아 있어서 다음 시즌에도 같은 팀에서 달려요.`));
    go = button(rv.retire.advise ? '한 시즌 더 뛰기 →' : `${rv.year + 1} 시즌 시작 →`, () => ctx.driverNextSeason(null), 'primary');
  } else if (rv.offers.length) {
    const renew = rv.offers.some((o) => o.renew);
    panel.appendChild(el('p', null, `계약이 끝났어요. 팀 ${rv.offers.length}곳이 제안했어요${renew ? ' (지금 팀 재계약 포함)' : ' (지금 팀은 재계약하지 않았어요)'}.`));
    go = button(rv.retire.advise ? '한 시즌 더 뛰기 (제안 보기) →' : '계약 제안 보기 →', () => ctx.openDriverContract(), 'primary');
  } else {
    panel.appendChild(el('p', null, '계약이 끝났고 제안한 팀이 없어요. 한 시즌 더 뛰려면 가장 약한 팀의 1년짜리 "마지막 기회" 계약을 받아야 해요.'));
    go = button('한 시즌 더 뛰기 (마지막 기회) →', () => ctx.openDriverContract(), 'primary');
  }
  go.classList.add('drv-next');
  if (rv.retire.advise) actions.append(retireBtn(false), go);
  else actions.append(go, retireLink);
  panel.appendChild(actions);
  return panel;
}

/** 계약 제안 화면 (첫 팀 제안 카드 재사용). ctx.driverChoice = { offers, picked, year } */
export function renderDriverContract(ctx) {
  const { world, save } = ctx;
  const choice = ctx.driverChoice;
  const root = el('div', 'screen');
  const last = choice.offers.length === 1 && choice.offers[0].lastChance;
  root.append(
    box('screen-header', button('← 시즌 종료', () => ctx.go('driverSeasonEnd'), 'ghost'), el('h1', 'screen-title', `${choice.year + 1} 시즌 계약 제안`)),
    el('p', 'hint', last
      ? '제안한 팀이 없어서, 가장 약한 팀이 1년·최저 연봉으로 마지막 기회를 줬어요.'
      : `${save.playerDriver.name} 선수에게 팀 ${choice.offers.length}곳이 제안했어요. 카드를 눌러 자세히 보고 계약할 팀을 고르세요.`),
  );
  root.appendChild(offerGrid(ctx, world, save, choice, 'driverContract'));
  const picked = choice.offers.find((o) => o.teamId === choice.picked) || null;
  if (picked) {
    root.appendChild(offerDetail(ctx, world, save, picked, {
      startYear: choice.year + 1,
      sign: (offer) => ctx.driverNextSeason(offer),
      back: () => { choice.picked = null; ctx.go('driverContract'); },
      confirmMessage: null,
      nego: (() => { const v = negotiationView(ctx.baseWorld, save, picked); return v ? { view: v, ask: (kind) => ctx.driverNegotiate(picked.teamId, kind) } : null; })(),
    }));
  }
  return root;
}

/** 커리어 요약 (은퇴한 뒤): 시즌 수, 우승, 포디움, 챔피언, 거쳐 간 팀, 최고 순위, 시즌별 기록, "새 커리어 시작" */
export function renderDriverCareer(ctx) {
  const { world, save } = ctx;
  const pd = save.playerDriver;
  const c = careerSummary(save);
  const root = el('div', 'screen driver-career');
  const lastTeam = teamById(world, pd.contract.teamId);
  root.style.setProperty('--team', lastTeam.color);
  root.appendChild(box('screen-header', box('header-text',
    el('h1', 'screen-title', `${pd.name} 커리어`),
    el('p', 'header-sub', c.retired
      ? `${c.firstYear}~${c.lastYear} · ${c.retired.age}세에 은퇴 (${WHY_LABEL[c.retired.why]}${c.retired.mid ? ' · 시즌 중' : ''})`
      : `${c.firstYear}~ · 현역`))));
  root.appendChild(scoreCard(ctx, pd));
  if (c.retired) root.appendChild(coinCard(ctx, pd));
  // 수집품 (5단계-10)
  root.appendChild(box('panel', el('h2', 'panel-title', '수집품'), el('p', null, collectLine(ctx.baseWorld, pd)), collectShelf(ctx.baseWorld, pd)));

  const big = (label, value) => box('drv-career-stat', el('span', 'drv-career-num', String(value)), el('span', 'meta-label', label));
  root.appendChild(box('panel', el('h2', 'panel-title', '통산 기록'), box('drv-career-grid',
    big('시즌', c.seasons),
    big('우승', c.wins),
    big('포디움', c.podiums),
    big('드라이버 챔피언', c.championships),
    big('최고 순위', c.best ? `${c.best}위` : '-'),
    big('통산 포인트', c.points),
  ), c.best ? el('p', 'hint', `최고 순위는 ${c.bestYear} 시즌 ${c.best}위예요.`) : null));

  const teams = box('panel', el('h2', 'panel-title', `거쳐 간 팀 (${c.teams.length}곳)`));
  teams.appendChild(box('drv-career-teams', ...c.teams.map((id) => {
    const seasons = c.rows.filter((r) => r.t === id).length;
    return teamTag(teamById(world, id), `${teamById(world, id).name} · ${seasons}시즌`);
  })));
  root.appendChild(teams);

  const hist = box('panel', el('h2', 'panel-title', '시즌별 기록'));
  const table = el('table', 'data-table drv-career-table');
  const head = el('tr');
  head.append(el('th', null, '시즌'), el('th', null, '팀'), el('th', 'num', '나이'), el('th', 'num', '순위'), el('th', 'num', '포인트'), el('th', 'num', '우승'), el('th', 'num', '포디움'), el('th', 'num', '목표'));
  table.appendChild(head);
  for (const r of c.rows) {
    const tr = el('tr', r.ch ? 'drv-row-champ' : null);
    tr.append(el('td', null, r.part ? `${r.y} (${r.n || 0}레이스, 시즌 중 은퇴)` : String(r.y)), el('td', null, teamById(world, r.t).name), el('td', 'num', String(r.a)), el('td', 'num', `${r.ch ? '🏆 ' : ''}${r.p}위`),
      el('td', 'num', String(r.pts)), el('td', 'num', String(r.w)), el('td', 'num', String(r.pd)), el('td', 'num', r.g ? '✓' : '-'));
    table.appendChild(tr);
  }
  hist.appendChild(box('table-wrap', table));
  root.appendChild(hist);

  const again = button('새 커리어 시작 →', () => ctx.newDriver(), 'primary');
  again.classList.add('drv-next');
  const hall = button('명예의 전당 보기', () => ctx.go('hallOfFame'), 'ghost');
  hall.classList.add('drv-next');
  root.appendChild(hall);
  const extra = el('div');
  const code = button('세이브 코드 만들기', () => {
    setChildren(extra, saveCodeExport(save, ctx.baseWorld));
    extra.scrollIntoView({ block: 'start' });
  }, 'ghost');
  root.appendChild(box('drv-detail-actions', button('타이틀', () => ctx.go('title'), 'ghost'), code, again));
  root.appendChild(el('p', 'hint', '새 커리어를 시작해서 첫 팀과 계약하면 이 기록은 지워져요. 남기고 싶으면 먼저 "세이브 코드 만들기"로 코드를 복사해 두세요.'));
  root.appendChild(extra);
  return root;
}

/** 코인 카드 (5단계-7): 이 커리어가 남긴 코인, 남은 코인, 코인 강화로 가기 */
function coinCard(ctx, pd) {
  const world = ctx.baseWorld;
  const ev = evaluateCareer(world, pd);
  const col = collectStats(world, pd);
  const got = careerCoins(world, { s: ev.total, ch: ev.facts.championships, w: ev.facts.wins, p: ev.facts.podiums, cl: col.count, cs: col.setsDone });
  const balance = legacyBalance(world, loadLegacy(world)).balance;
  const k = world.driverMode.legacy.coins;
  const parts = [`총점 ${ev.total}`];
  if (ev.facts.championships) parts.push(`챔피언 ${ev.facts.championships}번 ×${k.champion}`);
  if (ev.facts.wins) parts.push(`우승 ${ev.facts.wins}번 ×${k.win}`);
  if (ev.facts.podiums) parts.push(`포디움 ${ev.facts.podiums}번 ×${k.podium}`);
  if (col.count && k.item) parts.push(`수집품 ${col.count}개 ×${k.item}`);
  if (col.setsDone && k.set) parts.push(`완성 세트 ${col.setsDone}개 ×${k.set}`);
  const card = box('panel legacy-earned',
    box('legacy-boost-head', el('h2', 'panel-title', '받은 코인'), coinBadge(got, 'coin-badge-big')),
    el('p', 'hint', `${parts.join(' + ')} (소수점 버림). 은퇴할 때 한 번만 받아요`),
    el('p', null, `남은 코인 ${balance}`),
  );
  const bt = bonusText(world, pd.bonus);
  if (bt) card.appendChild(el('p', 'hint', `이 드라이버가 받은 코인 강화: ${bt}`));
  card.appendChild(button('코인 강화 →', () => ctx.openAcademy('driverCareer'), 'primary'));
  return card;
}

/** "인생 채점" 카드: 총점과 등급, 칭호, 항목별 막대 5개(배점 대비), 한 줄 총평, 하이라이트. 계산은 career.js evaluateCareer */
function scoreCard(ctx, pd) {
  const ev = evaluateCareer(ctx.baseWorld, pd);
  const card = box(`panel career-score grade-card-${ev.grade}`);
  card.appendChild(el('h2', 'panel-title', '인생 채점'));
  card.appendChild(box('career-score-head',
    box('career-score-total', el('span', 'career-score-num', String(ev.total)), el('span', 'career-score-of', '/ 100')),
    box('career-score-grade', gradeBadge(ev.grade, 'grade-badge-big'), el('span', 'career-score-title', ev.title))));
  const bars = box('career-score-bars');
  for (const p of ev.parts) {
    bars.appendChild(box('stat-row career-score-row',
      el('span', 'stat-label', p.label),
      meterBar(p.score / p.max, 'var(--accent)'),
      el('span', 'stat-value', `${p.score} / ${p.max}`)));
  }
  card.append(bars, el('p', 'career-score-line', ev.summary));
  if (ev.highlights.length) {
    card.appendChild(el('h3', 'mini-title', '하이라이트'));
    const ul = el('ul', 'career-highlights');
    for (const text of ev.highlights) ul.appendChild(el('li', null, text));
    card.appendChild(ul);
  }
  card.appendChild(el('p', 'hint', '성취 40(챔피언·우승·포디움) · 성장 25(능력치 증가·잠재력 달성) · 꾸준함 15(시즌 수·포인트·리타이어) · 도전 10(더 좋은 팀으로) · 평판 10(평판·팀 신뢰도). 등급 S 90 · A 75 · B 60 · C 40 이상'));
  return card;
}
