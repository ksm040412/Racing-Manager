// 여러 화면에서 같이 쓰는 작은 표시 조각 (팀 색 점, 타이어 동그라미)
import { el, button } from './dom.js';
import { nextKeyRace, keyRaceStatus, KEY_REASON_TEXT } from '../sim/keyrace.js';

/** 팀 색 점 + 이름 */
export function teamTag(team, text) {
  const span = el('span', 'team-tag');
  const dot = el('span', 'dot');
  dot.style.background = team.color;
  span.appendChild(dot);
  span.appendChild(document.createTextNode(text === undefined ? team.name : text));
  return span;
}

/** 타이어 동그라미 (S / M / H) */
export function tyreTag(world, id) {
  const t = world.tyres.compounds[id];
  const span = el('span', 'tyre', t ? t.short : '?');
  if (t) {
    span.style.borderColor = t.color;
    span.style.color = t.color;
    span.title = t.name;
  }
  return span;
}

/**
 * 레이스 결과 위쪽 시상대 (1~3위): 팀 색 띠 + 이름 + 팀 + 기록 (5단계-23)
 * rows: raceSummary rows (points 포함), nameOf(driverId), teamOf(teamId)
 */
export function podiumStrip(rows, nameOf, teamOf, timeText) {
  const top = rows.filter((r) => r.status === 'finished').slice(0, 3);
  const node = el('div', 'podium');
  const order = top.length === 3 ? [top[1], top[0], top[2]] : top; // 가운데가 우승
  for (const r of order) {
    const t = teamOf(r.teamId);
    const card = el('div', `podium-step podium-p${r.position}`);
    card.style.setProperty('--tc', t.color);
    card.append(
      el('span', 'podium-pos', `${r.position}`),
      el('span', 'podium-name', nameOf(r.driverId)),
      el('span', 'podium-team', t.name),
      el('span', 'podium-time', r.position === 1 ? timeText(r.totalTime) : `+${r.gap.toFixed(1)}초`),
    );
    node.appendChild(card);
  }
  return node;
}

/**
 * 레이스 결과 목록: 한 줄 카드 (5단계-23). 좁은 화면에서도 옆으로 밀리지 않게 표 대신
 *   [순위] [팀 색] 이름 · 팀          간격
 *              출발 4 ▲3 · S→M 피트 1 · 최고 1:22.4     +12점
 * opts: { world, nameOf, teamOf, timeText, mine(row) → 'me' | 'mate' | 'team' | null, fastestId, retireText(row) }
 */
export function resultRows(rows, opts) {
  const list = el('ol', 'res-list');
  for (const r of rows) {
    const t = opts.teamOf(r.teamId);
    const kind = opts.mine ? opts.mine(r) : null;
    const li = el('li', `res-row${kind ? ` res-${kind}` : ''}${r.status !== 'finished' ? ' res-out' : ''}`);
    li.style.setProperty('--tc', t.color);
    const finished = r.status === 'finished';
    const pos = el('span', 'res-pos', finished ? String(r.position) : r.status === 'dsq' ? '실격' : 'DNF');
    const main = el('div', 'res-main');
    const name = el('div', 'res-name');
    name.append(el('strong', null, opts.nameOf(r.driverId)), el('span', 'res-team', t.name));
    const info = el('div', 'res-info');
    const move = finished ? r.gridPosition - r.position : 0;
    info.append(el('span', null, `출발 ${r.gridPosition}`));
    if (move) info.append(el('span', move > 0 ? 'move-up' : 'move-down', move > 0 ? ` ▲${move}` : ` ▼${-move}`));
    const tyres = el('span', 'res-tyres');
    (r.compoundsUsed || []).forEach((c) => tyres.appendChild(tyreTag(opts.world, c)));
    const stops = Array.isArray(r.pitStops) ? r.pitStops.length : r.pitStops;
    info.append(el('span', 'res-sep', '·'), tyres, el('span', null, ` 피트 ${stops}`));
    if (r.bestLap) {
      info.append(el('span', 'res-sep', '·'), el('span', opts.fastestId === r.driverId ? 'fastest' : null, `최고 ${opts.timeText(r.bestLap.time)}`));
    }
    if (r.penalty) info.append(el('span', 'res-sep', '·'), el('span', 'res-pen', `⚠ ${r.penalty}초 페널티`));
    main.append(name, info);
    let gap = '';
    if (finished) gap = r.position === 1 ? opts.timeText(r.totalTime) : `+${r.gap.toFixed(1)}초`;
    else if (r.status === 'dnf') gap = opts.retireText ? opts.retireText(r) : `${r.retiredLap}랩`;
    else gap = '규정 위반';
    const side = el('div', 'res-side');
    side.append(el('span', `res-gap${finished ? '' : ' status-bad'}`, gap));
    if (typeof r.points === 'number') side.append(el('span', `res-pts${r.points ? '' : ' res-pts-zero'}`, r.points ? `+${r.points}점` : '0점'));
    li.append(pos, main, side);
    list.appendChild(li);
  }
  return list;
}

/**
 * 다음 레이스 버튼들 (5단계-29, 감독·드라이버 모드 홈): "중요한 레이스만 직접 하기"가 켜져 있으면
 * 중요한 레이스는 ⭐ 표시 + 직접 하기, 중요하지 않은 레이스는 "다음 중요한 레이스까지 자동 진행"(주 버튼) + "이 레이스 직접 하기".
 * going: 이미 이 라운드 주말을 시작했으면 직접 하기만. 돌려주는 값: 노드 목록
 */
export function keyRaceButtons(ctx, going, startLabel, onStart, cls, opts = {}) {
  const k = ctx.settings && ctx.settings.keyRacesOnly ? nextKeyRace(ctx.world, ctx.save) : null;
  const start = (label, kind) => {
    const b = button(label, onStart, kind);
    b.classList.add(cls);
    return b;
  };
  if (!k || going) return [start(startLabel, 'primary')];
  const why = k.reasons.map((r) => `${KEY_REASON_TEXT[r.id] || r.id}${r.detail ? ` (${r.detail})` : ''}`).join(' · ');
  const st = keyRaceStatus(ctx.world, ctx.save);
  const past = st.rounds.slice(0, -1).filter((x) => x.key).length;
  const kr = ctx.world.balance.keyRaces;
  const count = el('p', 'hint key-count', `중요한 레이스는 시즌당 ${kr.min}~${kr.max}개예요 (지난 라운드 중 ${past}개). 설정에서 끄면 모든 레이스를 직접 해요.`);
  // opts.compact (드라이버 홈, 5단계-35): 중요한 레이스 표시는 화면이 칩으로 따로 보여 주고, 설명 문장은 뺀다
  if (k.key) return opts.compact ? [start(startLabel, 'primary')] : [el('p', 'key-badge', `⭐ 중요한 레이스 · ${why}`), start(startLabel, 'primary'), count];
  const auto = button('다음 중요한 레이스까지 자동 진행 →', () => ctx.autoUntilKey(), 'primary');
  auto.classList.add(cls);
  if (opts.compact) return [auto, start('이 레이스 직접 하기', 'ghost')];
  return [
    el('p', 'key-badge key-skip', '중요하지 않은 레이스예요. 팀 지시대로 자동 진행할 수 있어요.'),
    auto,
    start('이 레이스 직접 하기', 'ghost'),
    count,
  ];
}

export function teamCarImage(team) {
  const image = el('img', 'team-car-image');
  image.alt = team.name + ' 레이스카';
  image.decoding = 'async';
  image.addEventListener('error', () => image.remove());
  image.src = 'assets/cars/' + encodeURIComponent(team.id) + '.webp';
  return image;
}
