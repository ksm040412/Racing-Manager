// 캘린더: 24라운드 목록. 끝난 라운드는 우승자와 내 팀 성적, 다음 라운드는 강조.
import { el, box, button } from './dom.js';
import { teamById, driverById } from './format.js';
import { teamTag } from './widgets.js';
import { expandResult, raceSummary } from '../sim/season.js';

export function renderCalendar(ctx) {
  const { world, save } = ctx;
  const root = box('screen', el('h1', 'screen-title', `${save.seasonYear} 캘린더`));
  const done = new Map(save.results.map((r) => [r.r, r]));
  const list = el('ol', 'calendar');

  world.circuits.forEach((circuit, i) => {
    const round = i + 1;
    const isNext = i === save.round;
    const compact = done.get(round);
    const item = el('li', `cal-row${compact ? ' cal-done' : ''}${isNext ? ' cal-next' : ''}${!compact && !isNext ? ' cal-future' : ''}`);

    item.appendChild(el('span', 'cal-round', `R${round}`));
    const info = box('cal-info', el('span', 'cal-name', circuit.name), el('span', 'cal-meta', `${circuit.type} · ${circuit.laps}랩`));
    item.appendChild(info);

    const side = box('cal-side');
    if (compact) {
      const result = expandResult(world, compact);
      const summary = raceSummary(world, result, save.playerTeamId);
      if (summary.winner) {
        const w = summary.winner;
        side.appendChild(box('cal-line', el('span', 'cal-label', '우승'), teamTag(teamById(world, w.teamId), driverById(world, w.driverId).name)));
      }
      const mine = summary.mine.map((row) => (row.status === 'dsq' ? '실격' : `${row.position}위`)).join(' · ');
      side.appendChild(box('cal-line', el('span', 'cal-label', '내 팀'), el('span', 'cal-mine', `${mine} (${summary.teamPoints}점)`)));
    } else if (isNext) {
      side.appendChild(el('span', 'badge-next', '다음 레이스'));
      side.appendChild(button('주말 시작', () => ctx.openWeekend(), 'primary'));
    }
    item.appendChild(side);
    list.appendChild(item);
  });

  root.appendChild(list);
  return root;
}
