// 게임 시작과 화면 전환을 담당한다.
// 지금(1단계)은 데이터를 불러와 검사하고, 임시 팀 목록 표를 보여준다.
import { loadWorld, validateWorld } from './data.js';
import { renderDataPreview, renderLoadError } from './ui/team-table.js';

const root = document.getElementById('app');

try {
  const world = await loadWorld();
  renderDataPreview(root, world, validateWorld(world));
} catch (err) {
  renderLoadError(root, err.message);
}
