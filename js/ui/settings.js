// 설정 화면: 세이브 코드 복사·불러오기, 게임 초기화
import { el, box, button, confirmDialog } from './dom.js';
import { saveCodeExport, saveCodeImport } from './save-code.js';

export function renderSettings(ctx) {
  const root = el('div', 'screen');
  root.appendChild(el('h1', 'screen-title', '설정'));

  if (!ctx.storageOk) {
    root.appendChild(el('p', 'warning-text', '이 브라우저에서는 자동 저장이 안 돼요(사생활 보호 모드 등). 세이브 코드로 꼭 백업해 주세요.'));
  }

  root.appendChild(saveCodeExport(ctx.save));
  root.appendChild(saveCodeImport(ctx.world, async (save) => {
    const ok = await confirmDialog({
      title: '이 세이브로 바꿀까요?',
      message: '지금 진행 중인 게임은 붙여넣은 세이브로 바뀌어요. 필요하면 먼저 위의 세이브 코드를 복사해 두세요.',
      confirmLabel: '불러오기',
    });
    if (ok) ctx.loadFromCode(save);
  }));

  const reset = box(
    'panel panel-danger',
    el('h2', 'panel-title', '게임 초기화'),
    el('p', 'hint', '저장된 게임을 지우고 타이틀 화면으로 돌아가요. 되돌릴 수 없어요.'),
    box('row', button('게임 초기화', async () => {
      const ok = await confirmDialog({
        title: '정말 초기화할까요?',
        message: '저장된 게임이 완전히 지워져요. 세이브 코드를 복사해 두지 않았다면 되살릴 수 없어요.',
        confirmLabel: '지우고 초기화',
        danger: true,
      });
      if (ok) ctx.resetGame();
    }, 'danger')),
  );
  root.appendChild(reset);

  // 테스트 모드 스위치
  const sw = el('button', 'switch');
  sw.type = 'button';
  sw.setAttribute('role', 'switch');
  sw.appendChild(el('span', 'switch-knob'));
  const swText = el('span', 'switch-text');
  const paint = () => {
    const on = !!ctx.settings.testMode;
    sw.setAttribute('aria-checked', on ? 'true' : 'false');
    sw.classList.toggle('switch-on', on);
    swText.textContent = on ? '켜짐' : '꺼짐';
  };
  sw.addEventListener('click', () => { ctx.setTestMode(!ctx.settings.testMode); paint(); });
  sw.setAttribute('aria-label', '테스트 모드');
  paint();
  root.appendChild(box(
    'panel',
    el('h2', 'panel-title', '테스트 모드'),
    el('p', 'hint', '켜면 홈에 "다음 레이스 자동 진행" 버튼이 생겨요. 추천 전략으로 레이스를 바로 끝내요. 시즌을 빨리 끝까지 돌려 볼 때 쓰세요.'),
    box('row', sw, swText),
  ));

  const links = box('row', button('타이틀 화면으로', () => ctx.go('title'), 'ghost'));
  const test = el('a', 'btn btn-ghost', '레이스 엔진 테스트');
  test.href = 'sim-test.html';
  links.appendChild(test);
  root.appendChild(links);
  return root;
}
