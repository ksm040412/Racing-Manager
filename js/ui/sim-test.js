// 테스트 페이지 화면: 레이스 엔진 결과를 표로 보여준다. 계산은 js/sim/ 함수만 쓴다.
import { loadWorld, validateWorld } from '../data.js';
import { simulateRace } from '../sim/race.js';
import { runBatch } from '../sim/batch.js';
import { el, setChildren, showError } from './dom.js';
import { formatTime, RETIRE_REASON, SKY } from './format.js';

const TIER_LABEL = { strong: '강팀', midfield: '중위권', backmarker: '하위권' };
const output = document.getElementById('output');
const btnOne = document.getElementById('run-one');
const btnMany = document.getElementById('run-many');

let world;
let runCount = 0;

function table(headers, rows) {
  const wrap = el('div', 'table-wrap');
  const t = el('table', 'data-table');
  const thead = el('thead');
  const hr = el('tr');
  for (const h of headers) hr.append(el('th', null, h));
  thead.append(hr);
  const tbody = el('tbody');
  for (const cells of rows) {
    const tr = el('tr');
    for (const c of cells) {
      const td = el('td');
      if (c instanceof Node) td.append(c);
      else td.textContent = c;
      tr.append(td);
    }
    tbody.append(tr);
  }
  t.append(thead, tbody);
  wrap.append(t);
  return wrap;
}

function teamTag(team) {
  const span = el('span', 'team-tag');
  const dot = el('span', 'dot');
  dot.style.background = team.color;
  span.append(dot, document.createTextNode(team.name));
  return span;
}

function tyreTag(id) {
  const t = world.tyres.compounds[id];
  const span = el('span', 'tyre', t.short);
  span.style.borderColor = t.color;
  span.style.color = t.color;
  span.title = t.name;
  return span;
}


/** 처음 열 때마다 다른 시드: 시간 + 누른 횟수 (Math.random은 쓰지 않는다) */
function newSeed() {
  runCount += 1;
  return `${Date.now().toString(36)}-${runCount}`;
}

function showOne() {
  const seed = newSeed();
  const circuit = world.circuits[0];
  const { result } = simulateRace(world, circuit.id, seed);
  const STATUS = { finished: null, dnf: '리타이어', dsq: '실격' };
  const drivers = new Map(world.drivers.map((d) => [d.id, d]));
  const teams = new Map(world.teams.map((t) => [t.id, t]));

  const rows = result.rows.map((r) => {
    const tyres = el('span', 'tyres');
    // 출발 타이어 → 피트마다 바꾼 타이어 순서대로
    [r.compoundsUsed[0], ...r.pitStops.map((p) => p.to)].forEach((c) => tyres.append(tyreTag(c)));
    return [
      r.status === 'finished' ? String(r.position) : STATUS[r.status],
      drivers.get(r.driverId).name,
      teamTag(teams.get(r.teamId)),
      String(r.gridPosition),
      r.status === 'dnf' ? `${r.retiredLap}랩 ${RETIRE_REASON[r.retireReason] || ''}`
        : r.position === 1 ? formatTime(r.totalTime) : `+${r.gap.toFixed(1)}초`,
      `${r.pitStops.length}회 (${r.pitStops.map((p) => `${p.lap}랩`).join(', ')})`,
      tyres,
      r.bestLap ? formatTime(r.bestLap.time) : '-',
    ];
  });

  const fl = result.fastestLap;
  const wx = result.weather;
  const weather = wx.wetRace ? `🌧 비 ${wx.rainLaps}랩${wx.wetStart ? ' (젖은 출발)' : ''}` : `${wx.sky === 'sunny' ? SKY.sunny.icon : SKY.cloudy.icon} 비 없음`;
  setChildren(
    output,
    el('h2', 'section-title', `${circuit.name} · ${circuit.laps}랩`),
    el('p', 'hint', `시드 ${seed} · 최고 랩: ${fl ? `${drivers.get(fl.driverId).name} ${formatTime(fl.time)} (${fl.lap}랩)` : '-'}`),
    el('p', 'hint', `예보 비 가능성 ${Math.round(wx.chance * 100)}% · ${weather} · 세이프티카 ${result.safetyCars}번 · 리타이어 ${result.rows.filter((r) => r.status === 'dnf').length}대`),
    table(['순위', '드라이버', '팀', '출발', '간격', '피트', '타이어', '최고 랩'], rows),
  );
}

function showMany() {
  const seed = newSeed();
  const started = performance.now();
  const batch = runBatch(world, 100, seed);
  const ms = Math.round(performance.now() - started);
  const teams = new Map(world.teams.map((t) => [t.id, t]));

  const rows = batch.teams.map((s) => [
    teamTag(teams.get(s.teamId)),
    TIER_LABEL[s.tier],
    String(s.wins),
    String(s.podiums),
    s.avgFinish.toFixed(1),
    String(s.dnf),
  ]);
  const tierRows = Object.entries(batch.totals).map(([tier, t]) => [TIER_LABEL[tier], String(t.wins), String(t.podiums)]);
  const x = batch.extras;

  setChildren(
    output,
    el('h2', 'section-title', '레이스 100번 결과 (24개 서킷을 돌아가며)'),
    el('p', 'hint', `시드 ${seed} · 계산 시간 ${ms}ms · 포디움은 1~3위 횟수 (한 레이스에 3자리), 평균 순위는 두 드라이버 평균`),
    table(['팀', '등급', '우승', '포디움', '평균 순위', '리타이어'], rows),
    el('h2', 'section-title', '등급별 합계'),
    table(['등급', '우승', '포디움'], tierRows),
    el('p', 'hint',
      `평균 피트 ${x.avgStops.toFixed(2)}회 · 레이스당 추월 ${x.avgOvertakes.toFixed(0)}번 · ` +
      `폴 포지션 우승 ${Math.round(x.poleWinRate * 100)}% · 1-2위 평균 간격 ${x.avgWinMargin.toFixed(1)}초 · 실격 ${x.dsq}명`),
    el('h2', 'section-title', '레이스 변수'),
    table(['항목', '100번 합계', '레이스당'], [
      ['리타이어 (고장 + 사고)', `${x.dnf}대 (고장 ${x.mechanical} · 사고 ${x.crashes})`, x.avgDnf.toFixed(2)],
      ['세이프티카', `${x.safetyCars}번 (나온 레이스 ${x.scRaces}번)`, x.avgSafetyCars.toFixed(2)],
      ['비 온 레이스', `${x.rainRaces}번 (젖은 출발 ${x.wetStarts}번)`, `${x.rainRaces}%`],
    ]),
    el('p', 'hint', '목표: 리타이어 레이스당 1~2대. 비 확률은 서킷마다 달라요(바레인·사우디 등은 거의 없음, 벨기에·영국·브라질은 높음).'),
  );
}

function guard(fn) {
  return () => {
    try {
      fn();
    } catch (err) {
      showError(output, `오류: ${err.message}`);
    }
  };
}

async function start() {
  try {
    world = await loadWorld();
  } catch (err) {
    showError(output, `데이터를 불러오지 못했어요: ${err.message}`);
    return;
  }
  const check = validateWorld(world);
  if (check.errors.length) {
    showError(output, `데이터 오류: ${check.errors.join(' / ')}`);
    return;
  }
  setChildren(output, el('p', 'hint', '버튼을 눌러 레이스를 돌려 보세요.'));
  btnOne.disabled = false;
  btnMany.disabled = false;
  btnOne.addEventListener('click', guard(showOne));
  btnMany.addEventListener('click', guard(showMany));
}

start().catch((err) => showError(output, `오류: ${err.message}`));
