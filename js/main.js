// 게임 시작과 화면 전환을 담당한다.
// 지금(1단계)은 데이터를 불러와 검사하고, 임시 팀 목록 표를 보여준다.
import { loadWorld, validateWorld } from './data.js';
import { renderDataPreview, renderLoadError } from './ui/team-table.js';

const root = document.getElementById('app');

async function start() {
  let world;
  try {
    world = await loadWorld();
  } catch (err) {
    renderLoadError(root, err.message);
    return;
  }
  renderDataPreview(root, world, validateWorld(world));
}

start().catch((err) => renderLoadError(root, `화면을 그리다 오류가 났어요: ${err.message}`));
