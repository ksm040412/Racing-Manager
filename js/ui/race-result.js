// 레이스 결과: 최종 순위, 획득 포인트, 최고 랩, 완주·리타이어·실격, 날씨·세이프티카, 내 팀 요약.
// "계속"을 누르면 결과를 시즌에 반영하고 자동 저장한 뒤 홈(마지막 라운드면 시즌 종료)으로.
import { el, box, button } from './dom.js';
import { teamById, driverById, formatTime, formatMoney, missionText, MISSION_TIER_NAME, BONUS_NAME, RETIRE_REASON, SKY } from './format.js';
import { teamTag, tyreTag } from './widgets.js';
import { raceSummary } from '../sim/season.js';
import { sponsorPayout } from '../sim/economy.js';

const STATUS_LABEL = { finished: '완주', dnf: '리타이어', dsq: '실격' };

export function renderRaceResult(ctx) {
  const { world, save } = ctx;
  const { result, round, mission } = ctx.lastRace;
  const circuit = world.circuits.find((c) => c.id === result.circuitId);
  const summary = raceSummary(world, result, save.playerTeamId);
  const fl = result.fastestLap;
  const myTeam = teamById(world, save.playerTeamId);

  const root = box('screen result-screen');
  root.style.setProperty('--team', myTeam.color);
  root.appendChild(box('screen-header', box('header-text',
    el('p', 'header-sub', `라운드 ${round}/${world.circuits.length} · 결승 결과`),
    el('h1', 'screen-title', circuit.name))));
  root.appendChild(raceFacts(world, result));

  // 위쪽 요약: 우승, 최고 랩, 내 팀
  const top = box('result-top');
  if (summary.winner) {
    const w = summary.winner;
    top.appendChild(box('panel result-card',
      el('p', 'next-race-label', '우승'),
      box('result-big', teamTag(teamById(world, w.teamId), driverById(world, w.driverId).name)),
      el('p', 'hint', `${w.gridPosition}번째 출발 · ${formatTime(w.totalTime)}`)));
  }
  if (fl) {
    top.appendChild(box('panel result-card',
      el('p', 'next-race-label', '최고 랩'),
      box('result-big', teamTag(teamById(world, driverTeam(result, fl.driverId)), driverById(world, fl.driverId).name)),
      el('p', 'hint', `${formatTime(fl.time)} · ${fl.lap}랩`)));
  }
  const mine = box('panel result-card result-mine');
  mine.appendChild(el('p', 'next-race-label', '내 팀'));
  mine.appendChild(el('p', 'result-points', `+${summary.teamPoints}점`));
  summary.mine.forEach((row) => {
    let place = `${row.position}위 (${row.gridPosition}번째 출발)`;
    if (row.status === 'dsq') place = '실격 (타이어 규정 위반)';
    if (row.status === 'dnf') place = `리타이어 (${row.retiredLap}랩, ${RETIRE_REASON[row.retireReason] || ''})`;
    mine.appendChild(box('mini-row', teamTag(myTeam, driverById(world, row.driverId).name), el('span', 'mini-value', `${place} · +${row.points}점`)));
  });
  top.appendChild(mine);
  root.appendChild(top);
  root.appendChild(moneyCard(world, save, result, mission));

  // 전체 결과 표
  const table = el('table', 'data-table');
  const thead = el('thead');
  const head = el('tr');
  ['순위', '드라이버', '팀', '출발', '간격', '피트', '최고 랩', '상태', '점수'].forEach((h) => head.appendChild(el('th', null, h)));
  thead.appendChild(head);
  table.appendChild(thead);
  const tbody = el('tbody');
  summary.rows.forEach((row) => {
    const t = teamById(world, row.teamId);
    const tr = el('tr', row.teamId === save.playerTeamId ? 'row-mine' : null);
    const pos = el('td', 'num pos-cell', row.status === 'finished' ? String(row.position) : '-');
    pos.style.boxShadow = `inset 5px 0 0 ${t.color}`;
    tr.appendChild(pos);
    const name = el('td');
    name.appendChild(teamTag(t, driverById(world, row.driverId).name));
    tr.appendChild(name);
    tr.appendChild(el('td', 'dim', t.name));
    // 출발 대비 순위 변화
    const move = row.status === 'finished' ? row.gridPosition - row.position : 0;
    const start = el('td', 'num');
    start.appendChild(document.createTextNode(String(row.gridPosition)));
    if (move) start.appendChild(el('span', move > 0 ? 'move-up' : 'move-down', move > 0 ? ` ▲${move}` : ` ▼${-move}`));
    tr.appendChild(start);
    let gap = '-';
    if (row.status === 'finished') gap = row.position === 1 ? formatTime(row.totalTime) : `+${row.gap.toFixed(1)}초`;
    if (row.status === 'dnf') gap = `${row.retiredLap}랩`;
    tr.appendChild(el('td', 'num', gap));
    const tyres = el('td');
    const wrap = el('span', 'tyres');
    row.compoundsUsed.forEach((c) => wrap.appendChild(tyreTag(world, c)));
    tyres.appendChild(wrap);
    tyres.appendChild(el('span', 'dim', ` ${row.pitStops.length}번`));
    tr.appendChild(tyres);
    const best = el('td', `num${fl && fl.driverId === row.driverId ? ' fastest' : ''}`, row.bestLap ? formatTime(row.bestLap.time) : '-');
    tr.appendChild(best);
    // 리타이어는 이유만 (고장/사고) — 표가 세로 화면 너비를 넘지 않게
    const status = row.status === 'dnf' ? `${RETIRE_REASON[row.retireReason] || '리타이어'}` : STATUS_LABEL[row.status] || row.status;
    tr.appendChild(el('td', row.status === 'finished' ? 'dim' : 'status-bad', status));
    tr.appendChild(el('td', 'num', row.points ? `+${row.points}` : '0'));
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  root.appendChild(box('table-wrap', table));
  root.appendChild(el('p', 'hint', '보라색 기록이 이번 레이스 최고 랩이에요. 리타이어(상태 칸의 고장·사고, 간격 칸은 멈춘 랩)는 차 신뢰성이나 드라이버 실수·비·공격 페이스 때문에 생겨요. 리타이어·실격은 0점이에요.'));

  const last = round >= world.circuits.length;
  root.appendChild(el('p', 'hint', last
    ? '마지막 라운드예요. "계속"을 누르면 결과를 저장하고 시즌 결과를 보여줘요.'
    : '"계속"을 누르면 결과를 시즌 순위에 반영하고 자동 저장한 뒤 홈으로 가요.'));
  const next = button('계속', () => ctx.continueAfterRace(), 'primary');
  next.classList.add('btn-big');
  root.appendChild(box('row', next));
  return root;
}

/** 스폰서 미션 결과와 특별 보너스 (돈은 "계속"을 누를 때 들어온다) */
function moneyCard(world, save, result, mission) {
  const pay = sponsorPayout(world, save, result, mission);
  const panel = box('panel sponsor-result');
  panel.appendChild(el('h2', 'panel-title', '스폰서 미션 · 특별 보너스'));
  const m = pay.mission;
  if (m) {
    const line = box(`mission-result ${m.done ? 'mission-ok' : 'mission-fail'}`,
      el('span', 'mission-mark', m.done ? '✓ 성공' : '✗ 실패'),
      el('span', 'mission-text', `${MISSION_TIER_NAME[m.tier]} · ${missionText(world, m)}`),
      el('span', 'mission-reward', m.done ? `+${formatMoney(m.paid)}` : '0'));
    panel.appendChild(line);
  } else {
    panel.appendChild(el('p', 'hint', '이번 주말에는 스폰서 미션을 고르지 않았어요. 다음엔 레이스 주말 ① 예선 단계에서 골라 보세요.'));
  }
  const list = el('div', 'mini-list');
  for (const b of pay.bonuses) {
    const mineRow = b.teamId === save.playerTeamId;
    list.appendChild(box(`mini-row${mineRow ? ' mine' : ''}`,
      el('span', 'mini-label', BONUS_NAME[b.kind]),
      teamTag(teamById(world, b.teamId), driverById(world, b.driverId).name),
      el('span', `mini-value${mineRow ? ' money-in' : ''}`, `+${formatMoney(b.amount)}`)));
  }
  panel.appendChild(list);
  panel.appendChild(el('p', 'hint', pay.myBonus
    ? `내 팀 특별 보너스 +${formatMoney(pay.myBonus)}. 돈은 "계속"을 누르면 들어와요.`
    : '특별 보너스는 받은 팀에 들어가요 (이번엔 내 팀 없음). 돈은 "계속"을 누르면 들어와요.'));
  return panel;
}

/** 날씨·세이프티카·리타이어 한 줄 요약 */
function raceFacts(world, result) {
  const wx = result.weather;
  const parts = [];
  if (wx) {
    if (wx.wetRace) parts.push(`🌧 비 온 레이스 (${wx.wetStart ? '젖은 출발, ' : ''}비 ${wx.rainLaps}랩)`);
    else {
      const sky = wx.sky === 'sunny' ? SKY.sunny : SKY.cloudy;
      parts.push(`${sky.icon} ${sky.label}, 비 없음`);
    }
  }
  if (result.safetyCars !== undefined) parts.push(result.safetyCars ? `세이프티카 ${result.safetyCars}번` : '세이프티카 없음');
  const out = result.rows.filter((r) => r.status === 'dnf').length;
  parts.push(out ? `리타이어 ${out}대` : '리타이어 없음');
  return el('p', 'result-facts', parts.join(' · '));
}

function driverTeam(result, driverId) {
  const row = result.rows.find((r) => r.driverId === driverId);
  return row ? row.teamId : null;
}
