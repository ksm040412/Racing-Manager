// 설정 화면: 세이브 코드 복사·불러오기, 이름 편집기, 게임 초기화
import { el, box, button, confirmDialog } from './dom.js';
import { saveCodeExport, saveCodeImport } from './save-code.js';
import { isStandalone, getAppVersion } from '../pwa.js';
import { nameEditor } from './name-editor.js';

export function renderSettings(ctx) {
  const root = el('div', 'screen');
  root.appendChild(el('h1', 'screen-title', '설정'));

  if (!ctx.storageOk) {
    root.appendChild(el('p', 'warning-text', '이 브라우저에서는 자동 저장이 안 돼요(사생활 보호 모드 등). 세이브 코드로 꼭 백업해 주세요.'));
  }

  root.appendChild(saveCodeExport(ctx.save));
  root.appendChild(installGuide());
  root.appendChild(saveCodeImport(ctx.baseWorld, async (save) => {
    const ok = await confirmDialog({
      title: '이 세이브로 바꿀까요?',
      message: '지금 진행 중인 게임은 붙여넣은 세이브로 바뀌어요. 필요하면 먼저 위의 세이브 코드를 복사해 두세요.',
      confirmLabel: '불러오기',
    });
    if (ok) ctx.loadFromCode(save);
  }));

  root.appendChild(nameEditor(ctx));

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

  // 스타트 신호 미니게임 스위치
  const lightsSw = el('button', 'switch');
  lightsSw.type = 'button';
  lightsSw.setAttribute('role', 'switch');
  lightsSw.setAttribute('aria-label', '스타트 신호 미니게임');
  lightsSw.appendChild(el('span', 'switch-knob'));
  const lightsText = el('span', 'switch-text');
  const paintLights = () => {
    const on = ctx.settings.startGame !== false;
    lightsSw.setAttribute('aria-checked', on ? 'true' : 'false');
    lightsSw.classList.toggle('switch-on', on);
    lightsText.textContent = on ? '켜짐' : '꺼짐';
  };
  lightsSw.addEventListener('click', () => { ctx.setStartGame(ctx.settings.startGame === false); paintLights(); });
  paintLights();
  root.appendChild(box(
    'panel',
    el('h2', 'panel-title', '스타트 신호 미니게임'),
    el('p', 'hint', '켜면 레이스 출발 때 빨간 신호 5개가 꺼지는 순간 화면을 눌러요. 빨리 누르면 첫 랩에서 조금(최대 0.3초) 이득, 늦으면 손해, 너무 일찍 누르면 부정 출발(5초 손해)이에요. 끄면 예전처럼 자동으로 출발해요.'),
    box('row', lightsSw, lightsText),
  ));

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

/** 아이패드 홈 화면에 앱으로 설치하는 방법 */
function installGuide() {
  const panel = box('panel install-guide');
  panel.appendChild(el('h2', 'panel-title', '아이패드에 앱으로 설치하기'));
  if (isStandalone()) {
    panel.appendChild(el('p', 'ok-text', '✓ 지금 홈 화면 앱으로 실행 중이에요. 인터넷이 없어도 열려요.'));
  }
  panel.appendChild(el('p', 'warning-text', '⚠ 앱으로 설치하기 전에 세이브 코드를 먼저 복사해 두세요. 홈 화면 앱은 사파리와 저장 공간이 달라서, 설치한 앱에서는 진행 상황이 안 보일 수 있어요.'));
  const steps = el('ol', 'install-steps');
  [
    '위의 "복사" 버튼으로 세이브 코드를 복사해 메모 앱 등에 붙여 둬요',
    '사파리에서 공유 버튼(네모에 위쪽 화살표)을 누르고 "홈 화면에 추가"를 눌러요',
    '홈 화면의 RM 아이콘으로 게임을 열고, 설정 → "세이브 코드로 불러오기"에 붙여넣어요',
  ].forEach((text) => steps.appendChild(el('li', null, text)));
  panel.appendChild(steps);
  const version = el('p', 'hint', '');
  panel.appendChild(version);
  getAppVersion().then((v) => {
    version.textContent = v ? `기기에 저장된 게임 버전: ${v} (인터넷 없이 실행 가능)` : '';
  });
  return panel;
}
