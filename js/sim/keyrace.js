// 중요한 레이스 고르기 (5단계-29): 시즌 24라운드를 다 직접 하면 길어서, 중요한 그랑프리(개막전, 최종전, 챔피언 싸움,
// 순위 싸움, 팀메이트 대결, 비 예보 …)만 직접 하고 나머지는 자동 진행한다. 시즌당 balance.keyRaces.min~max개.
// 화면(DOM)을 건드리지 않는다. 난수는 쓰지 않는다 (같은 세이브면 언제나 같은 결과).
//
// 지난 라운드가 중요했는지는 세이브의 결과(save.results)로 그때 순위를 다시 계산해서 알아낸다.
// 그래서 세이브에 따로 적어 둘 것이 없다 (직접 했는지 자동이었는지와도 상관없다).

import { computeStandings, expandResult, pointsFor, weekendSeed, seasonSeed } from './season.js';
import { weatherForecast } from './weather.js';

/** 이유 → 화면 글 */
export const KEY_REASON_TEXT = {
  opener: '개막전',
  finale: '최종전',
  decider: '챔피언 결정전',
  title: '챔피언 싸움',
  battle: '순위 싸움',
  teamBattle: '컨스트럭터 순위 싸움',
  mate: '팀메이트 대결',
  rival: '라이벌 대결',
  rain: '비 예보',
  street: '시가지 서킷',
  rhythm: '오랜만의 직접 레이스',
  closing: '시즌 막바지',
};

/** 라운드 r(0부터)을 치르기 전 순위 */
function standingsBefore(world, save, r, cache) {
  if (!cache.has(r)) cache.set(r, computeStandings(world, save.results.slice(0, r).map((c) => expandResult(world, c))));
  return cache.get(r);
}

/** 내 드라이버(드라이버 모드) 또는 내 팀 드라이버들(감독 모드) */
function myDriverIds(world, save) {
  if (save.mode === 'driver' && save.playerDriver) return [save.playerDriver.id];
  return save.teams[save.playerTeamId] ? save.teams[save.playerTeamId].driverIds : [];
}

function myTeamId(save) {
  return save.mode === 'driver' && save.playerDriver ? save.playerDriver.contract.teamId : save.playerTeamId;
}

/**
 * 라운드 r(0부터)의 흥미 점수와 이유 (순위·날씨·서킷만 보고, 개수 맞추기는 하지 않는다)
 * 돌려주는 값: { score, reasons: [{ id, detail }] }
 */
function interest(world, save, r, cache) {
  const k = world.balance.keyRaces;
  const total = world.circuits.length;
  const circuit = world.circuits[r];
  const st = standingsBefore(world, save, r, cache);
  const reasons = [];
  let score = 0;
  const add = (id, s, detail = null) => { score += s; reasons.push({ id, detail }); };
  const left = total - r; // 이번 라운드 포함 남은 레이스
  const maxPer = pointsFor(world, 1, 'finished');
  const raced = r > 0;

  if (raced) {
    // 드라이버 순위: 내 드라이버 중 가장 앞선 한 명
    const ids = myDriverIds(world, save);
    const rows = st.drivers.map((d, i) => ({ ...d, pos: i + 1 }));
    const mine = rows.filter((d) => ids.includes(d.driverId)).sort((a, b) => a.pos - b.pos)[0];
    if (mine) {
      const leader = rows[0];
      const gap = leader.points - mine.points;
      if (gap <= maxPer * left && mine.points > 0) {
        if (left <= k.deciderRounds) add('decider', k.score.decider);
        else if (mine.pos <= 3 && gap <= k.titleGap) add('title', k.score.title, mine.pos === 1 ? '선두' : `선두와 ${gap}점`);
      }
      if (!reasons.length && mine.pos <= k.battleTop) {
        const ahead = rows[mine.pos - 2];
        const behind = rows[mine.pos];
        if (ahead && ahead.points - mine.points <= k.battleGap) add('battle', k.score.battle, `${mine.pos - 1}위와 ${ahead.points - mine.points}점`);
        else if (behind && mine.points - behind.points <= k.battleGap) add('battle', k.score.battle, `${mine.pos + 1}위와 ${mine.points - behind.points}점`);
      }
      // 드라이버 모드: 팀메이트와 포인트가 비슷하면
      if (save.mode === 'driver') {
        const team = world.teams.find((t) => t.id === myTeamId(save));
        const mateId = team ? team.driverIds.find((id) => id !== mine.driverId) : null;
        const mate = mateId ? rows.find((d) => d.driverId === mateId) : null;
        if (mate && (mine.points > 0 || mate.points > 0) && Math.abs(mate.points - mine.points) <= k.mateGap) add('mate', k.score.mate, mate.points > mine.points ? `${mate.points - mine.points}점 뒤` : mate.points < mine.points ? `${mine.points - mate.points}점 앞` : '동점');
        // 라이벌과 포인트가 비슷하면 (5단계-30)
        const rivalId = save.playerDriver.rival;
        const rival = rivalId ? rows.find((d) => d.driverId === rivalId) : null;
        const gapR = rival ? rival.points - mine.points : 0;
        if (rival && (mine.points > 0 || rival.points > 0) && Math.abs(gapR) <= world.driverMode.rival.keyGap) add('rival', k.score.rival, gapR > 0 ? `${gapR}점 뒤` : gapR < 0 ? `${-gapR}점 앞` : '동점');
      }
    }
    // 감독 모드: 컨스트럭터 바로 앞·뒤 팀과 포인트가 비슷하면
    if (save.mode !== 'driver') {
      const ci = st.constructors.findIndex((c) => c.teamId === myTeamId(save));
      if (ci >= 0) {
        const me = st.constructors[ci];
        const near = [st.constructors[ci - 1], st.constructors[ci + 1]].filter(Boolean).find((c) => Math.abs(c.points - me.points) <= k.teamGap);
        if (near) add('teamBattle', k.score.teamBattle, `${ci + 1}위 · 앞뒤 팀과 ${Math.abs(near.points - me.points)}점`);
      }
    }
  }
  const fc = weatherForecast(world, circuit.id, weekendSeed(seasonSeed(save), r + 1));
  if (fc.sky === 'rain') add('rain', k.score.rain, `${Math.round(fc.chance * 100)}%`);
  if (circuit.type === '시가지') add('street', k.score.street);
  return { score, reasons };
}

/**
 * 라운드 r(0부터)이 중요한 레이스인지. 개막전·최종전은 늘 중요하고, 그 사이는 흥미 점수와 남은 개수로 고른다:
 * - 남은 자리가 없으면 중요하지 않음 (시즌당 max개까지) / 남은 자리가 남은 라운드 수만큼이면 모두 중요 (min개 보장)
 * - 챔피언 결정전은 늘 중요
 * - 지난 중요 레이스에서 minGap라운드 안이면 중요하지 않음 (몰리지 않게)
 * - 시즌 일정(target개를 고르게)보다 1개 넘게 앞서지 않았으면 점수 strongScore 이상은 중요, 일정보다 뒤처졌으면 점수 1 이상도 중요
 * - maxGap라운드 넘게 중요 레이스가 없으면 점수가 없어도 중요 ('rhythm')
 * 돌려주는 값: { key, reasons: [{ id, detail }], score }
 */
function decide(world, save, r, cache, memo) {
  if (memo.has(r)) return memo.get(r);
  const k = world.balance.keyRaces;
  const total = world.circuits.length;
  let out;
  if (r === 0) out = { key: true, reasons: [{ id: 'opener', detail: null }], score: 0 };
  else if (r === total - 1) out = { key: true, reasons: [{ id: 'finale', detail: null }, ...interest(world, save, r, cache).reasons], score: 0 };
  else {
    let used = 0;
    let last = 0;
    for (let i = 0; i < r; i++) if (decide(world, save, i, cache, memo).key) { used++; last = i; }
    const roundsLeft = total - 1 - r; // 이번 포함, 최종전 빼고
    const minNeed = k.min - used - 1;
    const it = interest(world, save, r, cache);
    const gap = r - last;
    // 시즌 일정에 맞춘 속도: 이 라운드 전까지 있어야 할 중요 레이스 수 (개막전 포함). 앞서 있으면 덜 고른다
    const pace = 1 + ((k.target - 2) * r) / (total - 1);
    const ahead = used - pace;
    let key = false;
    let reasons = it.reasons;
    const decider = it.reasons.some((x) => x.id === 'decider');
    if (k.max - used - 1 <= 0) key = false;
    else if (minNeed >= roundsLeft) { key = true; if (!reasons.length) reasons = [{ id: 'closing', detail: null }]; }
    else if (decider) key = true;
    else if (gap <= k.minGap) key = false;
    else if (it.score >= k.strongScore && ahead < 1) key = true;
    else if (it.score >= 1 && ahead < 0) key = true;
    else if (gap > k.maxGap) { key = true; reasons = [...reasons, { id: 'rhythm', detail: null }]; }
    out = { key, reasons, score: it.score };
  }
  memo.set(r, out);
  return out;
}

/**
 * 시즌 전체의 중요한 레이스 계획: 지난 라운드는 실제 결과로, 이번 라운드까지 정해진다 (앞으로는 순위에 따라 바뀐다)
 * 돌려주는 값: { rounds: [{ round(1부터), key, reasons }] (지난 라운드 + 다음 라운드), keyCount: 지금까지·다음 포함 중요 레이스 수 }
 */
export function keyRaceStatus(world, save) {
  const cache = new Map();
  const memo = new Map();
  const total = world.circuits.length;
  const upto = Math.min(save.round, total - 1);
  const rounds = [];
  for (let r = 0; r <= upto; r++) rounds.push({ round: r + 1, ...decide(world, save, r, cache, memo) });
  return { rounds, keyCount: rounds.filter((x) => x.key).length };
}

/** 다음 라운드(save.round)가 중요한 레이스인지. 시즌이 끝났으면 null */
export function nextKeyRace(world, save) {
  if (save.round >= world.circuits.length) return null;
  const st = keyRaceStatus(world, save);
  return st.rounds[st.rounds.length - 1];
}
