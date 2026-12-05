// 여러 화면에서 같이 쓰는 작은 표시 조각 (팀 색 점, 타이어 동그라미)
import { el } from './dom.js';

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
