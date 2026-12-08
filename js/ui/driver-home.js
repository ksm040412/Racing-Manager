// 드라이버 모드 홈 탭: 다음 레이스와 "레이스 주말 시작", 시즌 목표 막대, 내 드라이버(능력치·경험치·훈련 포인트·신뢰도), 순위, 최근 결과
import { el, box, button, confirmDialog } from './dom.js';
import { starText } from './format.js';
import { playerDriverView, driverSeasonView, goalProgress, rivalView } from '../sim/career.js';
import { statBars, growthSummary, goalPanel, rivalPanel, effectText } from './driver-parts.js';
import { pendingEvent } from '../sim/story.js';
import { teamById } from './format.js';
import { keyRaceButtons } from './widgets.js';

export function renderDriverHome(ctx) {
  const { driver, team, stars, rating } = playerDriverView(ctx.baseWorld, ctx.save);
  const root = el('div', 'screen driver-home');
  root.style.setProperty('--team', team.color);

  // 다음 레이스
  const sv = driverSeasonView(ctx.world, ctx.save);
  const season = box('panel drv-season');
  const ev = pendingEvent(ctx.world, ctx.save);
  if (sv.next) {
    const going = ctx.weekend && ctx.weekend.driverMode && ctx.weekend.round === sv.round;
    season.append(
      el('h2', 'panel-title', `다음 레이스 · ${sv.round} / ${sv.totalRounds} 라운드`),
      el('div', 'drv-hero-name', sv.next.name),
      el('p', 'drv-hero-sub', `${sv.next.laps}랩`),
      // 답하지 않은 소식이 있으면 먼저 고른다 (5단계-30)
      ...(ev ? [el('p', 'warning-text', '먼저 위의 소식에 답해 주세요.')] : keyRaceButtons(ctx, going, going ? '레이스 주말 이어하기 →' : '레이스 주말 시작 →', () => ctx.openDriverWeekend(), 'drv-next')),
    );
  } else {
    const end = button('시즌 마무리 보기 →', () => ctx.go('driverSeasonEnd'), 'primary');
    end.classList.add('drv-next');
    season.append(el('h2', 'panel-title', '시즌 끝'), el('p', null, `${ctx.save.seasonYear} 시즌 레이스를 모두 마쳤어요. 최종 성적과 다음 시즌 계약을 확인하세요.`), end);
  }
  // 테스트 모드: 다음 레이스 자동 진행
  if (sv.next && !ev && ctx.settings && ctx.settings.testMode) {
    const auto = button('다음 레이스 자동 진행', () => ctx.autoDriverRace(), 'ghost');
    auto.classList.add('drv-next');
    season.appendChild(auto);
  }

  // 랜덤 이벤트 (5단계-30): 답하지 않은 소식, 방금 고른 결과
  const news = [];
  if (ev) {
    const panel = box('panel drv-event', el('h2', 'panel-title', `📰 ${ev.title}`), el('p', 'drv-question', ev.text));
    const list = box('drv-answers');
    ev.choices.forEach((c, i) => {
      const b = el('button', 'btn btn-ghost drv-answer');
      b.type = 'button';
      b.append(el('span', 'drv-answer-text', c.text), el('span', 'drv-answer-hint', c.hint));
      b.addEventListener('click', () => ctx.driverEvent(i));
      list.appendChild(b);
    });
    panel.append(list, el('p', 'hint', '고르면 바로 반영되고 저장돼요.'));
    news.push(panel);
  }
  if (ctx.eventResult) {
    const r = ctx.eventResult;
    ctx.eventResult = null;
    const panel = box(`panel drv-event-result ${r.ok ? 'se-goal-ok' : 'se-goal-miss'}`, el('h2', 'panel-title', r.ok ? '📰 결과' : '📰 결과 (일이 꼬였어요)'), el('p', null, r.text), el('p', 'hint', effectText(r.effect)));
    panel.setAttribute('role', 'status');
    news.push(panel);
  }

  // 내 드라이버
  const me = box('panel drv-hero');
  const trainBtn = button(driver.trainingPoints > 0 ? `훈련하기 (포인트 ${driver.trainingPoints}점) →` : '훈련 화면 보기 →', () => ctx.go('driverTraining'), driver.trainingPoints > 0 ? 'primary' : 'ghost');
  trainBtn.classList.add('drv-next');
  me.append(
    el('div', 'drv-hero-name', driver.name),
    el('div', 'drv-hero-sub', `${driver.nationality} · ${driver.age}세 · ${team.name} · 종합 ${rating} · 잠재력 ${starText(stars)}`),
    statBars(driver, team.color),
    growthSummary(ctx.baseWorld, driver),
    trainBtn,
  );

  if (driver.injury) me.insertBefore(el('p', 'warning-text drv-injury', `🤕 부상: 앞으로 ${driver.injury.left}레이스 동안 레이스에서 속도·일관성 −${driver.injury.pen}`), me.children[2]);

  // 순위
  const raced = ctx.save.results.length > 0;
  const standings = box('panel', el('h2', 'panel-title', `${ctx.save.seasonYear} 시즌 순위`), box('team-card-meta',
    box('meta-item', el('span', 'meta-label', '드라이버 순위'), el('span', 'meta-value drv-rank', raced ? `${sv.driver.position}위 / ${sv.driver.of}명` : '-')),
    box('meta-item', el('span', 'meta-label', '내 포인트'), el('span', 'meta-value', `${sv.driver.points}점`)),
    box('meta-item', el('span', 'meta-label', `${team.name} 컨스트럭터`), el('span', 'meta-value drv-rank', raced ? `${sv.constructor.position}위 / ${sv.constructor.of}팀` : '-')),
    box('meta-item', el('span', 'meta-label', '팀 포인트'), el('span', 'meta-value', `${sv.constructor.points}점`)),
  ));
  const table = button('전체 순위표 보기 →', () => ctx.go('driverStandings'), 'ghost');
  table.classList.add('drv-next');
  standings.appendChild(table);

  // 최근 결과
  const recent = box('panel', el('h2', 'panel-title', '최근 결과'));
  if (!sv.recent.length) recent.appendChild(el('p', 'hint', '아직 달린 레이스가 없어요.'));
  else {
    const list = el('ol', 'drv-recent');
    const place = (r) => (!r ? '-' : r.status === 'finished' ? `${r.position}위` : r.status === 'dsq' ? '실격' : '리타이어');
    for (const r of sv.recent) {
      const c = ctx.world.circuits.find((x) => x.id === r.circuitId);
      const li = el('li');
      li.append(el('span', null, `R${r.round} ${c.name}`), el('span', 'meta-value', `${place(r.me)}${r.me && r.me.points ? ` · ${r.me.points}점` : ''} · 팀메이트 ${place(r.mate)}`));
      list.appendChild(li);
    }
    recent.appendChild(list);
  }

  // 시즌 중 은퇴 (원할 때 언제든). 시즌이 끝났으면 시즌 마무리 화면에서 은퇴할 수 있다
  const parts = [...news, season, goalPanel(goalProgress(ctx.world, ctx.save))];
  const rv = rivalView(ctx.world, ctx.save);
  if (rv) parts.push(rivalPanel(rv, rv.teamId ? teamById(ctx.world, rv.teamId) : null, ctx.world.driverMode.rival));
  parts.push(me, standings, recent);
  if (sv.next) {
    const careerRaces = driver.history.length > 0 || ctx.save.results.length > 0;
    const quit = button('지금 은퇴하기', async () => {
      const ok = await confirmDialog({
        title: '시즌 중에 은퇴할까요?',
        message: `${ctx.save.results.length ? `${ctx.save.seasonYear} 시즌은 지금까지 달린 ${ctx.save.results.length}레이스만 기록해요 (시즌 중이라 챔피언·시즌 목표는 없어요).` : `${ctx.save.seasonYear} 시즌은 아직 달린 레이스가 없어서 기록하지 않아요.`}\n은퇴하면 이 드라이버로는 더 달릴 수 없어요. 커리어 점수와 코인을 받고 커리어 요약을 보여줄게요.`,
        confirmLabel: '은퇴하기',
        danger: true,
      });
      if (ok) ctx.retireDriver({ now: true });
    }, 'ghost');
    quit.disabled = !careerRaces;
    parts.push(box('panel drv-retire-now',
      el('h2', 'panel-title', '은퇴'),
      el('p', 'hint', careerRaces
        ? '원할 때 언제든 은퇴할 수 있어요. 시즌이 끝날 때까지 기다리면 이번 시즌 성적(챔피언·목표)도 기록돼요.'
        : '첫 레이스를 달린 뒤에 은퇴할 수 있어요.'),
      quit));
  }
  root.append(...parts);
  return root;
}
