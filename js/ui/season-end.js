// 시즌 종료 화면: 드라이버 챔피언, 컨스트럭터 챔피언, 내 팀 최종 순위, 이사회 목표.
import { el, box, button, confirmDialog } from './dom.js';
import { teamById, driverById } from './format.js';
import { teamTag } from './widgets.js';
import { seasonStandings, boardGoalStatus, isSeasonOver } from '../sim/season.js';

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

  root.appendChild(el('p', 'hint', '다음 시즌으로 이어가기는 나중 단계에서 만들어요. 지금은 새 게임으로 다시 시작할 수 있어요.'));
  const actions = box('row');
  actions.appendChild(button('순위표 보기', () => ctx.go('standings'), 'ghost'));
  const again = button('새 게임', async () => {
    const ok = await confirmDialog({
      title: '새 게임을 시작할까요?',
      message: '지금 시즌 기록은 지워지고 팀 선택 화면으로 가요. 남겨 두려면 먼저 설정에서 세이브 코드를 복사해 두세요.',
      confirmLabel: '새 게임',
    });
    if (ok) ctx.go('teamSelect');
  }, 'primary');
  actions.appendChild(again);
  root.appendChild(actions);
  return root;
}
