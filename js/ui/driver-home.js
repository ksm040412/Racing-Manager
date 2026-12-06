// 드라이버 모드 홈 탭: 다음 레이스와 "레이스 주말 시작", 시즌 목표 막대, 내 드라이버(능력치·경험치·훈련 포인트·신뢰도), 순위, 최근 결과
import { el, box, button } from './dom.js';
import { starText } from './format.js';
import { playerDriverView, driverSeasonView, goalProgress } from '../sim/career.js';
import { statBars, growthSummary, goalPanel } from './driver-parts.js';

export function renderDriverHome(ctx) {
  const { driver, team, stars, rating } = playerDriverView(ctx.baseWorld, ctx.save);
  const root = el('div', 'screen driver-home');
  root.style.setProperty('--team', team.color);

  // 다음 레이스
  const sv = driverSeasonView(ctx.world, ctx.save);
  const season = box('panel drv-season');
  if (sv.next) {
    const going = ctx.weekend && ctx.weekend.driverMode && ctx.weekend.round === sv.round;
    const start = button(going ? '레이스 주말 이어하기 →' : '레이스 주말 시작 →', () => ctx.openDriverWeekend(), 'primary');
    start.classList.add('drv-next');
    season.append(
      el('h2', 'panel-title', `다음 레이스 · ${sv.round} / ${sv.totalRounds} 라운드`),
      el('div', 'drv-hero-name', sv.next.name),
      el('p', 'drv-hero-sub', `${sv.next.laps}랩`),
      start,
    );
  } else {
    const end = button('시즌 마무리 보기 →', () => ctx.go('driverSeasonEnd'), 'primary');
    end.classList.add('drv-next');
    season.append(el('h2', 'panel-title', '시즌 끝'), el('p', null, `${ctx.save.seasonYear} 시즌 레이스를 모두 마쳤어요. 최종 성적과 다음 시즌 계약을 확인하세요.`), end);
  }
  // 테스트 모드: 다음 레이스 자동 진행
  if (sv.next && ctx.settings && ctx.settings.testMode) {
    const auto = button('다음 레이스 자동 진행', () => ctx.autoDriverRace(), 'ghost');
    auto.classList.add('drv-next');
    season.appendChild(auto);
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

  // 순위
  const raced = ctx.save.results.length > 0;
  const standings = box('panel', el('h2', 'panel-title', `${ctx.save.seasonYear} 시즌 순위`), box('team-card-meta',
    box('meta-item', el('span', 'meta-label', '드라이버 순위'), el('span', 'meta-value drv-rank', raced ? `${sv.driver.position}위 / ${sv.driver.of}명` : '-')),
    box('meta-item', el('span', 'meta-label', '내 포인트'), el('span', 'meta-value', `${sv.driver.points}점`)),
    box('meta-item', el('span', 'meta-label', `${team.name} 컨스트럭터`), el('span', 'meta-value drv-rank', raced ? `${sv.constructor.position}위 / ${sv.constructor.of}팀` : '-')),
    box('meta-item', el('span', 'meta-label', '팀 포인트'), el('span', 'meta-value', `${sv.constructor.points}점`)),
  ));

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

  root.append(season, goalPanel(goalProgress(ctx.world, ctx.save)), me, standings, recent);
  return root;
}
