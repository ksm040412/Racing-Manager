// 아직 만들지 않은 탭 화면
import { el, box } from './dom.js';

export function renderPlaceholder(title, note) {
  return () => box('screen', el('h1', 'screen-title', title), box('panel', el('p', 'hint', note)));
}
