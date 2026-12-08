// 자동 진행 요약 (5단계-29): "다음 중요한 레이스까지 자동 진행"으로 지나간 라운드를 한눈에 보여 준다.
// 계산은 sim(season.js, keyrace.js)이 한다. 이 파일은 그리기만.
import { el, box, button } from './dom.js';
import { teamById, driverById, RETIRE_REASON, formatMoney, formatWallet } from './format.js';
import { teamTag } from './widgets.js';
import { raceSummary, isSeasonOver } from '../sim/season.js';
import { nextKeyRace, KEY_REASON_TEXT } from '../sim/keyrace.js';

const signed = (n) => `${n > 0 ? '+' : ''}${Math.round(n * 10) / 10}`;

/** 내 드라이버 한 줄 결과 글: "8위 · 4점" / "리타이어 (충돌)" */
function placeText(row, points) {
  if (!row) return '-';
  if (row.status === 'finished') return `${row.position}위${points ? ` · ${points}점` : ''}`;
  if (row.status === 'dsq') return '실격';
  return `리타이어${row.retireReason && RETIRE_REASON[row.retireReason] ? ` (${RETIRE_REASON[row.retireReason]})` : ''}`;
}

/** 중요한 레이스 이유 글: "챔피언 싸움 (선두와 12점) · 비 예보 (60%)" */
export function keyReasonText(k) {
  return k.reasons.map((r) => `${KEY_REASON_TEXT[r.id] || r.id}${r.detail ? ` (${r.detail})` : ''}`).join(' · ');
}

export function renderAutoSummary(ctx) {
  const { world, save } = ctx;
  const sum = ctx.autoSummary;
  const driverMode = sum.driverMode;
  const teamId = driverMode ? save.playerDriver.contract.teamId : save.playerTeamId;
  const team = teamById(world, teamId);
  const root = el('div', 'screen auto-summary');
  root.style.setProperty('--team', team.color);
  const first = sum.rounds[0];
  const last = sum.rounds[sum.rounds.length - 1];
  root.appendChild(box('screen-header', box('header-text',
    el('h1', 'screen-title', '자동 진행 결과'),
    el('p', 'header-sub', first ? `라운드 ${first.round}${last !== first ? ` ~ ${last.round}` : ''} · ${sum.rounds.length}레이스를 팀 지시대로 달렸어요` : '자동으로 달린 레이스가 없어요'))));

  // 합계
  let pts = 0;
  const list = box('panel');
  list.appendChild(el('h2', 'panel-title', '라운드별 결과'));
  for (const r of sum.rounds) {
    const s = raceSummary(world, r.result, teamId);
    const circuit = world.circuits[r.round - 1];
    const winner = s.winner ? driverById(world, s.winner.driverId) : null;
    const card = box('auto-round');
    card.appendChild(box('auto-round-head', el('span', 'auto-round-no', `R${r.round}`), el('span', 'auto-round-name', circuit.name)));
    const ids = driverMode ? [save.playerDriver.id] : s.mine.map((x) => x.driverId);
    for (const id of ids) {
      const row = s.rows.find((x) => x.driverId === id);
      pts += row ? row.points : 0;
      card.appendChild(box('mini-row', teamTag(team, driverById(world, id).name), el('span', `mini-value${row && row.points ? ' auto-pts' : ''}`, placeText(row, row && row.points))));
    }
    if (winner && !ids.includes(winner.id)) card.appendChild(el('p', 'hint auto-winner', `우승 ${winner.name} (${teamById(world, s.winner.teamId).name})`));
    else if (winner) card.appendChild(el('p', 'ok-text auto-winner', '🏆 우승!'));
    list.appendChild(card);
  }

  const totals = box('panel');
  totals.appendChild(el('h2', 'panel-title', '그동안 바뀐 것'));
  const tiles = box('stat-tiles');
  const tile = (label, value, sub = null) => box('stat-tile', el('span', 'st-label', label), el('span', 'st-value', value), sub ? el('span', 'st-sub', sub) : null);
  tiles.appendChild(tile(driverMode ? '얻은 포인트' : '팀 포인트', `${pts}점`));
  if (driverMode) {
    const pd = save.playerDriver;
    const xp = sum.rounds.reduce((a, r) => a + (r.growth ? r.growth.xp : 0), 0);
    const tp = sum.rounds.reduce((a, r) => a + (r.growth ? r.growth.trainingPoints : 0), 0);
    tiles.append(
      tile('경험치', `+${xp}`),
      tile('훈련 포인트', `+${tp}`, `가진 ${pd.trainingPoints}점`),
      tile('팀 신뢰도', `${pd.trust}`, signed(pd.trust - sum.before.trust)),
      tile('평판', `${Math.round(pd.reputation * 10) / 10}`, signed(pd.reputation - sum.before.reputation)),
      tile('지갑', formatWallet(pd.money), `+${formatWallet(pd.money - sum.before.money)}`),
    );
  } else {
    const budget = save.teams[save.playerTeamId].budget;
    tiles.appendChild(tile('팀 예산', formatMoney(budget), `${budget - sum.before.budget >= 0 ? '+' : '−'}${formatMoney(Math.abs(budget - sum.before.budget))}`));
  }
  totals.appendChild(tiles);
  if (driverMode && save.playerDriver.trainingPoints > 0) totals.appendChild(el('p', 'hint', '훈련 포인트가 쌓였어요. 다음 레이스 전에 훈련 탭에서 써 보세요.'));
  // 소식·부상 (5단계-30)
  if (driverMode && save.playerDriver.event && !save.playerDriver.event.done) totals.appendChild(el('p', 'warning-text', '📰 새 소식이 생겼어요. 홈에서 확인하고 골라 주세요.'));
  if (driverMode && sum.rounds.some((r) => r.growth && r.growth.story && r.growth.story.healed)) totals.appendChild(el('p', 'ok-text', '그동안 부상이 다 나았어요.'));

  // 다음
  const nextPanel = box('panel auto-next');
  const over = isSeasonOver(world, save);
  const home = driverMode ? 'driverHome' : 'home';
  let go;
  if (over) {
    nextPanel.appendChild(el('p', null, '시즌 마지막 레이스까지 끝났어요.'));
    go = button('시즌 마무리 보기 →', () => { ctx.autoSummary = null; ctx.go(driverMode ? 'driverSeasonEnd' : 'seasonEnd'); }, 'primary');
  } else {
    const k = nextKeyRace(world, save);
    const c = world.circuits[save.round];
    nextPanel.append(
      el('p', 'next-race-label', `다음 레이스 · 라운드 ${save.round + 1}`),
      el('h2', 'next-race-name', c.name),
      k && k.key ? el('p', 'key-badge', `⭐ 중요한 레이스 · ${keyReasonText(k)}`) : null,
    );
    go = button('홈으로 →', () => { ctx.autoSummary = null; ctx.go(home); }, 'primary');
  }
  go.classList.add('btn-big');
  nextPanel.appendChild(go);

  root.append(totals, nextPanel, list);
  return root;
}
