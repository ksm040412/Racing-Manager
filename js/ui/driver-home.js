// 드라이버 모드 홈 탭 (5단계-35 디자인 정리): 다음 레이스(서킷 윤곽·칩·시작 버튼) → 시즌 숫자 줄 → 시즌 목표·라이벌 →
// 내 드라이버(능력치, 훈련·경험치·신뢰도·평판 요약, 자세히는 펼치기) → 최근 결과 → 은퇴.
// 설명 문장은 줄이고 숫자·짧은 말로 보여 준다. 계산은 sim/career.js
import { el, box, button, confirmDialog } from './dom.js';
import { starText, teamById } from './format.js';
import { playerDriverView, driverSeasonView, goalProgress, rivalView, xpStatus } from '../sim/career.js';
import { statBars, effectText, meterBar, trustMeter, reputationMeter, TRUST_LEVELS, REP_LEVELS } from './driver-parts.js';
import { pendingEvent } from '../sim/story.js';
import { nextKeyRace, KEY_REASON_TEXT } from '../sim/keyrace.js';
import { keyRaceButtons } from './widgets.js';
import { icon } from './icons.js';

/** 숫자·영문 글꼴 (Titillium Web) */
const num = (text, cls = '') => el('span', `num ${cls}`.trim(), text);

/** 서킷 윤곽 (world.json 서킷 map 점들, 꾸밈용) */
function circuitOutline(circuit) {
  const pts = circuit.map || [];
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'hub-track');
  svg.setAttribute('aria-hidden', 'true');
  if (pts.length < 3) return svg;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const pad = 4;
  const minX = Math.min(...xs) - pad, minY = Math.min(...ys) - pad;
  svg.setAttribute('viewBox', `${minX} ${minY} ${Math.max(...xs) - minX + pad} ${Math.max(...ys) - minY + pad}`);
  const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
  poly.setAttribute('points', pts.map((p) => p.join(',')).join(' '));
  svg.appendChild(poly);
  const start = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  start.setAttribute('cx', String(pts[0][0]));
  start.setAttribute('cy', String(pts[0][1]));
  start.setAttribute('r', '2.6');
  svg.appendChild(start);
  return svg;
}

/** 패널 제목: 아이콘 + 글 */
function title(name, text) {
  const h = el('h2', 'panel-title dh-title');
  h.append(icon(name, 18), el('span', null, text));
  return h;
}

/** 칩 한 개 */
const chip = (text, cls = '') => el('span', `hub-chip ${cls}`.trim(), text);

/** 단계 요약 칸 (신뢰도·평판): 이름, 큰 숫자, 단계 이름, 얇은 막대 */
function levelTile(label, value, levels) {
  let i = 0;
  for (let k = 0; k < levels.length; k++) if (value >= levels[k][0]) i = k;
  return box('dh-tile',
    el('span', 'dh-tile-label', label),
    box('dh-tile-row', num(String(Math.round(value)), 'dh-tile-value'), el('span', `lvl-badge lvl-b${i}`, levels[i][1])),
    meterBar(value / 100, 'var(--accent)', 'dh-tile-bar'));
}

export function renderDriverHome(ctx) {
  const { driver, team, stars, rating } = playerDriverView(ctx.baseWorld, ctx.save);
  const root = el('div', 'screen driver-home');
  root.style.setProperty('--team', team.color);
  const sv = driverSeasonView(ctx.world, ctx.save);
  const ev = pendingEvent(ctx.world, ctx.save);
  const raced = ctx.save.results.length > 0;
  const parts = [];

  // 랜덤 이벤트 (5단계-30): 답하지 않은 소식이 있으면 맨 위
  if (ev) {
    const panel = box('panel drv-event', title('newspaper', ev.title), el('p', 'drv-question', ev.text));
    const list = box('drv-answers');
    ev.choices.forEach((c, i) => {
      const b = el('button', 'btn btn-ghost drv-answer');
      b.type = 'button';
      b.append(el('span', 'drv-answer-text', c.text), el('span', 'drv-answer-hint', c.hint));
      b.addEventListener('click', () => ctx.driverEvent(i));
      list.appendChild(b);
    });
    panel.append(list);
    parts.push(panel);
  }
  if (ctx.eventResult) {
    const r = ctx.eventResult;
    ctx.eventResult = null;
    const panel = box(`panel drv-event-result ${r.ok ? 'se-goal-ok' : 'se-goal-miss'}`, title('newspaper', r.ok ? '결과' : '결과 · 일이 꼬였어요'), el('p', null, r.text), el('p', 'hint', effectText(r.effect)));
    panel.setAttribute('role', 'status');
    parts.push(panel);
  }

  // ① 다음 레이스 (첫 화면의 주인공)
  const hub = box('dh-hub');
  if (sv.next) {
    const going = ctx.weekend && ctx.weekend.driverMode && ctx.weekend.round === sv.round;
    const circuit = sv.next;
    const k = ctx.settings && ctx.settings.keyRacesOnly ? nextKeyRace(ctx.world, ctx.save) : null;
    const chips = box('hub-chips');
    if (k && k.key) {
      chips.appendChild(chip('KEY RACE', 'hub-chip-key num'));
      for (const r of k.reasons.slice(0, 2)) chips.appendChild(chip(`${KEY_REASON_TEXT[r.id] || r.id}${r.detail ? ` ${r.detail}` : ''}`));
    } else if (k) chips.appendChild(chip('자동 진행 추천'));
    chips.append(chip(`${sv.next.laps} LAPS`, 'num'), chip(circuit.type));
    hub.append(
      circuitOutline(circuit),
      box('hub-body',
        el('p', 'hub-eyebrow num', `ROUND ${sv.round} / ${sv.totalRounds}`),
        el('h2', 'hub-name', sv.next.name),
        chips,
        box('hub-actions', ...(ev
          ? [el('p', 'warning-text', '먼저 위의 소식에 답해 주세요.')]
          : keyRaceButtons(ctx, going, going ? '레이스 주말 이어하기 →' : '레이스 주말 시작 →', () => ctx.openDriverWeekend(), 'hub-cta', { compact: true })))),
    );
    if (sv.next && !ev && ctx.settings && ctx.settings.testMode) {
      const auto = button('다음 레이스 자동 진행', () => ctx.autoDriverRace(), 'ghost');
      auto.classList.add('hub-cta');
      hub.lastChild.lastChild.appendChild(auto);
    }
  } else {
    const end = button('시즌 마무리 보기 →', () => ctx.go('driverSeasonEnd'), 'primary');
    end.classList.add('hub-cta');
    hub.append(box('hub-body',
      el('p', 'hub-eyebrow num', `${ctx.save.seasonYear} SEASON`),
      el('h2', 'hub-name', '시즌 끝'),
      el('p', 'hub-sub', '최종 성적과 다음 시즌 계약을 확인하세요.'),
      box('hub-actions', end)));
  }
  parts.push(hub);

  // ② 시즌 숫자 줄: 드라이버 순위 · 포인트 · 컨스트럭터 순위 (누르면 전체 순위표)
  const strip = el('button', 'dh-strip');
  strip.type = 'button';
  strip.setAttribute('aria-label', `${ctx.save.seasonYear} 시즌 순위: 드라이버 ${raced ? `${sv.driver.position}위` : '기록 없음'}, ${sv.driver.points}점, ${team.name} ${raced ? `${sv.constructor.position}위` : '기록 없음'}. 전체 순위표 보기`);
  const cell = (label, value, sub) => box('dh-cell', el('span', 'dh-cell-label', label), num(value, 'dh-cell-value'), sub ? el('span', 'dh-cell-sub', sub) : null);
  strip.append(
    cell('드라이버', raced ? `P${sv.driver.position}` : '–', raced ? `/ ${sv.driver.of}` : null),
    cell('포인트', String(sv.driver.points)),
    cell('팀', raced ? `P${sv.constructor.position}` : '–', `${sv.constructor.points}점`),
    box('dh-strip-go', icon('list-ordered', 18), el('span', null, '순위표')),
  );
  strip.addEventListener('click', () => ctx.go('driverStandings'));
  parts.push(strip);

  // ③ 시즌 목표 · 라이벌 (나란히, 좁으면 위아래)
  const pair = box('dh-pair');
  const g = goalProgress(ctx.world, ctx.save);
  const goal = box('panel dh-card', title('target', '시즌 목표'), el('p', 'dh-card-main', g.text));
  if (g.type === 'beatTeammate') {
    goal.append(meterBar(g.ratio, g.ahead ? 'var(--ok)' : 'var(--warn)', 'drv-goal-bar'), box('dh-card-foot', el('span', null, '나 : 팀메이트'), num(`${g.mine} : ${g.mate}`)));
  } else {
    goal.append(meterBar(g.ratio, g.achieved ? 'var(--ok)' : 'var(--accent)', 'drv-goal-bar'), box('dh-card-foot', el('span', null, g.type === 'podiums' ? '포디움 (3위 안)' : '포인트 (10위 안 완주)'), num(`${g.value} / ${g.target}`)));
  }
  if (g.achieved) goal.querySelector('.dh-title').appendChild(el('span', 'win-badge', '달성'));
  pair.appendChild(goal);
  const rv = rivalView(ctx.world, ctx.save);
  if (rv) {
    const rt = rv.teamId ? teamById(ctx.world, rv.teamId) : null;
    const rule = ctx.world.driverMode.rival;
    const card = box('panel dh-card dh-rival drv-rival', title('swords', '라이벌'));
    const name = box('drv-rival-name', el('span', 'team-dot'), el('strong', null, rv.name), el('span', 'hint', ` ${rt ? rt.name : ''}`));
    if (rt) name.firstChild.style.background = rt.color;
    const total = rv.points.me + rv.points.rival;
    card.append(name,
      meterBar(total ? rv.points.me / total : 0.5, rv.leading ? 'var(--ok)' : 'var(--warn)', 'drv-goal-bar'),
      box('dh-card-foot', el('span', null, `먼저 들어옴 ${rv.races ? `${rv.ahead} : ${rv.behind}` : '–'}`), num(`${rv.points.me} : ${rv.points.rival} PT`)),
      el('p', 'hint', `이기면 평판 +${rule.beat} (레이스) · +${rule.season} (시즌)`));
    pair.appendChild(card);
  }
  parts.push(pair);

  // ④ 내 드라이버
  const me = box('panel drv-hero dh-driver');
  const xs = xpStatus(ctx.baseWorld, driver);
  const trainBtn = button(driver.trainingPoints > 0 ? `훈련하기 · 포인트 ${driver.trainingPoints}` : '훈련 화면 보기', () => ctx.go('driverTraining'), driver.trainingPoints > 0 ? 'primary' : 'ghost');
  trainBtn.classList.add('dh-train');
  trainBtn.prepend(icon('dumbbell', 18));
  const head = box('dh-driver-head',
    box('dh-driver-id',
      el('div', 'drv-hero-name', driver.name),
      el('div', 'drv-hero-sub', `${driver.nationality} · ${driver.age}세 · ${team.name}`)),
    box('dh-ovr', el('span', 'dh-cell-label', 'OVR'), num(String(rating), 'dh-ovr-value'), el('span', 'dh-stars', starText(stars))));
  me.append(head);
  if (driver.injury) me.appendChild(box('warning-text drv-injury dh-title', icon('bandage', 18), el('span', null, `부상 · ${driver.injury.left}레이스 남음 · 속도·일관성 −${driver.injury.pen}`)));
  me.append(
    statBars(driver, team.color),
    box('dh-tiles',
      box('dh-tile',
        el('span', 'dh-tile-label', '경험치'),
        box('dh-tile-row', num(String(driver.xp), 'dh-tile-value'), el('span', 'dh-tile-sub', `다음까지 ${xs.left}`)),
        meterBar(xs.into / xs.per, 'var(--accent)', 'dh-tile-bar')),
      levelTile('팀 신뢰도', driver.trust, TRUST_LEVELS),
      levelTile('평판', driver.reputation, REP_LEVELS)),
    trainBtn,
  );
  // 신뢰도·평판 자세히 (단계·효과·오르는 법): 펼쳐서 본다
  const more = el('details', 'dh-more');
  const sum = el('summary', 'dh-more-sum');
  sum.append(icon('circle-help', 18), el('span', null, '신뢰도·평판 자세히'));
  more.append(sum, el('p', 'hint', '훈련 포인트: 레이스 주말마다 +3, 경험치 100마다 +1'), box('lvl-pair', trustMeter(ctx.baseWorld, driver.trust), reputationMeter(ctx.baseWorld, driver.reputation)));
  me.appendChild(more);
  parts.push(me);

  // ⑤ 최근 결과
  const recent = box('panel dh-recent', title('history', '최근 결과'));
  if (!sv.recent.length) recent.appendChild(el('p', 'hint', '아직 달린 레이스가 없어요.'));
  else {
    const list = el('ol', 'dh-results');
    const place = (r) => (!r ? '–' : r.status === 'finished' ? `P${r.position}` : r.status === 'dsq' ? 'DSQ' : 'DNF');
    for (const r of sv.recent) {
      const c = ctx.world.circuits.find((x) => x.id === r.circuitId);
      const pos = place(r.me);
      const li = el('li', 'dh-result');
      li.append(
        num(pos, `dh-result-pos${r.me && r.me.status === 'finished' && r.me.position <= 3 ? ' dh-podium' : ''}`),
        box('dh-result-body', el('span', 'dh-result-name', c.name), el('span', 'dh-result-sub', `R${r.round} · 팀메이트 ${place(r.mate)}`)),
        num(r.me && r.me.points ? `+${r.me.points}` : '0', 'dh-result-pts'));
      list.appendChild(li);
    }
    recent.appendChild(list);
  }
  parts.push(recent);

  // ⑥ 은퇴 (시즌 중 원할 때). 시즌이 끝났으면 시즌 마무리 화면에서
  if (sv.next) {
    const careerRaces = driver.history.length > 0 || raced;
    const quit = button('지금 은퇴하기', async () => {
      const ok = await confirmDialog({
        title: '시즌 중에 은퇴할까요?',
        message: `${raced ? `${ctx.save.seasonYear} 시즌은 지금까지 달린 ${ctx.save.results.length}레이스만 기록해요 (시즌 중이라 챔피언·시즌 목표는 없어요).` : `${ctx.save.seasonYear} 시즌은 아직 달린 레이스가 없어서 기록하지 않아요.`}\n은퇴하면 이 드라이버로는 더 달릴 수 없어요. 커리어 점수와 코인을 받고 커리어 요약을 보여줄게요.`,
        confirmLabel: '은퇴하기',
        danger: true,
      });
      if (ok) ctx.retireDriver({ now: true });
    }, 'ghost');
    quit.disabled = !careerRaces;
    parts.push(box('dh-retire', quit, el('span', 'hint', careerRaces ? '시즌 끝까지 달리면 챔피언·목표도 기록돼요' : '첫 레이스를 달린 뒤에 은퇴할 수 있어요')));
  }
  root.append(...parts);
  return root;
}
