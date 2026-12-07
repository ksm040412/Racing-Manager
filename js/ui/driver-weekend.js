// 드라이버 모드 레이스 주말 (5단계-3): ① 예선 → ② 레이스 전(팀 전략, 출발 타이어 희망) → ③ 레이스(감독 모드와 같은 진행 화면) → 결과.
// 계산은 sim(race.js, career.js)이 한다. 이 파일은 그리기와 버튼만.
import { el, box, button } from './dom.js';
import { teamById, formatTime, RETIRE_REASON, formatWallet, trackPositionNote } from './format.js';
import { teamTag, tyreTag } from './widgets.js';
import { requestStartTyre, controlledCar } from '../sim/race.js';
import { driverQualiView, driverRaceView, teammateId } from '../sim/career.js';
import { isSeasonOver } from '../sim/season.js';

const STEPS = ['① 예선', '② 레이스 전', '③ 레이스'];
const TRUST_WHY = {
  beatMate: '팀메이트보다 앞',
  obeyOrder: '팀 오더 따름',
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
  if (!wk.grid) {
    quali.append(
      el('p', null, '한 바퀴 기록으로 출발 순서를 정해요. 예선 운영은 팀이 맡고, 결과는 바로 나와요.'),
      box('drv-detail-actions', button('예선 달리기', () => ctx.driverQualifying(), 'primary')),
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
  const go = button('③ 레이스 시작 →', () => ctx.startDriverRace(), 'primary');
  go.classList.add('drv-next');
  pre.appendChild(go);
  root.appendChild(pre);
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
  const rRow = (r, isMe) => {
    if (!r) return null;
    const moved = r.status === 'finished' ? r.grid - r.position : 0;
    const lines = [
      `포인트 ${r.points}점`,
      `출발 ${r.grid}위${r.status === 'finished' ? ` → ${moved > 0 ? `${moved}계단 상승` : moved < 0 ? `${-moved}계단 하락` : '그대로'}` : r.retireReason ? ` · ${RETIRE_REASON[r.retireReason] || ''}` : ''}`,
      `최고 랩 ${r.bestLap ? `${formatTime(r.bestLap.time)} (${r.bestLap.lap}랩)` : '-'}${isMe && v.fastestLap ? ' · 🟣 레이스 최고 랩!' : ''}`,
      `피트 ${r.pitStops}번`,
    ];
    return { driverId: r.driverId, me: isMe, big: place(r), lines };
  };
  const panel = box('panel');
  panel.append(
    el('h2', 'panel-title', '내 드라이버 vs 팀메이트'),
    compareCards(world, [rRow(v.me, true), rRow(v.mate, false)], v.beat ? me : mate),
    el('p', 'hint', v.beat ? '팀메이트를 이겼어요!' : '이번엔 팀메이트가 앞섰어요.'),
  );
  root.appendChild(panel);

  // 성장과 신뢰도 (5단계-4)
  const g = last.growth;
  if (g) {
    const pd = save.playerDriver;
    const gp = box('panel drv-growth-result');
    const exp = Math.round(g.expected);
    gp.append(
      el('h2', 'panel-title', '성장과 신뢰도'),
      box('team-card-meta',
        box('meta-item', el('span', 'meta-label', '경험치'), el('span', 'meta-value', `+${g.xp}`)),
        box('meta-item', el('span', 'meta-label', '훈련 포인트'), el('span', 'meta-value', `+${g.trainingPoints}점 (지금 ${pd.trainingPoints}점)`)),
        typeof g.pay === 'number' ? box('meta-item', el('span', 'meta-label', '연봉'), el('span', 'meta-value', `+${formatWallet(g.pay)} (지갑 ${formatWallet(pd.money)})`)) : null,
        box('meta-item', el('span', 'meta-label', '팀 신뢰도'), el('span', `meta-value ${g.trust > 0 ? 'ok-text' : g.trust < 0 ? 'warning-text' : ''}`, `${g.trust > 0 ? '+' : ''}${g.trust} → ${pd.trust}`)),
        typeof g.reputation === 'number' ? box('meta-item', el('span', 'meta-label', '평판'), el('span', `meta-value ${g.reputation > 0 ? 'ok-text' : g.reputation < 0 ? 'warning-text' : ''}`, `${g.reputation > 0 ? '+' : ''}${g.reputation} → ${pd.reputation}`)) : null,
      ),
      el('p', 'hint', `경험치: 기본 ${g.xpBase}${g.xpBonus ? ` + 보너스 ${g.xpBonus} (차량으로 기대되는 순위 약 ${exp}위보다 잘 달림)` : ` (차량으로 기대되는 순위 약 ${exp}위${v.me && v.me.status === 'finished' ? '보다 잘 달리면 보너스' : ' · 리타이어는 기본만'})`}`),
    );
    const why = g.trustParts.filter((x) => x.why !== 'drift' || x.value !== 0);
    if (why.length) {
      const ul = el('ul', 'drv-why');
      for (const x of why) ul.appendChild(el('li', null, `${TRUST_WHY[x.why] || x.why} ${x.value > 0 ? '+' : ''}${x.value}`));
      gp.append(el('p', 'field-label', '신뢰도가 바뀐 이유 (끝 쪽에서는 변화가 줄고, 한 번에 ±8까지)'), ul);
    }
    if (g.goalDone) gp.appendChild(el('p', 'ok-text drv-wish-answer', `🎯 시즌 목표 달성! (${pd.seasonGoal.text})`));
    if (pd.trainingPoints > 0) {
      const t = button(`훈련하러 가기 (${pd.trainingPoints}점) →`, () => { ctx.lastRace = null; ctx.go('driverTraining'); }, 'ghost');
      t.classList.add('drv-next');
      gp.appendChild(t);
    }
    root.appendChild(gp);
  }

  // 상위 10위 (내 드라이버·팀메이트 강조)
  const top = box('panel');
  top.appendChild(el('h2', 'panel-title', '상위 10위'));
  const list = el('ol', 'drv-recent');
  for (const r of result.rows.slice(0, 10)) {
    const d = world.drivers.find((x) => x.id === r.driverId);
    const t = teamById(world, r.teamId);
    const li = el('li', r.driverId === me ? 'drv-row-me' : r.driverId === mate ? 'drv-row-mate' : null);
    li.append(teamTag(t, `${r.status === 'finished' ? r.position : '-'}. ${d.name}`), el('span', 'dim', r.status === 'finished' ? (r.position === 1 ? '우승' : `+${r.gap.toFixed(1)}초`) : '리타이어'));
    list.appendChild(li);
  }
  if (v.me && (v.me.status !== 'finished' || v.me.position > 10)) {
    const li = el('li', 'drv-row-me');
    li.append(teamTag(team, `${place(v.me)} · ${save.playerDriver.name}`), el('span', 'dim', '나'));
    list.appendChild(li);
  }
  top.appendChild(list);
  root.appendChild(top);

  const over = isSeasonOver(world, save);
  if (over) root.appendChild(el('p', 'hint', '시즌 마지막 레이스가 끝났어요. 시즌 성적과 다음 시즌 계약을 확인하세요.'));
  const go = button(over ? '시즌 마무리 보기 →' : '계속 →', () => { ctx.lastRace = null; ctx.go(over ? 'driverSeasonEnd' : 'driverHome'); }, 'primary');
  go.classList.add('drv-next');
  root.appendChild(go);
  return root;
}
