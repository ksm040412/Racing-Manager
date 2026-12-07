// 시즌 종료 화면: 드라이버 챔피언, 컨스트럭터 챔피언, 내 팀 최종 순위, 이사회 목표, 다음 시즌 시작.
import { el, box, button, confirmDialog } from './dom.js';
import { teamById, driverById } from './format.js';
import { teamTag } from './widgets.js';
import { seasonStandings, isSeasonOver } from '../sim/season.js';
import { missingSeats, marketView } from '../sim/career.js';
import { boardVerdict, fireOffers } from '../sim/board.js';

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
  const verdict = boardVerdict(world, save, standings);
  const champ = standings.drivers[0];
  const champTeam = standings.constructors[0];

  const root = box('screen season-end');
  root.style.setProperty('--team', myTeam.color);
  root.appendChild(el('p', 'header-sub', `${save.seasonYear} 시즌 · ${world.circuits.length}라운드 완주`));
  root.appendChild(el('h1', 'screen-title', '시즌 종료'));

  // 내 팀 (5단계-25): 큰 순위 + 칩, 드라이버 두 명 줄
  const my = box('panel se-hero');
  if (mine.position === 1) my.appendChild(el('p', 'se-champ', '🏆 컨스트럭터 월드 챔피언!'));
  my.append(
    el('p', 'next-race-label', `내 팀 · ${myTeam.name}`),
    box('se-hero-main',
      box('se-big', el('span', 'se-big-num', `${mine.position}`), el('span', 'se-big-unit', `위 / ${standings.constructors.length}팀`)),
      box('se-hero-text', el('span', 'se-hero-title', '컨스트럭터 순위'), el('span', 'se-hero-pts', `${mine.points}점`))),
    box('se-chips',
      el('span', `res-chip${mine.wins ? ' good' : ''}`, `우승 ${mine.wins}`),
      el('span', `res-chip${mine.podiums ? ' good' : ''}`, `포디움 ${mine.podiums}`)),
  );
  for (const id of save.teams[save.playerTeamId].driverIds) {
    const d = standings.drivers.find((x) => x.driverId === id);
    my.appendChild(box('mini-row', teamTag(myTeam, driverById(world, id).name), el('span', 'mini-value', `${d.position}위 · ${d.points}점`)));
  }
  root.appendChild(my);

  // 이사회 목표: 배지로 결과
  const valueText = verdict.goal.type === 'constructorPosition' ? `결과: 컨스트럭터 ${verdict.value}위` : `결과: 포인트 ${verdict.value}회`;
  const badge = { ok: ['se-badge-ok', '✓ 달성'], miss: ['se-badge-miss', '✗ 조금 못 채움'], bad: ['se-badge-bad', '✗ 크게 못 채움'] }[verdict.status];
  const goalCard = box(`panel goal-card ${verdict.status === 'ok' ? 'goal-ok' : 'goal-fail'}`,
    box('se-goal-head', el('span', 'next-race-label', '이사회 목표'), el('span', `se-badge ${badge[0]}`, badge[1])),
    el('p', 'goal-text', verdict.goal.text),
    el('p', 'goal-result', valueText));
  if (verdict.fired) {
    goalCard.appendChild(el('p', 'warning-text board-fired', `🚫 경질: 2시즌 연속으로 목표를 크게 못 채워서 ${myTeam.name} 단장에서 물러나요.`));
  } else if (verdict.status === 'bad') {
    goalCard.appendChild(el('p', 'warning-text', `⚠ 이사회 경고 (${verdict.warnings}/${world.board.fireAfter}): 다음 시즌도 목표를 크게 못 채우면 경질돼요.`));
  } else if (verdict.status === 'miss') {
    goalCard.appendChild(el('p', 'hint', '조금 모자랐지만 이사회는 한 번 더 기회를 줘요. (경고 없음)'));
  }
  root.appendChild(goalCard);

  // 챔피언 두 칸
  const champs = box('champ-grid');
  champs.appendChild(box('panel champ-card',
    el('p', 'next-race-label', '👑 드라이버 챔피언'),
    box('champ-name', teamTag(teamById(world, champ.teamId), driverById(world, champ.driverId).name)),
    box('se-chips', el('span', 'res-chip', `${champ.points}점`), el('span', 'res-chip', `우승 ${champ.wins}`), el('span', 'res-chip', `포디움 ${champ.podiums}`))));
  champs.appendChild(box('panel champ-card',
    el('p', 'next-race-label', '👑 컨스트럭터 챔피언'),
    box('champ-name', teamTag(teamById(world, champTeam.teamId))),
    box('se-chips', el('span', 'res-chip', `${champTeam.points}점`), el('span', 'res-chip', `우승 ${champTeam.wins}`))));
  root.appendChild(champs);

  if (verdict.fired) {
    root.appendChild(firedPanel(ctx, standings));
    root.appendChild(box('row',
      button('순위표 보기', () => ctx.go('standings'), 'ghost'),
      button('새 게임', () => ctx.go('teamSelect'), 'ghost')));
    return root;
  }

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

/** 경질: 다른 팀 제안 (게임 오버 뒤 새 팀으로 다음 시즌) */
function firedPanel(ctx, standings) {
  const { world, save } = ctx;
  const panel = box('panel fired-panel', el('h2', 'panel-title', '게임 오버 · 다른 팀의 제안'));
  panel.appendChild(el('p', 'hint', `${save.seasonYear + 1} 시즌부터 맡을 팀을 고르세요. 지금 팀에서 맺은 다음 시즌 계약은 없어지고, 새 팀의 드라이버·예산·차량으로 시작해요. 이사회 경고는 0으로 돌아가요.`));
  for (const id of fireOffers(world, save, standings)) {
    const t = world.teams.find((x) => x.id === id);
    const pos = standings.constructors.find((c) => c.teamId === id).position;
    const drivers = t.driverIds.map((d) => world.drivers.find((x) => x.id === d).name).join(', ');
    const pick = button(`${t.name} 맡기`, async () => {
      const ok = await confirmDialog({
        title: `${t.name} 단장이 될까요?`,
        message: `${save.seasonYear} 시즌 ${pos}위 팀이에요. 지금 드라이버: ${drivers}\n(계약이 끝나는 드라이버는 시즌이 바뀔 때 떠날 수 있어요)`,
        confirmLabel: '이 팀으로',
      });
      if (ok) ctx.nextSeason(id);
    }, 'primary');
    panel.appendChild(box('market-row',
      box('market-info', teamTag(t), el('span', 'market-meta', `${save.seasonYear} 시즌 ${pos}위 · ${drivers}`)),
      box('market-actions', pick)));
  }
  return panel;
}
