// 홈(대시보드): 다음 레이스, 내 팀 순위, 내 드라이버 순위, 최근 레이스 결과
import { el, box, button } from './dom.js';
import { teamView, teamById, driverById, placeLabel, forecastText, formatMoney } from './format.js';
import { activeProjects } from '../sim/economy.js';
import { teamTag, keyRaceButtons } from './widgets.js';
import { seasonStandings, expandResult, raceSummary, weekendSeed, seasonSeed } from '../sim/season.js';
import { weatherForecast } from '../sim/weather.js';
import { marketView } from '../sim/career.js';
import { boardSatisfaction } from '../sim/board.js';
import { headlines } from '../sim/news.js';

export function renderHome(ctx) {
  const { world, save } = ctx;
  const team = teamView(world, save, save.playerTeamId);
  const total = world.circuits.length;
  const standings = seasonStandings(world, save);

  const hero = box(
    'hero',
    el('p', 'hero-label', '내 팀'),
    el('h1', 'hero-title', team.name),
    el('p', 'hero-sub', team.drivers.map((d) => d.name).join(' · ')),
  );
  const devs = activeProjects(save, save.playerTeamId);
  const money = box('hero-money',
    el('span', 'hero-money-value', formatMoney(team.budget)),
    el('span', 'hero-money-label', devs.length ? `예산 · 개발 중 ${devs.length}개` : '예산'));
  const toTeam = button('팀·개발 →', () => ctx.go('team'), 'ghost');
  hero.appendChild(box('hero-row', money, toTeam));
  hero.style.setProperty('--team', team.color);

  const root = box('screen', hero);
  const contract = contractNote(ctx, team);
  if (contract) root.appendChild(contract);
  root.appendChild(nextRacePanel(ctx, total));
  if (save.round === 0 && save.news && save.news.length) root.appendChild(newsPanel(ctx));

  root.appendChild(box('home-grid', boardPanel(ctx, team, standings), newsFeed(ctx)));
  const grid = box('home-grid', standingsPanel(ctx, team, standings), lastRacePanel(ctx));
  root.appendChild(grid);
  return root;
}

/** 이사회 만족도: 목표, 지금 상황, 막대 */
function boardPanel(ctx, team, standings) {
  const { world, save } = ctx;
  const sat = boardSatisfaction(world, save, standings);
  const panel = box('panel board-panel', el('h2', 'panel-title', '이사회'));
  const tone = sat.value >= 60 ? 'good' : sat.value >= 40 ? 'mid' : 'bad';
  panel.appendChild(box('big-stat', el('span', `big-stat-value board-${tone}`, `${sat.value}`), el('span', 'big-stat-label', `만족도 · ${sat.label}`)));
  const bar = el('span', 'bar board-bar');
  const fill = el('span', `bar-fill board-fill-${tone}`);
  fill.style.width = `${sat.value}%`;
  bar.appendChild(fill);
  panel.appendChild(bar);
  const list = el('div', 'mini-list');
  list.appendChild(box('mini-row', el('span', 'mini-label', '시즌 목표'), el('span', 'mini-value', sat.goal.text)));
  const nowText = sat.now === null ? '시즌 전'
    : sat.goal.type === 'constructorPosition' ? `컨스트럭터 ${sat.now}위` : `포인트 ${sat.now}회`;
  list.appendChild(box('mini-row', el('span', 'mini-label', '지금'), el('span', 'mini-value', nowText)));
  panel.appendChild(list);
  if (sat.warnings > 0) {
    panel.appendChild(el('p', 'warning-text', `⚠ 이사회 경고 ${sat.warnings}번. 이번 시즌도 목표를 크게 못 채우면 경질돼요.`));
  } else {
    panel.appendChild(el('p', 'hint', '목표를 크게 못 채운 시즌이 2번 이어지면 경질돼요.'));
  }
  return panel;
}

/** 뉴스 몇 줄 (결과·계약으로 자동으로 만듦) */
function newsFeed(ctx) {
  const { world, save } = ctx;
  const panel = box('panel', el('h2', 'panel-title', '뉴스'));
  const list = el('ul', 'news-feed');
  for (const n of headlines(world, save)) list.appendChild(el('li', n.mine ? 'news-mine' : null, n.text));
  panel.appendChild(list);
  return panel;
}

/** 이번 시즌으로 계약이 끝나는 내 드라이버가 있으면 알림 */
function contractNote(ctx, team) {
  const { world, save } = ctx;
  const view = marketView(world, save);
  const expiring = view.mine.filter((m) => m.expiring && !m.signing);
  if (!expiring.length && view.seatsFree <= 0) return null;
  const panel = box('panel contract-note');
  panel.style.setProperty('--team', team.color);
  panel.appendChild(el('p', 'next-race-label', '계약'));
  panel.appendChild(el('p', 'hint', expiring.length
    ? `${expiring.map((m) => m.driver.name).join(', ')}의 계약이 ${save.seasonYear} 시즌으로 끝나요. 다음 시즌 빈자리 ${view.seatsFree}석.`
    : `다음 시즌 빈자리가 ${view.seatsFree}석 있어요.`));
  panel.appendChild(button('드라이버 시장 →', () => ctx.go('market'), 'ghost'));
  return panel;
}

/** 시즌이 바뀔 때 생긴 소식 (새 시즌 첫 레이스 전까지) */
function newsPanel(ctx) {
  const { save } = ctx;
  const panel = box('panel', el('h2', 'panel-title', `오프시즌 소식 · ${save.seasonYear - 1} → ${save.seasonYear}`));
  const list = el('div', 'mini-list news-list');
  for (const line of save.news) list.appendChild(box('mini-row', el('span', null, line)));
  panel.appendChild(list);
  panel.appendChild(el('p', 'hint', `지난 시즌 기록은 순위 탭의 "기록"에서 볼 수 있어요. 이 소식은 첫 레이스가 끝나면 사라져요.`));
  return panel;
}

function nextRacePanel(ctx, total) {
  const { world, save } = ctx;
  const circuit = world.circuits[save.round];
  if (!circuit) {
    const end = button('시즌 결과 보기', () => ctx.go('seasonEnd'), 'primary');
    end.classList.add('btn-big');
    return box(
      'panel next-race',
      el('p', 'next-race-label', '시즌 종료'),
      el('h2', 'next-race-name', `${save.seasonYear} 시즌 ${total}라운드를 모두 마쳤어요`),
      end,
    );
  }
  const panel = box(
    'panel next-race',
    el('p', 'next-race-label', `다음 레이스 · 라운드 ${save.round + 1}/${total}`),
    el('h2', 'next-race-name', circuit.name),
    el('p', 'next-race-meta', `${circuit.type} 서킷 · ${circuit.laps}랩`),
    el('p', 'next-race-meta', `날씨 예보: ${forecastText(weatherForecast(world, circuit.id, weekendSeed(seasonSeed(save), save.round + 1)))}`),
  );
  const going = !!(ctx.weekend && !ctx.weekend.driverMode && ctx.weekend.round === save.round + 1);
  panel.append(...keyRaceButtons(ctx, going, going ? '레이스 주말 이어하기' : '레이스 주말 시작', () => ctx.openWeekend(), 'btn-big'));
  if (ctx.settings && ctx.settings.testMode) {
    const auto = button('다음 레이스 자동 진행', () => ctx.autoRace(), 'ghost');
    auto.classList.add('btn-big', 'btn-test');
    panel.appendChild(auto);
    panel.appendChild(el('p', 'hint', '테스트 모드: 추천 예선 지시와 추천 전략으로 레이스를 바로 끝내고 저장해요. (설정에서 끌 수 있어요)'));
  }
  return panel;
}

function standingsPanel(ctx, team, standings) {
  const { world, save } = ctx;
  const mine = standings.constructors.find((c) => c.teamId === save.playerTeamId);
  const panel = box('panel', el('h2', 'panel-title', '내 팀 순위'));
  const raced = save.results.length > 0;

  panel.appendChild(box(
    'big-stat',
    el('span', 'big-stat-value', raced ? `${mine.position}위` : '시즌 전'),
    el('span', 'big-stat-label', `컨스트럭터 · ${mine.points}점`),
  ));

  const list = el('div', 'mini-list');
  for (const driver of team.drivers) {
    const d = standings.drivers.find((x) => x.driverId === driver.id);
    list.appendChild(box(
      'mini-row',
      teamTag(teamById(world, team.id), driver.name),
      el('span', 'mini-value', raced && d ? `${d.position}위 · ${d.points}점` : '0점'),
    ));
  }
  panel.appendChild(el('p', 'mini-title', '드라이버 순위'));
  panel.appendChild(list);
  if (!raced) panel.appendChild(el('p', 'hint', '첫 레이스가 끝나면 순위가 나와요.'));
  return panel;
}

function lastRacePanel(ctx) {
  const { world, save } = ctx;
  const panel = box('panel', el('h2', 'panel-title', '최근 레이스'));
  const last = save.results[save.results.length - 1];
  if (!last) {
    panel.appendChild(el('p', 'hint', '아직 끝난 레이스가 없어요.'));
    return panel;
  }
  const result = expandResult(world, last);
  const circuit = world.circuits.find((c) => c.id === result.circuitId);
  const summary = raceSummary(world, result, save.playerTeamId);
  panel.appendChild(el('p', 'next-race-meta', `라운드 ${result.round} · ${circuit ? circuit.name : result.circuitId}`));

  const list = el('div', 'mini-list');
  if (summary.winner) {
    const w = driverById(world, summary.winner.driverId);
    list.appendChild(box('mini-row', el('span', 'mini-label', '우승'), teamTag(teamById(world, summary.winner.teamId), w.name)));
  }
  for (const row of summary.mine) {
    const d = driverById(world, row.driverId);
    const place = placeLabel(row);
    list.appendChild(box(
      'mini-row mine',
      teamTag(teamById(world, row.teamId), d.name),
      el('span', 'mini-value', `${place} · +${row.points}점`),
    ));
  }
  panel.appendChild(list);
  panel.appendChild(el('p', 'hint', `이번 레이스로 팀이 ${summary.teamPoints}점을 얻었어요.`));
  return panel;
}
