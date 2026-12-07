// 명예의 전당 (5단계-6): 은퇴한 드라이버들의 이름, 총점, 등급, 칭호, 시즌 수 (점수 높은 순).
// 목록은 세이브와 따로 브라우저에 저장된다 (state.js loadHall). 이 파일은 그리기만.
import { el, box, button } from './dom.js';
import { teamById } from './format.js';
import { loadHall, loadLegacy } from '../state.js';
import { legacyBalance } from '../sim/legacy.js';
import { coinBadge } from './legacy.js';

/** 등급 배지 */
export function gradeBadge(grade, cls = '') {
  return el('span', `grade-badge grade-${grade} ${cls}`.trim(), grade);
}

export function renderHallOfFame(ctx) {
  const list = loadHall();
  const tabs = ctx.current === 'driverHall';
  const root = el('div', 'screen hall');
  const header = tabs
    ? box('screen-header', el('h1', 'screen-title', '명예의 전당'))
    : box('screen-header', button('← 뒤로', () => ctx.go(ctx.save && ctx.save.mode === 'driver' && ctx.save.playerDriver.retired ? 'driverCareer' : 'title'), 'ghost'), el('h1', 'screen-title', '명예의 전당'));
  root.append(header, el('p', 'hint', '은퇴한 드라이버의 커리어 점수예요. 새 커리어를 시작하거나 게임을 초기화해도 남아 있고, 세이브 코드에도 함께 들어가요.'));
  // 코인 강화 (5단계-7): 은퇴한 드라이버가 남긴 코인
  const coins = legacyBalance(ctx.baseWorld, loadLegacy(ctx.baseWorld)).balance;
  root.appendChild(box('panel legacy-entry',
    box('legacy-boost-head', el('h2', 'panel-title', '코인'), coinBadge(coins)),
    el('p', 'hint', '은퇴한 드라이버가 남긴 코인으로 다음 드라이버를 강화해요.'),
    button('코인 강화 →', () => ctx.openAcademy(ctx.current), 'primary')));

  if (!list.length) {
    root.appendChild(box('panel', el('p', null, '아직 은퇴한 드라이버가 없어요.'), el('p', 'hint', '드라이버 모드에서 선수를 키워 은퇴하면 여기에 이름이 올라가요.')));
    return root;
  }
  const ol = el('ol', 'hall-list');
  list.forEach((e, i) => {
    const team = teamById(ctx.baseWorld, e.t);
    const li = el('li', `hall-row${i < 3 ? ' hall-top' : ''}`);
    if (team) li.style.setProperty('--team', team.color);
    const titles = [`${e.se}시즌 (${e.y1}~${e.y2})`];
    if (e.ch) titles.push(`챔피언 ${e.ch}번`);
    if (e.w) titles.push(`우승 ${e.w}번`);
    if (e.cl) titles.push(`수집품 ${e.cl}개${e.cs ? ` (세트 ${e.cs})` : ''}`);
    li.append(
      el('span', 'hall-rank', String(i + 1)),
      box('hall-info',
        box('hall-name-row', el('strong', 'hall-name', e.n), el('span', 'hall-title', e.ti)),
        el('span', 'hint', `${e.na}${team ? ` · 마지막 팀 ${team.name}` : ''} · ${titles.join(' · ')}`)),
      box('hall-score', el('span', 'hall-score-num', String(e.s)), gradeBadge(e.gr)),
    );
    ol.appendChild(li);
  });
  root.appendChild(box('panel', ol));
  return root;
}
