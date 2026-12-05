// 임시 화면: 데이터가 제대로 읽히는지 팀 목록 표로 보여준다. (2단계에서 팀 선택 화면으로 바뀐다)

const TIER_LABEL = { strong: '강팀', midfield: '중위권', backmarker: '하위권' };
const CAR_STATS = [
  ['powerUnit', '파워유닛'],
  ['aero', '공력'],
  ['chassis', '섀시'],
  ['reliability', '신뢰성'],
];

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderCheck(result) {
  const box = el('section', 'check');
  const ok = result.errors.length === 0;
  box.classList.add(ok ? 'check-ok' : 'check-bad');
  box.append(el('h2', null, ok ? '데이터 검사 통과' : `데이터 오류 ${result.errors.length}개`));

  const s = result.summary;
  if (s) {
    const types = Object.entries(s.circuitTypes).map(([t, n]) => `${t} ${n}`).join(' · ');
    box.append(el('p', null, `팀 ${s.teams}개 · 드라이버 ${s.drivers}명 + 예비 ${s.reserves}명 · 서킷 ${s.circuits}개 (${types})`));
    if (s.lapGap) {
      box.append(el('p', null,
        `차량 성능만으로 본 랩당 차이(가장 빠른 팀 vs 가장 느린 팀): 평균 ${s.lapGap.avg.toFixed(2)}초 ` +
        `(서킷별 ${s.lapGap.min.toFixed(2)}~${s.lapGap.max.toFixed(2)}초)`));
    }
  }
  for (const [list, cls] of [[result.errors, 'error'], [result.warnings, 'warning']]) {
    if (!list.length) continue;
    const ul = el('ul', cls);
    for (const msg of list) ul.append(el('li', null, msg));
    box.append(ul);
  }
  return box;
}

function renderTeamTable(world) {
  const drivers = new Map(world.drivers.map((d) => [d.id, d]));
  const cars = new Map(world.cars.map((c) => [c.id, c]));

  const wrap = el('div', 'table-wrap');
  const table = el('table', 'team-table');
  const head = el('tr');
  for (const h of ['', '팀', '등급', '드라이버', ...CAR_STATS.map(([, label]) => label)]) head.append(el('th', null, h));
  const thead = el('thead');
  thead.append(head);
  table.append(thead);

  const body = el('tbody');
  for (const team of world.teams) {
    const row = el('tr');
    const colorCell = el('td', 'color-cell');
    const swatch = el('span', 'swatch');
    swatch.style.background = team.color;
    colorCell.append(swatch);
    row.append(colorCell);

    const nameCell = el('td', 'team-name', team.name);
    nameCell.append(el('small', null, team.boardGoal?.text ?? ''));
    row.append(nameCell);
    row.append(el('td', `tier tier-${team.tier}`, TIER_LABEL[team.tier] ?? team.tier));

    const driverCell = el('td', 'drivers');
    for (const id of team.driverIds ?? []) {
      const d = drivers.get(id);
      driverCell.append(el('div', null, d ? `${d.name} (${d.nationality}, ${d.age})` : `없음: ${id}`));
    }
    row.append(driverCell);

    const car = cars.get(team.carId) ?? {};
    for (const [key] of CAR_STATS) {
      const cell = el('td', 'stat');
      const value = car[key];
      cell.append(el('span', 'stat-num', value ?? '-'));
      const bar = el('span', 'stat-bar');
      const fill = el('span', 'stat-fill');
      fill.style.width = `${Math.max(0, Math.min(100, value ?? 0))}%`;
      fill.style.background = team.color;
      bar.append(fill);
      cell.append(bar);
      row.append(cell);
    }
    body.append(row);
  }
  table.append(body);
  wrap.append(table);
  return wrap;
}

export function renderDataPreview(root, world, result) {
  const link = el('a', 'btn btn-ghost', '레이스 엔진 테스트 →');
  link.href = 'sim-test.html';
  const toolbar = el('div', 'toolbar');
  toolbar.append(link);
  root.replaceChildren(
    el('h1', 'page-title', 'Racing Manager · 데이터 확인'),
    toolbar,
    renderCheck(result),
    renderTeamTable(world),
  );
}

export function renderLoadError(root, message) {
  const box = el('section', 'check check-bad');
  box.append(el('h2', null, '데이터를 읽지 못했어요'), el('p', null, message));
  root.replaceChildren(el('h1', 'page-title', 'Racing Manager'), box);
}
