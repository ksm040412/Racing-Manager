// 레이스 결과: 최종 순위, 획득 포인트, 최고 랩, 완주·리타이어·실격, 날씨·세이프티카, 내 팀 요약.
// "계속"을 누르면 결과를 시즌에 반영하고 자동 저장한 뒤 홈(마지막 라운드면 시즌 종료)으로.
import { el, box, button } from './dom.js';
import { teamById, driverById, formatTime, formatMoney, missionText, MISSION_TIER_NAME, BONUS_NAME, RETIRE_REASON, SKY } from './format.js';
import { teamTag, podiumStrip, resultRows } from './widgets.js';
import { raceSummary } from '../sim/season.js';
import { sponsorPayout } from '../sim/economy.js';

const retireText = (r) => `${r.retiredLap}랩 ${RETIRE_REASON[r.retireReason] || '리타이어'}`;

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

  const nameOf = (id) => driverById(world, id).name;
  const teamOf = (id) => teamById(world, id);

  // 시상대 (1~3위)와 최고 랩
  root.appendChild(podiumStrip(summary.rows, nameOf, teamOf, formatTime));
  if (fl) {
    root.appendChild(box('res-fastest', el('span', 'fastest', '🟣 최고 랩'),
      teamTag(teamById(world, driverTeam(result, fl.driverId)), nameOf(fl.driverId)),
      el('span', 'dim', `${formatTime(fl.time)} · ${fl.lap}랩`)));
  }

  // 내 팀: 큰 점수 + 드라이버마다 한 줄
  const mine = box('panel result-mine');
  mine.appendChild(box('res-mine-head', el('h2', 'panel-title', `내 팀 · ${myTeam.name}`), el('span', 'result-points', `+${summary.teamPoints}점`)));
  mine.appendChild(resultRows(summary.mine, { world, nameOf, teamOf, timeText: formatTime, mine: () => 'me', fastestId: fl && fl.driverId, retireText }));
  root.appendChild(mine);
  root.appendChild(moneyCard(world, save, result, mission));

  // 전체 결과: 한 줄 카드 목록 (좁은 화면에서도 옆으로 밀리지 않게)
  const all = box('panel');
  all.appendChild(el('h2', 'panel-title', '전체 결과'));
  all.appendChild(resultRows(summary.rows, { world, nameOf, teamOf, timeText: formatTime, mine: (r) => (r.teamId === save.playerTeamId ? 'me' : null), fastestId: fl && fl.driverId, retireText }));
  root.appendChild(all);
  root.appendChild(el('p', 'hint', '보라색 기록이 이번 레이스 최고 랩이에요. ▲▼는 출발보다 오른·내려간 순위예요. 리타이어(DNF)는 차 신뢰성이나 드라이버 실수·비·공격 페이스 때문에 생기고, 리타이어·실격은 0점이에요.'));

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
