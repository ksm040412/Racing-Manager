// 시즌 종료 화면: 드라이버 챔피언, 컨스트럭터 챔피언, 내 팀 최종 순위, 이사회 목표, 다음 시즌 시작.
import { el, box, button, confirmDialog } from './dom.js';
import { teamById, driverById } from './format.js';
import { teamTag } from './widgets.js';
import { seasonStandings, boardGoalStatus, isSeasonOver } from '../sim/season.js';
import { missingSeats, marketView } from '../sim/career.js';

export function renderSeasonEnd(ctx) {
  const { world, save } = ctx;
  if (!isSeasonOver(world, save)) {
    return box('screen', el('h1', 'screen-title', '시즌 진행 중'),
      el('p', 'hint', `아직 ${world.circuits.length - save.round}라운드가 남았어요.`),
      box('row', button('홈으로', () => ctx.go('home'), 'primary')));
  }
  const standings = seasonStandings(world, save);
  const myTeam = teamById(world, save.playerTeamId);
  const mine = standings.constructors.find((c) => c.teamId === save.playerTeamId);
  const goal = boardGoalStatus(world, save, standings);
  const champ = standings.drivers[0];
  const champTeam = standings.constructors[0];

  const root = box('screen season-end');
  root.style.setProperty('--team', myTeam.color);
  root.appendChild(el('p', 'header-sub', `${save.seasonYear} 시즌 · ${world.circuits.length}라운드 완주`));
  root.appendChild(el('h1', 'screen-title', '시즌 종료'));

  const champs = box('champ-grid');
  champs.appendChild(box('panel champ-card',
    el('p', 'next-race-label', '드라이버 챔피언'),
    box('champ-name', teamTag(teamById(world, champ.teamId), driverById(world, champ.driverId).name)),
    el('p', 'hint', `${champ.points}점 · 우승 ${champ.wins}번 · 포디움 ${champ.podiums}번`)));
  champs.appendChild(box('panel champ-card',
    el('p', 'next-race-label', '컨스트럭터 챔피언'),
    box('champ-name', teamTag(teamById(world, champTeam.teamId))),
    el('p', 'hint', `${champTeam.points}점 · 우승 ${champTeam.wins}번`)));
  root.appendChild(champs);

  const my = box('panel season-mine');
  my.appendChild(el('p', 'next-race-label', `내 팀 · ${myTeam.name}`));
  my.appendChild(box('big-stat', el('span', 'big-stat-value', `${mine.position}위`),
    el('span', 'big-stat-label', `컨스트럭터 · ${mine.points}점 · 우승 ${mine.wins}번 · 포디움 ${mine.podiums}번`)));
  for (const id of save.teams[save.playerTeamId].driverIds) {
    const d = standings.drivers.find((x) => x.driverId === id);
    my.appendChild(box('mini-row', teamTag(myTeam, driverById(world, id).name), el('span', 'mini-value', `드라이버 ${d.position}위 · ${d.points}점`)));
  }
  root.appendChild(my);

  const valueText = goal.type === 'constructorPosition' ? `결과: 컨스트럭터 ${goal.value}위` : `결과: 포인트 ${goal.value}회`;
  root.appendChild(box(`panel goal-card ${goal.achieved ? 'goal-ok' : 'goal-fail'}`,
    el('p', 'next-race-label', '이사회 목표'),
    el('p', 'goal-text', goal.text),
    el('p', 'goal-result', `${goal.achieved ? '✓ 달성' : '✗ 실패'} · ${valueText}`)));

  // 다음 시즌 준비: 계약 상황
  const next = save.seasonYear + 1;
  const view = marketView(world, save);
  const missing = missingSeats(world, save);
  const prep = box('panel next-season', el('h2', 'panel-title', `${next} 시즌 준비`));
  const expiring = view.mine.filter((m) => m.expiring && !m.signing);
  if (expiring.length) {
    prep.appendChild(el('p', 'warning-text', `계약이 끝나 떠나는 드라이버: ${expiring.map((m) => m.driver.name).join(', ')}`));
  }
  if (missing > 0) {
    prep.appendChild(el('p', 'warning-text', `다음 시즌 드라이버가 ${missing}명 모자라요. 드라이버 시장에서 계약하지 않으면 남은 드라이버 중에서 자동으로 채워요.`));
  } else {
    prep.appendChild(el('p', 'hint', '다음 시즌 드라이버 2명이 모두 정해졌어요.'));
  }
  prep.appendChild(el('p', 'hint', '다음 시즌을 시작하면: 포인트와 결과는 0으로, 차량 개발은 절반만 남아요. 드라이버는 나이가 1살 늘고 능력치가 바뀌며, 은퇴·신인·이적이 생겨요. 이번 시즌 기록은 순위 탭의 "기록"에 남아요.'));
  const marketBtn = button('드라이버 시장', () => ctx.go('market'), 'ghost');
  const nextBtn = button('다음 시즌 시작', async () => {
    const ok = await confirmDialog({
      title: `${next} 시즌을 시작할까요?`,
      message: `${save.seasonYear} 시즌 기록을 남기고 새 시즌으로 넘어가요.\n포인트·결과는 0으로, 차량 개발 수치는 절반만 남아요.` +
        (missing > 0 ? `\n\n드라이버 ${missing}명은 자동으로 채워요.` : ''),
      confirmLabel: '다음 시즌 시작',
    });
    if (ok) ctx.nextSeason();
  }, 'primary');
  nextBtn.classList.add('btn-big');
  prep.appendChild(box('row', marketBtn));
  prep.appendChild(nextBtn);
  root.appendChild(prep);

  const actions = box('row');
  actions.appendChild(button('순위표 보기', () => ctx.go('standings'), 'ghost'));
  const again = button('새 게임', async () => {
    const ok = await confirmDialog({
      title: '새 게임을 시작할까요?',
      message: '지금 시즌 기록은 지워지고 팀 선택 화면으로 가요. 남겨 두려면 먼저 설정에서 세이브 코드를 복사해 두세요.',
      confirmLabel: '새 게임',
    });
    if (ok) ctx.go('teamSelect');
  }, 'ghost');
  actions.appendChild(again);
  root.appendChild(actions);
  return root;
}
