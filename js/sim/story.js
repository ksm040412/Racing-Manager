// 드라이버 모드 이야기 (5단계-30): 레이스 전후 인터뷰, 시즌 중 랜덤 이벤트, 부상.
// 질문·답·이벤트 글과 효과 숫자는 world.json driverMode.interview / driverMode.events에 있다.
// 화면(DOM)을 건드리지 않는다. 난수는 세이브 시드로 만든 시드 난수만 쓴다.

import { createRng } from './random.js';
import { seasonSeed, expandResult, pointsFor } from './season.js';
import { changeReputation, syncPlayerDriver, teammateId } from './career.js';

const round1 = (v) => Math.round(v * 10) / 10;
const rankOf = (r) => (r.status === 'finished' ? r.position : 1000 + r.position);

/** 글 속 {name} {mate} {rival} {team}을 바꾼다 */
function fill(text, names) {
  return text.replace(/\{(\w+)\}/g, (m, k) => (names[k] !== undefined ? names[k] : m));
}

function namesOf(world, save) {
  const pd = save.playerDriver;
  const mateId = teammateId(world, save);
  const mate = mateId ? world.drivers.find((d) => d.id === mateId) : null;
  const rival = pd.rival ? world.drivers.find((d) => d.id === pd.rival) : null;
  const team = world.teams.find((t) => t.id === pd.contract.teamId);
  return { name: pd.name, mate: mate ? mate.name : '팀메이트', rival: rival ? rival.name : '라이벌', team: team ? team.name : '' };
}

/**
 * 효과를 내 드라이버에 적용한다. eff: { trust, rep, money, tp, xp, injury: [레이스 수, 능력치 감소] }
 * 신뢰도 0~100, 평판은 0·100 가까이에서 줄어든다, 지갑·훈련 포인트는 0 아래로 내려가지 않는다.
 * 돌려주는 값: 실제로 바뀐 양 { trust, rep, money, tp, xp, injury: [레이스, 감소] | null }
 */
export function applyEffect(world, save, eff = {}) {
  const pd = save.playerDriver;
  const out = { trust: 0, rep: 0, money: 0, tp: 0, xp: 0, injury: null };
  if (eff.trust) {
    const step = Math.sign(eff.trust) * Math.round(Math.abs(eff.trust)); // 신뢰도는 정수 (±0.5는 ±1로)
    const next = Math.max(0, Math.min(100, pd.trust + step));
    out.trust = next - pd.trust;
    pd.trust = next;
  }
  if (eff.rep) {
    const before = pd.reputation;
    pd.reputation = changeReputation(world, pd.reputation, eff.rep);
    out.rep = round1(pd.reputation - before);
  }
  if (eff.money) {
    const next = Math.max(0, Math.round((pd.money + eff.money) * 1000) / 1000);
    out.money = Math.round((next - pd.money) * 1000) / 1000;
    pd.money = next;
  }
  if (eff.xp) {
    const per = world.driverMode.growth.xpPerTrainingPoint;
    const before = Math.floor(pd.xp / per);
    pd.xp += eff.xp;
    out.xp = eff.xp;
    const gained = Math.floor(pd.xp / per) - before;
    if (gained) {
      pd.trainingPoints += gained;
      out.tp += gained;
    }
  }
  if (eff.tp) {
    const next = Math.max(0, pd.trainingPoints + eff.tp);
    out.tp += next - pd.trainingPoints;
    pd.trainingPoints = next;
  }
  if (eff.injury) {
    const [left, pen] = eff.injury;
    // 이미 다쳤으면 더 긴 쪽, 더 큰 쪽으로
    const now = pd.injury || { left: 0, pen: 0 };
    pd.injury = { left: Math.max(now.left, left), pen: Math.max(now.pen, pen) };
    out.injury = [pd.injury.left, pd.injury.pen];
    syncPlayerDriver(save);
  }
  return out;
}

// ---------- 인터뷰 ----------

/**
 * 레이스 전 인터뷰 (중요한 레이스에서만): 라이벌(없으면 팀메이트)을 이길 수 있냐는 질문.
 * 답을 고르면 레이스가 끝난 뒤 약속을 지켰는지에 따라 효과가 정해진다 (settlePromise).
 * world: 세이브에 맞춘 세계. 돌려주는 값: { question, target: { kind, id, name }, answers: [{ id, text, hint }] } | null
 */
export function preRaceInterview(world, save) {
  const cfg = world.driverMode.interview.pre;
  const pd = save.playerDriver;
  const mateId = teammateId(world, save);
  const kind = pd.rival ? 'rival' : mateId ? 'mate' : null;
  if (!kind) return null;
  const id = kind === 'rival' ? pd.rival : mateId;
  const d = world.drivers.find((x) => x.id === id);
  if (!d) return null;
  const names = { ...namesOf(world, save), target: d.name };
  return {
    question: fill(cfg.question[kind], names),
    target: { kind, id, name: d.name },
    answers: cfg.answers.map((a) => ({ id: a.id, text: fill(a.text, names), hint: fill(a.hint, names) })),
  };
}

/**
 * 레이스 전 인터뷰 약속을 정산한다 (레이스 결과를 반영한 뒤). promise: { answer, targetId }
 * 돌려주는 값: { kept, answer, targetId, effect(실제로 바뀐 양) } | null
 */
export function settlePromise(world, save, result, promise) {
  if (!promise) return null;
  const a = world.driverMode.interview.pre.answers.find((x) => x.id === promise.answer);
  if (!a) return null;
  const me = result.rows.find((r) => r.driverId === save.playerDriver.id);
  const them = result.rows.find((r) => r.driverId === promise.targetId);
  const kept = !!me && me.status === 'finished' && (!them || rankOf(me) < rankOf(them));
  return { kept, answer: a.id, targetId: promise.targetId, effect: applyEffect(world, save, kept ? a.kept : a.broken) };
}

/** 레이스 뒤 인터뷰 상황: win, podium, points, noPoints, crash, mechanical, collision */
export function postRaceSituation(world, save, result) {
  const me = result.rows.find((r) => r.driverId === save.playerDriver.id);
  if (!me || me.status === 'dsq') return 'crash';
  if (me.status === 'dnf') return me.retireReason === 'collision' ? 'collision' : me.retireReason === 'crash' ? 'crash' : 'mechanical';
  if (me.position === 1) return 'win';
  if (me.position <= 3) return 'podium';
  return pointsFor(world, me.position, me.status) > 0 ? 'points' : 'noPoints';
}

/**
 * 레이스 뒤 인터뷰 (직접 한 레이스마다): 결과에 맞는 질문 하나와 답 3개.
 * 돌려주는 값: { situation, question, answers: [{ text, effect: { trust, rep } }] }
 */
export function postRaceInterview(world, save, result) {
  const situation = postRaceSituation(world, save, result);
  const q = world.driverMode.interview.post[situation];
  const names = namesOf(world, save);
  return { situation, question: fill(q.question, names), answers: q.answers.map((a) => ({ text: fill(a.text, names), effect: { trust: a.trust || 0, rep: a.rep || 0 } })) };
}

/** 레이스 뒤 인터뷰 답을 적용한다. index: 고른 답. 돌려주는 값: 실제로 바뀐 양 */
export function answerPostRace(world, save, result, index) {
  const it = postRaceInterview(world, save, result);
  const a = it.answers[index];
  if (!a) throw new Error('없는 답이에요');
  return applyEffect(world, save, a.effect);
}

// ---------- 랜덤 이벤트·부상 ----------

/** 이벤트 조건을 만족하는지. world: 세이브에 맞춘 세계 */
function eventFits(world, save, ev) {
  const pd = save.playerDriver;
  const recent = pd.records.slice(-3);
  switch (ev.cond || 'any') {
    case 'any': return true;
    case 'rival': return !!pd.rival;
    case 'goodForm': return recent.some((r) => r.p !== null && r.p <= 3);
    case 'poorForm': return recent.length >= 3 && recent.every((r) => r.p === null || pointsFor(world, r.p, r.s) === 0);
    case 'rich': return pd.money >= world.driverMode.events.richFrom;
    case 'mateClose': {
      const mateId = teammateId(world, save);
      if (!mateId) return false;
      let mine = 0;
      let mates = 0;
      for (const c of save.results) {
        const res = expandResult(world, c);
        for (const r of res.rows) {
          if (r.driverId === pd.id) mine += pointsFor(world, r.position, r.status);
          else if (r.driverId === mateId) mates += pointsFor(world, r.position, r.status);
        }
      }
      return save.results.length >= 3 && Math.abs(mine - mates) <= world.driverMode.events.mateCloseGap;
    }
    case 'notInjured': return !pd.injury;
    default: return false;
  }
}

/**
 * 레이스가 끝난 뒤 (결과 반영 다음에) 부르는 이야기 정리: 부상 레이스 수를 하나 줄이고, 랜덤 이벤트가 생길지 정한다.
 * 이벤트는 답하지 않은 것이 있으면 새로 생기지 않고, 지난 이벤트에서 minGap라운드 안이면 생기지 않는다. 시즌 마지막 레이스 뒤에는 없다.
 * world: 세이브에 맞춘 세계. 돌려주는 값: { healed(부상이 나았으면 true), event(새 이벤트 id) | null }
 */
export function afterDriverRace(world, save) {
  const pd = save.playerDriver;
  const out = { healed: false, event: null };
  if (pd.injury) {
    pd.injury.left -= 1;
    if (pd.injury.left <= 0) {
      pd.injury = null;
      out.healed = true;
    }
    syncPlayerDriver(save);
  }
  const cfg = world.driverMode.events;
  const round = save.round; // 방금 끝난 라운드 (1부터)
  if (round >= world.circuits.length) return out;
  const last = pd.event;
  if (last && !last.done) return out;
  if (last && last.y === save.seasonYear && round - last.r < cfg.minGap) return out;
  const rng = createRng(`event:${seasonSeed(save)}:${round}`);
  if (!rng.chance(cfg.chance)) return out;
  const fits = cfg.list.filter((ev) => ev.id !== (last && last.id) && eventFits(world, save, ev));
  if (!fits.length) return out;
  const ev = rng.weightedPick(fits, fits.map((e) => e.weight || 1));
  pd.event = { id: ev.id, y: save.seasonYear, r: round, done: false };
  out.event = ev.id;
  return out;
}

/** 답하지 않은 이벤트 (화면용): { id, title, text, choices: [{ text, hint }] } | null. world: 세이브에 맞춘 세계 */
export function pendingEvent(world, save) {
  const e = save.playerDriver.event;
  if (!e || e.done) return null;
  const ev = world.driverMode.events.list.find((x) => x.id === e.id);
  if (!ev) return null;
  const names = namesOf(world, save);
  return {
    id: ev.id,
    title: fill(ev.title, names),
    text: fill(ev.text, names),
    choices: ev.choices.map((c) => ({ text: fill(c.text, names), hint: fill(c.hint || '', names), risk: c.risk ? Math.round(c.risk.chance * 100) : null })),
  };
}

/**
 * 이벤트 선택지를 고른다. 위험이 있는 선택지(risk)는 시드 난수로 성공·실패가 정해진다 (같은 세이브면 같은 결과).
 * 돌려주는 값: { ok(위험이 없거나 성공), text(결과 글), effect(실제로 바뀐 양) }
 */
export function resolveEvent(world, save, index) {
  const pd = save.playerDriver;
  const e = pd.event;
  if (!e || e.done) throw new Error('답할 이벤트가 없어요');
  const ev = world.driverMode.events.list.find((x) => x.id === e.id);
  const c = ev && ev.choices[index];
  if (!c) throw new Error('없는 선택지예요');
  let ok = true;
  let eff = c;
  let text = c.result || '';
  if (c.risk) {
    const rng = createRng(`eventpick:${seasonSeed(save)}:${e.r}:${index}`);
    ok = !rng.chance(c.risk.chance);
    if (!ok) {
      eff = c.risk.fail;
      text = c.risk.result || text;
    }
  }
  const effect = applyEffect(world, save, eff);
  e.done = true;
  return { ok, text: fill(text, namesOf(world, save)), effect };
}

