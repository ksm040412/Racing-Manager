// 홈 뉴스: 레이스 결과와 계약으로 짧은 기사 몇 줄을 자동으로 만든다. ("OO 팀, 3연승", "OO 재계약 합의")
// 화면(DOM)을 건드리지 않는다. 세이브를 바꾸지 않는다.

import { expandResult, computeStandings } from './season.js';

const MAX_LINES = 5;

/** 마지막 레이스부터 거꾸로 세어 같은 우승자(드라이버 또는 팀)가 몇 번 이어졌는지 */
function streak(results, key) {
  const last = results[results.length - 1];
  const winner = last.rows.find((r) => r.position === 1 && r.status === 'finished');
  if (!winner) return { id: null, n: 0 };
  let n = 0;
  for (let i = results.length - 1; i >= 0; i--) {
    const w = results[i].rows.find((r) => r.position === 1 && r.status === 'finished');
    if (!w || w[key] !== winner[key]) break;
    n += 1;
  }
  return { id: winner[key], n };
}

/**
 * 뉴스 줄 목록 (최근 것 위주, 최대 5줄). world는 세이브에 맞춘 세계.
 * 돌려주는 값: [{ text, mine: 내 팀 소식이면 true }]
 */
export function headlines(world, save) {
  const out = [];
  const add = (text, mine = false) => {
    if (out.length < MAX_LINES && !out.some((x) => x.text === text)) out.push({ text, mine });
  };
  const driver = (id) => world.drivers.find((d) => d.id === id);
  const team = (id) => world.teams.find((t) => t.id === id);
  const myId = save.playerTeamId;

  if (!save.results.length) {
    const first = world.circuits[0];
    add(`${save.seasonYear} 시즌 개막! 첫 레이스는 ${first.name}`);
    // 오프시즌 계약 소식 몇 줄
    for (const line of (save.news || []).filter((x) => /^(재계약|이적|영입)/.test(x)).slice(0, 3)) add(line);
  } else {
    const results = save.results.map((c) => expandResult(world, c));
    const last = results[results.length - 1];
    const circuit = world.circuits.find((c) => c.id === last.circuitId);
    const winner = last.rows.find((r) => r.position === 1 && r.status === 'finished');

    const ds = streak(results, 'driverId');
    const ts = streak(results, 'teamId');
    if (ds.n >= 2) add(`${driver(ds.id).name}, ${ds.n}연승!`, team(ts.id) && ts.id === myId);
    if (ts.n >= 2 && ts.n > ds.n) add(`${team(ts.id).name} 팀, ${ts.n}연승`, ts.id === myId);
    if (winner && ds.n < 2) {
      const winsBefore = results.slice(0, -1).filter((r) => r.rows.some((x) => x.position === 1 && x.status === 'finished' && x.driverId === winner.driverId)).length;
      add(winsBefore === 0
        ? `${driver(winner.driverId).name}, ${circuit ? circuit.name : ''}에서 시즌 첫 우승 (${team(winner.teamId).name})`
        : `${circuit ? circuit.name : '지난 레이스'} 우승: ${driver(winner.driverId).name} (${team(winner.teamId).name})`, winner.teamId === myId);
    }

    // 시즌 첫 포디움 (팀)
    const podiumTeams = [];
    for (const row of last.rows.filter((r) => r.status === 'finished' && r.position <= 3)) {
      if (podiumTeams.includes(row.teamId)) continue;
      podiumTeams.push(row.teamId);
      const before = results.slice(0, -1).some((r) => r.rows.some((x) => x.teamId === row.teamId && x.status === 'finished' && x.position <= 3));
      if (!before && results.length > 1) add(`${team(row.teamId).name} 팀, 시즌 첫 포디움 (${driver(row.driverId).name} ${row.position}위)`, row.teamId === myId);
    }

    // 내 팀
    const mine = last.rows.filter((r) => r.teamId === myId);
    const scored = mine.filter((r) => r.status === 'finished' && r.position <= world.season.points.length);
    const out2 = mine.filter((r) => r.status !== 'finished');
    if (scored.length === 2) add(`${team(myId).name}, 두 드라이버 모두 포인트 (${scored.map((r) => `${r.position}위`).join('·')})`, true);
    if (out2.length) add(`${team(myId).name}: ${out2.map((r) => driver(r.driverId).name).join(', ')} ${out2[0].status === 'dsq' ? '실격' : '리타이어'}`, true);

    // 챔피언십 선두
    const now = computeStandings(world, results);
    const prev = results.length > 1 ? computeStandings(world, results.slice(0, -1)) : null;
    const lead = now.drivers[0];
    const gap = lead.points - now.drivers[1].points;
    if (prev && prev.drivers[0].driverId !== lead.driverId) add(`${driver(lead.driverId).name}, 챔피언십 선두로 올라섬 (${gap}점 차)`, lead.teamId === myId);
    else add(`챔피언십 선두 ${driver(lead.driverId).name} · 2위와 ${gap}점 차`, lead.teamId === myId);
  }

  // 계약 소식 (드라이버 시장에서 합의한 다음 시즌 계약)
  for (const s of save.signings || []) {
    const d = driver(s.d);
    if (!d) continue;
    const own = save.teams[myId].driverIds.includes(s.d);
    add(own ? `${d.name} 재계약 · ${team(myId).name} · ${save.seasonYear + s.y}년까지` : `${d.name}, 다음 시즌 ${team(myId).name} 합류 합의`, true);
  }
  return out;
}
