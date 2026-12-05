// 홈(대시보드) — 지금은 임시 화면. 2단계-2에서 다음 레이스, 순위 등을 채운다.
import { el, box } from './dom.js';
import { teamView } from './format.js';

export function renderHome(ctx) {
  const team = teamView(ctx.world, ctx.save, ctx.save.playerTeamId);
  const nextCircuit = ctx.world.circuits[ctx.save.round];
  const hero = box(
    'hero',
    el('p', 'hero-label', '내 팀'),
    el('h1', 'hero-title', team.name),
    el('p', 'hero-sub', team.drivers.map((d) => d.name).join(' · ')),
  );
  hero.style.setProperty('--team', team.color);
  const next = nextCircuit
    ? box('panel', el('h2', 'panel-title', `다음 레이스 · 라운드 ${ctx.save.round + 1}/${ctx.world.circuits.length}`), el('p', null, nextCircuit.name))
    : box('panel', el('h2', 'panel-title', '시즌 종료'));
  return box('screen', hero, next, el('p', 'hint', '홈 화면은 다음 작업(2단계-2)에서 채워져요.'));
}
