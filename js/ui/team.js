// 팀 탭: 예산(돈 흐름), 차량 4개 부문 수치와 리그 순위, 개발 투자, 스태프와 시설, 드라이버 연봉.
// 계산은 js/sim/economy.js 함수를 불러서 한다.
import { el, box, button, confirmDialog, setChildren } from './dom.js';
import { teamView, teamById, formatMoney } from './format.js';
import { teamTag, teamCarImage } from './widgets.js';
import {
  DEV_AREAS,
  DEV_PACKAGES,
  devEstimate,
  activeProjects,
  areaRankings,
  spendable,
  remainingSalary,
  seasonSalary,
  STAFF_KINDS,
  staffOf,
  staffEstimate,
} from '../sim/economy.js';
import { driverRating } from '../sim/career.js';

const REASON = {
  busy: '이미 개발 중이에요',
  money: '돈이 모자라요',
  season: '시즌 안에 못 끝나요',
  max: '이미 최고 수치예요',
};

export function renderTeam(ctx) {
  const { world, save } = ctx;
  const team = teamView(world, save, save.playerTeamId);
  const root = box('screen team-screen');
  root.style.setProperty('--team', team.color);

  // 돈은 어느 탭에서나 보이게 위쪽에 (개발·스태프 모두 돈이 든다)
  const hero = box('hero',
    el('p', 'hero-label', '내 팀'),
    el('h1', 'hero-title', team.name),
    el('p', 'hero-sub', `${save.seasonYear} 시즌 · ${save.round}/${world.circuits.length}라운드 끝`),
    box('hero-money',
      el('span', 'hero-money-value', formatMoney(team.budget)),
      el('span', 'hero-money-label', `지금 가진 돈 · 개발·스태프에 쓸 수 있는 돈 ${formatMoney(spendable(world, save, team.id))}`)));
  root.appendChild(hero);

  // 작은 탭: 한 번에 한 가지만 (화면이 너무 길지 않게)
  const options = [
    ['car', '차량 개발', () => [carPanel(ctx, team), devSection(ctx, team)]],
    ['staff', '스태프·시설', () => [staffSection(ctx, team)]],
    ['drivers', '드라이버', () => [driversPanel(ctx, team)]],
    ['money', '예산', () => [moneyPanel(ctx, team)]],
  ];
  const tabs = box('seg sub-tabs team-tabs');
  tabs.setAttribute('role', 'tablist');
  const body = el('div');
  const btns = {};
  const show = (id) => {
    ctx.teamTab = id;
    for (const [key] of options) {
      btns[key].className = `seg-btn${key === id ? ' seg-on' : ''}`;
      btns[key].setAttribute('aria-selected', key === id ? 'true' : 'false');
    }
    setChildren(body, ...options.find(([key]) => key === id)[2]());
  };
  for (const [id, label] of options) {
    const b = el('button', 'seg-btn', label);
    b.type = 'button';
    b.setAttribute('role', 'tab');
    b.addEventListener('click', () => show(id));
    btns[id] = b;
    tabs.appendChild(b);
  }
  root.appendChild(tabs);
  root.appendChild(body);
  show(options.some(([id]) => id === ctx.teamTab) ? ctx.teamTab : 'car');
  return root;
}

/** 예산과 이번 시즌 돈 흐름 */
function moneyPanel(ctx, team) {
  const { world, save } = ctx;
  const f = save.finance;
  const panel = box('panel money-panel', el('h2', 'panel-title', '예산'));
  panel.appendChild(box('big-stat',
    el('span', 'big-stat-value', formatMoney(team.budget)),
    el('span', 'big-stat-label', '지금 가진 돈')));
  const free = spendable(world, save, team.id);
  const rows = [
    ['개발에 쓸 수 있는 돈', formatMoney(free), 'money-free'],
    ['남은 레이스 연봉 (따로 남겨 둠)', formatMoney(remainingSalary(world, save, team.id)), ''],
  ];
  const list = el('div', 'mini-list');
  rows.forEach(([label, value, cls]) => list.appendChild(box('mini-row', el('span', 'mini-label', label), el('span', `mini-value ${cls}`, value))));
  panel.appendChild(list);

  panel.appendChild(el('p', 'mini-title', '이번 시즌 돈 흐름'));
  const flow = el('div', 'mini-list');
  const line = (label, amount) => flow.appendChild(box('mini-row',
    el('span', 'mini-label', label),
    el('span', `mini-value ${amount > 0 ? 'money-in' : amount < 0 ? 'money-out' : ''}`, `${amount > 0 ? '+' : amount < 0 ? '−' : ''}${formatMoney(Math.abs(amount))}`)));
  if (typeof f.carry === 'number') {
    line('팀 기본 자금', f.base || 0);
    line('지난 시즌에서 넘어온 돈', f.carry);
  }
  line('시즌 시작 스폰서 수입', f.sponsor);
  line('레이스 상금', f.prize);
  line(`스폰서 미션 (성공 ${f.missionWins || 0}번)`, f.mission || 0);
  line('특별 보너스', f.bonus || 0);
  line('드라이버 연봉', -f.salary);
  line('차량 개발', -f.development);
  line('스태프·시설', -(f.staff || 0));
  panel.appendChild(flow);
  if (save.round > 0) {
    const extra = [];
    if (f.lastMission) extra.push(`스폰서 미션 +${formatMoney(f.lastMission)}`);
    if (f.lastBonus) extra.push(`특별 보너스 +${formatMoney(f.lastBonus)}`);
    panel.appendChild(el('p', 'hint', `지난 레이스: 상금 +${formatMoney(f.lastPrize)}${extra.map((x) => `, ${x}`).join('')}, 연봉 −${formatMoney(f.lastSalary)}`));
  }
  panel.appendChild(el('p', 'hint', '상금은 레이스마다 두 드라이버 순위에 따라 들어와요(실격은 0). 스폰서 미션은 레이스 주말 예선 전에 하나 골라 성공하면, 특별 보너스는 폴포지션·최고 랩·가장 많이 올라온 드라이버·오늘의 드라이버에게 들어와요. 연봉은 레이스마다 나가요.'));
  return panel;
}

/** 차량 4개 부문 수치와 리그(11팀) 순위 */
function carPanel(ctx, team) {
  const { world, save } = ctx;
  const ranks = areaRankings(world, save);
  const areas = world.economy.development.areas;
  const total = world.teams.length;
  const panel = box('panel', el('h2', 'panel-title', '차량'));
  panel.appendChild(teamCarImage(team));
  for (const area of DEV_AREAS) {
    const list = ranks[area];
    const mine = list.find((r) => r.teamId === team.id);
    const best = list[0];
    const row = box('car-row');
    row.appendChild(box('car-row-head',
      el('span', 'car-area', areas[area].name),
      el('span', 'car-value', mine.value.toFixed(1)),
      el('span', `car-rank${mine.rank <= 3 ? ' rank-top' : mine.rank > total - 3 ? ' rank-low' : ''}`, `${mine.rank}위 / ${total}`)));
    // 막대: 60~100을 0~100%로. 보라 선은 리그 1위 수치
    const bar = el('span', 'bar car-bar');
    const fill = el('span', 'bar-fill');
    fill.style.width = `${scale(mine.value)}%`;
    fill.style.background = 'var(--team)';
    bar.appendChild(fill);
    const mark = el('span', 'car-best');
    mark.style.left = `${scale(best.value)}%`;
    bar.appendChild(mark);
    row.appendChild(bar);
    if (best.teamId !== team.id) {
      row.appendChild(el('p', 'car-note', `1위 ${teamById(world, best.teamId).name} ${best.value.toFixed(1)} (차이 ${(best.value - mine.value).toFixed(1)})`));
    } else {
      row.appendChild(el('p', 'car-note', '리그 1위!'));
    }
    panel.appendChild(row);
  }
  panel.appendChild(el('p', 'hint', '파워유닛·공력·섀시는 속도, 신뢰성은 고장 확률에 영향을 줘요. 보라 선은 리그 1위 수치예요.'));
  return panel;
}

function scale(v) {
  return Math.max(0, Math.min(100, ((v - 60) / 40) * 100));
}

/** 개발 투자: 부문마다 진행 상황 또는 패키지 3개 */
function devSection(ctx, team) {
  const { world, save } = ctx;
  const dv = world.economy.development;
  const wrap = el('section');
  wrap.appendChild(el('h2', 'section-title', '차량 개발'));
  wrap.appendChild(el('p', 'hint',
    `부문을 골라 투자하면 몇 레이스 뒤 수치가 올라요. 같은 부문에 이번 시즌 여러 번 투자할수록 효과가 줄고(한 번마다 ×${dv.repeatFactor}), 수치가 높을수록 올리기 어려워요. 한 부문은 한 번에 하나씩만 개발할 수 있어요.`));
  const grid = box('dev-grid');
  const active = activeProjects(save, team.id);
  for (const area of DEV_AREAS) {
    const info = dv.areas[area];
    const card = box('panel dev-card');
    const count = save.teams[team.id].dev[DEV_AREAS.indexOf(area)];
    card.appendChild(box('card-head',
      el('span', 'dev-area', info.name),
      el('span', 'card-sub', `${info.delay}레이스 걸림 · 이번 시즌 ${count}번 투자`)));
    const now = active.find((p) => p.area === area);
    if (now) {
      const pkg = dv.packages[now.pkg];
      const prog = box('dev-progress');
      prog.appendChild(el('p', 'dev-status', `개발 중 · ${pkg.name} 패키지 · 예상 +${now.gain.toFixed(1)}`));
      prog.appendChild(el('p', 'dev-left', now.remaining > 0 ? `완료까지 ${now.remaining}레이스` : '다음 레이스 뒤 완료'));
      const bar = el('span', 'bar');
      const fill = el('span', 'bar-fill');
      const done = info.delay - now.remaining;
      fill.style.width = `${Math.round((done / info.delay) * 100)}%`;
      fill.style.background = 'var(--ok)';
      bar.appendChild(fill);
      prog.appendChild(bar);
      card.appendChild(prog);
    } else {
      for (const pkg of DEV_PACKAGES) {
        const est = devEstimate(world, save, team.id, area, pkg);
        const label = `${dv.packages[pkg].name} ${formatMoney(est.cost)} → +${est.gain.toFixed(1)}`;
        const b = button(label, () => invest(ctx, area, pkg), 'ghost');
        b.classList.add('dev-btn');
        b.disabled = !est.ok;
        card.appendChild(b);
        if (!est.ok && est.reason === 'season') {
          card.appendChild(el('p', 'hint', REASON.season));
          break;
        }
      }
      const any = devEstimate(world, save, team.id, area, 'small');
      if (!any.ok && any.reason === 'money') card.appendChild(el('p', 'hint', REASON.money));
    }
    grid.appendChild(card);
  }
  wrap.appendChild(grid);

  const log = save.devLog || [];
  if (log.length) {
    const panel = box('panel', el('h2', 'panel-title', '끝난 개발'));
    const list = el('div', 'mini-list');
    [...log].reverse().slice(0, 8).forEach((x) => list.appendChild(box('mini-row',
      el('span', 'mini-label', `라운드 ${x.r} 뒤`),
      el('span', 'mini-value money-in', `${dv.areas[x.a].name} +${x.g.toFixed(1)}`))));
    panel.appendChild(list);
    wrap.appendChild(panel);
  }
  return wrap;
}

async function invest(ctx, area, pkg) {
  const { world, save } = ctx;
  const est = devEstimate(world, save, save.playerTeamId, area, pkg);
  if (!est.ok) return;
  const dv = world.economy.development;
  const ok = await confirmDialog({
    title: `${dv.areas[area].name} 개발에 투자할까요?`,
    message: `${dv.packages[pkg].name} 패키지 · ${formatMoney(est.cost)}\n` +
      `${est.delay}레이스 뒤(라운드 ${est.doneRound} 끝난 뒤) 약 +${est.gain.toFixed(1)} 올라요. 실제로는 조금 더 많거나 적을 수 있어요.\n` +
      `남는 돈: ${formatMoney(spendable(world, save, save.playerTeamId) - est.cost)} (개발에 쓸 수 있는 돈)`,
    confirmLabel: '투자하기',
  });
  if (ok) ctx.invest(area, pkg);
}

/** 스태프와 시설: 기술감독, 레이스 엔지니어(연봉, 시즌마다), 개발 시설(한 번 지으면 계속) */
function staffSection(ctx, team) {
  const { world, save } = ctx;
  const wrap = el('section');
  wrap.appendChild(el('h2', 'section-title', '스태프와 시설'));
  wrap.appendChild(el('p', 'hint', '스태프 연봉은 고용할 때 이번 시즌 남은 레이스만큼 미리 내요(다음 시즌부터는 시즌 시작 때 한 시즌 몫). 낮은 단계로 바꿔도 낸 돈은 돌려받지 못해요. 시설은 한 번 지으면 계속 남아요.'));
  const grid = box('dev-grid staff-grid');
  const levels = staffOf(save, team.id);
  STAFF_KINDS.forEach((kind, idx) => {
    const info = world.staff[kind];
    const now = levels[idx];
    const card = box('panel dev-card staff-card');
    card.appendChild(box('card-head', el('span', 'dev-area', info.name), el('span', 'card-sub', `지금: ${info.levels[now].name}`)));
    card.appendChild(el('p', 'hint', `${info.note}. ${effectText(kind, info.levels[now])}`));
    info.levels.forEach((lv, level) => {
      if (kind === 'facility' && level !== now + 1) return;
      if (kind !== 'facility' && level === now) return;
      const est = staffEstimate(world, save, team.id, kind, level);
      const price = kind === 'facility'
        ? `건설 ${formatMoney(est.cost)}`
        : level > now ? `연 ${formatMoney(lv.salary)} · 지금 ${formatMoney(est.cost)}` : '추가 비용 없음';
      const b = button(`${lv.name} · ${price}`, () => hire(ctx, kind, level, est), 'ghost');
      b.classList.add('dev-btn');
      b.disabled = !est.ok;
      card.appendChild(b);
      card.appendChild(el('p', 'staff-effect', effectText(kind, lv)));
      if (!est.ok && est.reason === 'money') card.appendChild(el('p', 'hint', REASON.money));
    });
    if (kind === 'facility' && now === info.levels.length - 1) card.appendChild(el('p', 'dev-status', '최고 단계예요'));
    grid.appendChild(card);
  });
  wrap.appendChild(grid);
  return wrap;
}

function effectText(kind, lv) {
  if (kind === 'technicalDirector') return lv.delayFactor < 1 ? `효과: 개발 기간 ×${lv.delayFactor} (예: 4레이스 → ${Math.max(1, Math.round(4 * lv.delayFactor))}레이스)` : '효과: 기본 개발 기간';
  if (kind === 'raceEngineer') return lv.pitSave > 0 ? `효과: 피트 정비 −${lv.pitSave}초` : '효과: 기본 정비 시간';
  return lv.gainBonus > 0 ? `효과: 개발 상승 +${Math.round(lv.gainBonus * 100)}%` : '효과: 기본 개발 효과';
}

async function hire(ctx, kind, level, est) {
  const { world } = ctx;
  const info = world.staff[kind];
  const lv = info.levels[level];
  const down = kind !== 'facility' && level < est.now;
  const ok = await confirmDialog({
    title: kind === 'facility' ? `개발 시설 짓기: ${lv.name}` : `${info.name} 바꾸기: ${lv.name}`,
    message: kind === 'facility'
      ? `건설비 ${formatMoney(est.cost)}. ${effectText(kind, lv)}. 한 번 지으면 계속 남아요.`
      : down
        ? `이미 낸 연봉은 돌려받지 못해요. ${effectText(kind, lv)}.`
        : `이번 시즌 남은 레이스 연봉 ${formatMoney(est.cost)}를 지금 내요. 다음 시즌부터는 시즌 시작 때 연 ${formatMoney(lv.salary)}가 나가요.\n${effectText(kind, lv)}.`,
    confirmLabel: kind === 'facility' ? '짓기' : '바꾸기',
  });
  if (ok) ctx.changeStaff(kind, level);
}

/** 드라이버: 나이, 능력, 연봉, 계약 */
function driversPanel(ctx, team) {
  const { world, save } = ctx;
  const panel = box('panel', el('h2', 'panel-title', '드라이버와 계약'));
  const list = el('div', 'mini-list');
  team.drivers.forEach((d) => list.appendChild(box('mini-row',
    teamTag(teamById(world, team.id), d.name),
    el('span', `mini-value${d.contractEnd <= save.seasonYear ? ' warn-text' : ''}`,
      `${d.age}세 · 능력 ${driverRating(d)} · 연 ${formatMoney(d.salary)} · ${d.contractEnd}년까지`))));
  panel.appendChild(list);
  panel.appendChild(el('p', 'hint', `한 시즌 연봉 합 ${formatMoney(seasonSalary(world, team.drivers.map((d) => d.id)))} (레이스마다 ${world.circuits.length}분의 1씩 나가요). 빨간 글씨는 이번 시즌으로 계약이 끝나는 드라이버예요.`));
  const go = button('드라이버 시장 →', () => ctx.go('market'), 'primary');
  panel.appendChild(box('row', go));
  return panel;
}
