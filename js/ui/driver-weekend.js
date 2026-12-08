// 드라이버 모드 레이스 주말 (5단계-3): ① 예선 → ② 레이스 전(팀 전략, 출발 타이어 희망) → ③ 레이스(감독 모드와 같은 진행 화면) → 결과.
// 계산은 sim(race.js, career.js)이 한다. 이 파일은 그리기와 버튼만.
import { el, box, button, setChildren } from './dom.js';
import { teamById, formatTime, RETIRE_REASON, formatWallet, trackPositionNote } from './format.js';
import { teamTag, tyreTag, podiumStrip, resultRows } from './widgets.js';
import { trustMeter, reputationMeter, effectText } from './driver-parts.js';
import { requestStartTyre, controlledCar } from '../sim/race.js';
import { driverQualiView, driverRaceView, teammateId } from '../sim/career.js';
import { isSeasonOver, raceSummary } from '../sim/season.js';
import { nextKeyRace } from '../sim/keyrace.js';
import { preRaceInterview, postRaceInterview } from '../sim/story.js';
import { qualiDrive } from './quali-drive.js';

const STEPS = ['① 예선', '② 레이스 전', '③ 레이스'];
const TRUST_WHY = {
  beatMate: '팀메이트보다 앞',
  obeyOrder: '팀 오더 따름',
  collisionFault: '내 잘못으로 충돌',
  ignoreOrder: '팀 오더 무시',
  loseMate: '팀메이트보다 뒤',
  mateOut: '팀메이트 리타이어, 나는 완주',
  aboveExpected: '기대보다 잘 달림',
  crash: '사고로 리타이어',
  mechanical: '고장으로 리타이어',
  dsq: '실격',
  mistake: '큰 실수',
  goalDone: '시즌 목표 달성',
  drift: '팀 분위기',
};

function steps(on) {
  return box('drv-steps', ...STEPS.map((t, i) => el('span', `drv-step${i === on ? ' drv-step-on' : ''}`, t)));
}

/** 나와 팀메이트 비교 카드 두 장. rows: [{ driverId, big, lines: [] }], winnerId: 이긴 쪽 */
function compareCards(world, rows, winnerId) {
  return box('drv-compare', ...rows.filter(Boolean).map((r) => {
    const d = world.drivers.find((x) => x.id === r.driverId);
    const t = teamById(world, world.teams.find((x) => x.driverIds.includes(r.driverId)).id);
    const win = r.driverId === winnerId;
    const card = box(`drv-compare-card${win ? ' drv-compare-win' : ''}`,
      box('drv-compare-name', teamTag(t, `${d.name}${r.me ? ' (나)' : ' (팀메이트)'}`), win ? el('span', 'win-badge', '이김') : null),
      el('div', 'drv-big', r.big),
      ...r.lines.map((x) => el('div', 'hint', x)));
    return card;
  }));
}

export function renderDriverWeekend(ctx) {
  const { world, save } = ctx;
  const wk = ctx.weekend;
  const circuit = world.circuits.find((c) => c.id === wk.circuitId);
  const me = save.playerDriver.id;
  const mate = teammateId(world, save);
  const team = teamById(world, save.playerDriver.contract.teamId);
  const root = el('div', 'screen driver-weekend');
  root.style.setProperty('--team', team.color);
  root.append(
    box('screen-header', button('← 홈', () => ctx.go('driverHome'), 'ghost'),
      box('header-text', el('h1', 'screen-title', `R${wk.round} ${circuit.name}`), el('p', 'header-sub', `${circuit.laps}랩 · ${team.name}`))),
    steps(wk.grid ? 1 : 0),
  );

  // ① 예선
  const quali = box('panel');
  quali.appendChild(el('h2', 'panel-title', '① 예선'));
  const keyNow = nextKeyRace(world, save);
  const driveOn = !!(keyNow && keyNow.key && (!ctx.settings || ctx.settings.qualiDrive !== false));
  if (wk.q) {
    // Q3 직접 달리기 기다림 (5단계-31)
    const rowOf = (sess) => sess.rows.find((r) => r.driverId === me);
    const lines = wk.q.sessions.map((sess) => { const r = rowOf(sess); return `${sess.name} ${r ? `${r.position}위${r.best ? ` (${formatTime(r.best)})` : ''}` : '-'}`; });
    const go = button('🏎️ Q3 직접 달리기', () => qualiDrive(world, circuit, { driverId: me, teamId: team.id, name: save.playerDriver.name }, (corners, offs) => ctx.driverQ3(corners, offs)), 'primary');
    quali.append(
      el('p', 'ok-text', `Q3 진출! ${lines.join(' · ')}`),
      el('p', null, '중요한 레이스라 마지막 단계(Q3)는 직접 한 바퀴를 달려요. ◀ ▶로 차를 초록 레이싱 라인 위에 두고, 큰 코너에서 브레이크와 가속 타이밍을 맞추면 기록이 빨라져요.'),
      box('drv-detail-actions', button('팀에 맡기기', () => ctx.driverQ3(null), 'ghost'), go),
    );
    root.appendChild(quali);
    return root;
  }
  if (!wk.grid) {
    quali.append(
      el('p', null, driveOn
        ? '한 바퀴 기록으로 출발 순서를 정해요. 중요한 레이스라 Q1·Q2는 팀이 맡고, Q3에 오르면 직접 달려요.'
        : '한 바퀴 기록으로 출발 순서를 정해요. 예선 운영은 팀이 맡고, 결과는 바로 나와요.'),
      box('drv-detail-actions', button(driveOn ? 'Q1·Q2 달리기' : '예선 달리기', () => ctx.driverQualifying(), 'primary')),
    );
    root.appendChild(quali);
    return root;
  }
  const qv = driverQualiView(wk.grid, me, mate);
  const qRow = (r, isMe) => r && {
    driverId: r.driverId,
    me: isMe,
    big: `출발 ${r.position}위`,
    lines: [r.time ? `최고 랩 ${formatTime(r.time)} (${r.session})` : '기록 없음'],
  };
  const pole = wk.grid[0];
  const poleName = world.drivers.find((d) => d.id === pole.driverId).name;
  quali.append(
    compareCards(world, [qRow(qv.me, true), qRow(qv.mate, false)], qv.beat ? me : mate),
    el('p', 'hint', `폴포지션: ${poleName}${pole.time ? ` ${formatTime(pole.time)}` : ''} · ${qv.beat ? '팀메이트보다 앞에서 출발해요!' : '팀메이트가 앞에서 출발해요.'}`),
  );
  if (wk.q3) {
    const d = wk.q3.delta;
    quali.appendChild(el('p', d <= 0 ? 'ok-text' : 'warning-text', `🏎️ Q3 직접 달리기: ${d < -0.005 ? `기록 ${(-d).toFixed(2)}초 단축` : d > 0.005 ? `기록 ${d.toFixed(2)}초 느려짐` : '기록 그대로'}`));
  } else if (wk.noQ3) quali.appendChild(el('p', 'hint', 'Q3에 오르지 못해서 이번엔 직접 달리기가 없었어요.'));
  root.appendChild(quali);

  // ② 레이스 전: 팀 전략과 출발 타이어 희망
  const race = wk.raceState;
  const car = controlledCar(race);
  const pre = box('panel');
  pre.appendChild(el('h2', 'panel-title', '② 레이스 전: 팀 전략'));
  const nameOf = (id) => world.tyres.compounds[id].name;
  pre.append(
    box('tyre-status', el('span', null, '출발 타이어 '), tyreTag(world, car.tyre), el('strong', null, ` ${nameOf(car.tyre)}`)),
    el('p', null, car.plan.length ? `피트 계획: ${car.plan.map((s) => `${s.lap}랩 ${nameOf(s.tyre)}`).join(' → ')}` : '피트 계획: 없음 (비가 오면 팀이 날씨에 맞춰 정해요)'),
  );
  const tpNote = trackPositionNote(world, circuit);
  if (tpNote) pre.appendChild(el('p', 'hint', `🧭 ${tpNote}`));
  const dry = Object.keys(world.tyres.compounds).filter((id) => world.tyres.compounds[id].dry);
  const req = race.startTyreRequest;
  if (!world.tyres.compounds[car.tyre].dry) {
    pre.appendChild(el('p', 'hint', '비 오는 출발이라 팀이 젖은 노면용 타이어로 출발해요. 이번엔 출발 타이어를 요청할 수 없어요.'));
  } else {
    pre.appendChild(el('p', 'field-label', `출발 타이어 희망 (한 번만 요청할 수 있어요. 팀이 받아줄 확률 약 ${race.teamTrust}%)`));
    const wish = box('drv-tyre-wish');
    for (const id of dry) {
      const b = el('button', `btn ${req && req.tyre === id ? 'btn-primary' : 'btn-ghost'}`);
      b.type = 'button';
      b.append(tyreTag(world, id), el('span', null, nameOf(id)));
      b.disabled = !!req || id === car.tyre;
      if (id === car.tyre && !req) b.setAttribute('aria-label', `${nameOf(id)} (지금 팀 계획)`);
      b.addEventListener('click', () => {
        const r = requestStartTyre(world, race, me, id);
        wk.wish = { tyre: id, ...r };
        ctx.go('driverWeekend');
      });
      wish.appendChild(b);
    }
    pre.appendChild(wish);
    if (req) {
      const ans = el('p', `drv-wish-answer ${req.accepted ? 'ok-text' : 'warning-text'}`, req.accepted
        ? `✅ 팀이 받아들였어요. 출발 타이어: ${nameOf(req.tyre)}`
        : `❌ 팀이 계획대로 간다고 합니다. 출발 타이어: ${nameOf(car.tyre)}`);
      ans.setAttribute('role', 'status');
      pre.appendChild(ans);
    } else {
      pre.appendChild(el('p', 'hint', '지금 계획이 좋으면 요청하지 않고 바로 출발해도 돼요.'));
    }
  }
  pre.appendChild(el('p', 'hint', '레이스에서는 내 드라이버만 조작해요: 페이스(공격/보통/절약)와 피트 요청. 피트 시점과 타이어는 팀이 정해요.'));
  root.appendChild(pre);

  // 레이스 전 인터뷰 (5단계-30): 중요한 레이스에서만. 답은 레이스가 끝난 뒤 정산
  const key = nextKeyRace(world, save);
  const iv = key && key.key ? preRaceInterview(world, save) : null;
  if (iv) root.appendChild(interviewPanel('🎤 레이스 전 인터뷰', iv.question,
    iv.answers.map((a) => ({ text: a.text, hint: a.hint, picked: wk.promise && wk.promise.answer === a.id, onPick: () => ctx.driverPromise(a.id, iv.target.id) })),
    !!wk.promise, wk.promise ? '답했어요. 레이스가 끝나면 약속을 지켰는지 결과에 나와요.' : '중요한 레이스라 기자가 찾아왔어요. 답하지 않고 출발해도 돼요.'));

  const go = button('③ 레이스 시작 →', () => ctx.startDriverRace(), 'primary');
  go.classList.add('drv-next');
  root.appendChild(go);
  return root;
}

export function renderDriverResult(ctx) {
  const { world, save } = ctx;
  const last = ctx.lastRace;
  const result = last.result;
  const circuit = world.circuits.find((c) => c.id === result.circuitId);
  const me = save.playerDriver.id;
  const mate = teammateId(world, save);
  const team = teamById(world, save.playerDriver.contract.teamId);
  const v = driverRaceView(world, result, me, mate);
  const root = el('div', 'screen driver-result');
  root.style.setProperty('--team', team.color);
  root.append(box('screen-header', box('header-text', el('h1', 'screen-title', `R${last.round} ${circuit.name} 결과`), el('p', 'header-sub', '결과를 시즌에 반영하고 자동 저장했어요.'))));

  const place = (r) => {
    if (r.status === 'dnf') return '리타이어';
    if (r.status === 'dsq') return '실격';
    return `${r.position}위`;
  };
  // 내 결과 한눈에: 큰 순위 + 한 줄 요약 + 칩 (포인트, 팀메이트 비교, 최고 랩)
  const nameOf = (id) => { const d = world.drivers.find((x) => x.id === id); return d ? d.name : id; };
  const line = (r) => {
    if (!r) return '';
    const moved = r.status === 'finished' ? r.grid - r.position : 0;
    const move = r.status === 'finished' ? (moved > 0 ? ` ▲${moved}` : moved < 0 ? ` ▼${-moved}` : ' (그대로)') : r.retireReason ? ` · ${RETIRE_REASON[r.retireReason] || ''}` : '';
    return `출발 ${r.grid}위${move} · 피트 ${r.pitStops}번 · 최고 랩 ${r.bestLap ? formatTime(r.bestLap.time) : '-'}`;
  };
  if (v.me) {
    const chips = [el('span', `res-chip${v.me.points ? ' good' : ''}`, `+${v.me.points}점`)];
    if (v.mate) chips.push(el('span', `res-chip ${v.beat ? 'good' : 'bad'}`, `${v.beat ? '✔ 팀메이트를 이김' : '✘ 팀메이트에게 짐'} (${nameOf(mate)} ${place(v.mate)})`));
    const gr = last.growth && last.growth.rival;
    if (gr) {
      const rr = result.rows.find((r) => r.driverId === gr.id);
      chips.push(el('span', `res-chip ${gr.beat ? 'good' : 'bad'}`, `${gr.beat ? '✔ 라이벌보다 앞' : '✘ 라이벌보다 뒤'} (${nameOf(gr.id)} ${rr ? place(rr) : '-'})`));
    }
    if (v.fastestLap) chips.push(el('span', 'res-chip fastest', '🟣 레이스 최고 랩'));
    root.appendChild(box('res-hero',
      el('span', 'res-hero-pos', place(v.me)),
      el('span', 'res-hero-title', `${save.playerDriver.name} (나)`),
      el('span', 'res-hero-sub', line(v.me)),
      box('res-hero-pts', ...chips)));
  }

  // 성장과 신뢰도 (5단계-4)
  const g = last.growth;
  if (g) {
    const pd = save.playerDriver;
    const gp = box('panel drv-growth-result');
    const exp = Math.round(g.expected);
    gp.append(
      el('h2', 'panel-title', '성장과 신뢰도'),
      box('stat-tiles',
        statTile('경험치', `+${g.xp}`, g.xpBonus ? `보너스 ${g.xpBonus}` : '기본만'),
        statTile('훈련 포인트', `+${g.trainingPoints}`, `가진 ${pd.trainingPoints}점`),
        typeof g.pay === 'number' ? statTile('연봉', `+${formatWallet(g.pay)}`, `지갑 ${formatWallet(pd.money)}`) : null,
      ),
      el('p', 'hint', g.xpBonus ? `경험치 보너스: 차량으로 기대되는 순위(약 ${exp}위)보다 잘 달렸어요.` : `차량으로 기대되는 순위(약 ${exp}위)${v.me && v.me.status === 'finished' ? '보다 잘 달리면 경험치 보너스를 받아요.' : '. 리타이어는 기본 경험치만 받아요.'}`),
    );
    // 신뢰도·평판은 단계 카드로 (5단계-25): 이번 변화와 지금 효과를 같이
    const meters = box('lvl-pair');
    meters.appendChild(trustMeter(world, pd.trust, g.trust, true));
    const why = g.trustParts.filter((x) => x.why !== 'drift' || x.value !== 0);
    if (why.length) {
      const ul = el('ul', 'drv-why');
      for (const x of why) ul.appendChild(el('li', null, `${TRUST_WHY[x.why] || x.why} ${x.value > 0 ? '+' : ''}${x.value}`));
      meters.lastChild.append(el('p', 'lvl-sub', '이번에 바뀐 이유 (끝 쪽에서는 변화가 줄고, 한 번에 ±8까지)'), ul);
    }
    if (typeof g.reputation === 'number') meters.appendChild(reputationMeter(world, pd.reputation, g.reputation, true));
    gp.appendChild(meters);
    if (g.goalDone) gp.appendChild(el('p', 'ok-text drv-wish-answer', `🎯 시즌 목표 달성! (${pd.seasonGoal.text})`));
    if (pd.trainingPoints > 0) {
      const t = button(`훈련하러 가기 (${pd.trainingPoints}점) →`, () => { ctx.lastRace = null; ctx.go('driverTraining'); }, 'ghost');
      t.classList.add('drv-next');
      gp.appendChild(t);
    }
    root.appendChild(gp);
  }

  // 인터뷰 약속·레이스 뒤 인터뷰·소식 (5단계-30)
  if (g && g.promise) {
    const p = g.promise;
    const who = nameOf(p.targetId);
    root.appendChild(box(`panel drv-promise ${p.kept ? 'se-goal-ok' : 'se-goal-miss'}`,
      el('h2', 'panel-title', '🎤 레이스 전 인터뷰 약속'),
      el('p', null, p.kept ? `${who} 선수보다 먼저 들어왔어요. 약속을 지켰어요!` : `${who} 선수를 이기지 못했어요.`),
      el('p', 'hint', effectText(p.effect))));
  }
  const post = postRaceInterview(world, save, result);
  const done = last.interview;
  root.appendChild(interviewPanel('🎤 레이스 뒤 인터뷰', post.question,
    post.answers.map((a, i) => ({ text: a.text, hint: effectText(a.effect), picked: done && done.index === i, onPick: () => ctx.driverInterview(i) })),
    !!done, done ? `반영했어요: ${effectText(done.effect)}` : '답을 고르면 팀 신뢰도와 평판이 조금 바뀌어요. 답하지 않아도 돼요.'));
  const story = g && g.story;
  if (story && (story.event || story.healed)) {
    root.appendChild(box('panel drv-news', el('h2', 'panel-title', '📰 소식'),
      story.healed ? el('p', 'ok-text', '부상이 다 나았어요.') : null,
      story.event ? el('p', null, '새 소식이 생겼어요. 홈에서 확인하고 골라 주세요.') : null));
  }

  // 전체 결과: 처음엔 상위 10위 + 나 (내 드라이버·팀메이트 강조), "전체 보기"로 모두
  const summary = raceSummary(world, result, team.id);
  const fl = result.fastestLap;
  const opts = {
    world, nameOf, teamOf: (id) => teamById(world, id), timeText: formatTime, fastestId: fl && fl.driverId,
    mine: (r) => (r.driverId === me ? 'me' : r.driverId === mate ? 'mate' : null),
    retireText: (r) => `${r.retiredLap}랩 ${RETIRE_REASON[r.retireReason] || '리타이어'}`,
  };
  const top = box('panel');
  top.appendChild(el('h2', 'panel-title', '레이스 결과'));
  top.appendChild(podiumStrip(summary.rows, nameOf, opts.teamOf, formatTime));
  const short = summary.rows.filter((r, i) => i < 10 || r.driverId === me);
  const listSlot = box('res-slot', resultRows(short, opts));
  top.appendChild(listSlot);
  if (short.length < summary.rows.length) {
    const more = button(`전체 ${summary.rows.length}명 보기 ▾`, () => {
      setChildren(listSlot, resultRows(summary.rows, opts));
      more.remove();
    }, 'ghost');
    more.classList.add('res-more');
    top.appendChild(more);
  }
  root.appendChild(top);

  const over = isSeasonOver(world, save);
  if (over) root.appendChild(el('p', 'hint', '시즌 마지막 레이스가 끝났어요. 시즌 성적과 다음 시즌 계약을 확인하세요.'));
  const go = button(over ? '시즌 마무리 보기 →' : '계속 →', () => { ctx.lastRace = null; ctx.go(over ? 'driverSeasonEnd' : 'driverHome'); }, 'primary');
  go.classList.add('drv-next');
  root.appendChild(go);
  return root;
}

/**
 * 인터뷰 칸: 질문과 답 버튼. answers: [{ text, hint, picked, onPick }], locked: 이미 답함, note: 아래 설명
 */
function interviewPanel(title, question, answers, locked, note) {
  const panel = box('panel drv-interview', el('h2', 'panel-title', title), el('p', 'drv-question', question));
  const list = box('drv-answers');
  for (const a of answers) {
    const b = el('button', `btn drv-answer ${a.picked ? 'btn-primary' : 'btn-ghost'}`);
    b.type = 'button';
    b.append(el('span', 'drv-answer-text', a.text), el('span', 'drv-answer-hint', a.hint));
    b.disabled = locked;
    b.addEventListener('click', a.onPick);
    list.appendChild(b);
  }
  panel.append(list, el('p', 'hint', note));
  return panel;
}

/** 결과 화면 숫자 칸: 이름, 큰 값, 작은 설명 */
function statTile(label, value, sub, cls = '') {
  return box('stat-tile', el('span', 'st-label', label), el('span', 'st-value', value), sub ? el('span', `st-sub ${cls}`, sub) : null);
}
