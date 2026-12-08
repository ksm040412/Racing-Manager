// 설정 화면: 세이브 코드 복사·불러오기, 이름 편집기, 게임 초기화
import { el, box, button, confirmDialog } from './dom.js';
import { saveCodeExport, saveCodeImport } from './save-code.js';
import { isStandalone, getAppVersion } from '../pwa.js';
import { nameEditor } from './name-editor.js';

/** 미니게임 [설정 이름, 화면 이름, 설명] (state.js MINI_GAMES와 같은 순서) */
const MINI_GAME_INFO = [
  ['startGame', '스타트 신호 미니게임', '레이스 출발 때 빨간 신호 5개가 꺼지는 순간 눌러요. 빠르면 첫 랩 최대 0.3초 이득, 늦으면 손해, 너무 일찍 누르면 부정 출발(5초 손해).'],
  ['qualiGame', '예선 마지막 랩 미니게임', '예선 마지막 단계(Q3)를 시작할 때, 서킷 맵 위를 도는 내 차가 코너 앞 동그라미에 들어올 때 눌러요(브레이킹). 동그라미는 그 코너 차례에만 나타나요. Q3에 오른 내 드라이버 기록이 최대 0.3초 빨라지거나 0.5초 느려져요.'],
  ['qualiDrive', 'Q3 직접 달리기 (드라이버 모드)', '드라이버 모드 중요한 레이스에서 Q3에 오르면, 온보드 화면으로 한 바퀴를 직접 달려요. ◀ ▶로 차를 레이싱 라인 위에 두고, 큰 코너 몇 곳에서 막대가 선에 닿을 때 브레이크와 가속을 눌러요. 기록이 최대 0.45초 빨라지거나 0.9초 느려져요.'],
  ['pitGame', '피트스톱 미니게임', '내 차가 피트인할 때, 움직이는 표시가 초록 칸에 올 때 타이어 4개를 하나씩 눌러요. 정비 시간이 최대 0.6초 줄거나 1.6초 늘어요.'],
];

export function renderSettings(ctx) {
  const root = el('div', 'screen');
  root.appendChild(el('h1', 'screen-title', '설정'));

  if (!ctx.storageOk) {
    root.appendChild(el('p', 'warning-text', '이 브라우저에서는 자동 저장이 안 돼요(사생활 보호 모드 등). 세이브 코드로 꼭 백업해 주세요.'));
  }

  root.appendChild(saveCodeExport(ctx.save, ctx.baseWorld));
  root.appendChild(installGuide());
  root.appendChild(saveCodeImport(ctx.baseWorld, async (save) => {
    const ok = await confirmDialog({
      title: '이 세이브로 바꿀까요?',
      message: '지금 진행 중인 게임은 붙여넣은 세이브로 바뀌어요. 필요하면 먼저 위의 세이브 코드를 복사해 두세요.',
      confirmLabel: '불러오기',
    });
    if (ok) ctx.loadFromCode(save);
  }));

  // 이름 편집기는 감독 모드만 (드라이버 모드는 내 드라이버 이름이 계약·기록과 묶여 있다)
  if (ctx.save.mode !== 'driver') root.appendChild(nameEditor(ctx));

  const reset = box(
    'panel panel-danger',
    el('h2', 'panel-title', '게임 초기화'),
    el('p', 'hint', '저장된 게임을 지우고 타이틀 화면으로 돌아가요. 되돌릴 수 없어요.'),
    box('row', button('게임 초기화', async () => {
      // 명예의 전당은 따로 저장돼서 기본으로는 남는다. 같이 지울지 고른다
      const check = el('input');
      check.type = 'checkbox';
      check.id = 'reset-hall';
      const label = el('label', 'dialog-check', '');
      label.htmlFor = 'reset-hall';
      label.append(check, el('span', null, '명예의 전당과 코인도 지우기'));
      const ok = await confirmDialog({
        title: '정말 초기화할까요?',
        message: '저장된 게임이 완전히 지워져요. 세이브 코드를 복사해 두지 않았다면 되살릴 수 없어요.\n명예의 전당과 코인은 체크하지 않으면 그대로 남아요.',
        confirmLabel: '지우고 초기화',
        danger: true,
        extra: label,
      });
      if (ok) ctx.resetGame(check.checked);
    }, 'danger')),
  );
  root.appendChild(reset);

  // 미니게임 스위치 (하나씩 켜고 끈다. 끄면 예전처럼 자동 계산)
  const games = el('section', 'panel minigame-panel');
  games.appendChild(el('h2', 'panel-title', '미니게임'));
  games.appendChild(el('p', 'hint', '직접 해 보는 작은 게임이에요. 잘하면 조금 이득, 못하면 조금 손해예요. 할 때마다 "이번엔 건너뛰기"를 누를 수도 있어요. 끄면 예전처럼 자동으로 계산해요.'));
  for (const [key, name, note] of MINI_GAME_INFO) {
    const gsw = el('button', 'switch');
    gsw.type = 'button';
    gsw.setAttribute('role', 'switch');
    gsw.setAttribute('aria-label', name);
    gsw.appendChild(el('span', 'switch-knob'));
    const text = el('span', 'switch-text');
    const paintGame = () => {
      const on = ctx.settings[key] !== false;
      gsw.setAttribute('aria-checked', on ? 'true' : 'false');
      gsw.classList.toggle('switch-on', on);
      text.textContent = on ? '켜짐' : '꺼짐';
    };
    gsw.addEventListener('click', () => { ctx.setMiniGame(key, ctx.settings[key] === false); paintGame(); });
    paintGame();
    games.appendChild(box('minigame-row',
      box('minigame-info', el('p', 'minigame-name', name), el('p', 'hint', note)),
      box('row', gsw, text)));
  }
  root.appendChild(games);

  // 중요한 레이스만 직접 하기 (5단계-29)
  const ksw = el('button', 'switch');
  ksw.type = 'button';
  ksw.setAttribute('role', 'switch');
  ksw.setAttribute('aria-label', '중요한 레이스만 직접 하기');
  ksw.appendChild(el('span', 'switch-knob'));
  const kText = el('span', 'switch-text');
  const kPaint = () => {
    const on = !!ctx.settings.keyRacesOnly;
    ksw.setAttribute('aria-checked', on ? 'true' : 'false');
    ksw.classList.toggle('switch-on', on);
    kText.textContent = on ? '켜짐' : '꺼짐';
  };
  ksw.addEventListener('click', () => { ctx.setKeyRacesOnly(!ctx.settings.keyRacesOnly); kPaint(); });
  kPaint();
  root.appendChild(box(
    'panel',
    el('h2', 'panel-title', '중요한 레이스만 직접 하기'),
    el('p', 'hint', '켜면 개막전·최종전·챔피언 싸움·순위 싸움·비 예보 같은 중요한 레이스(시즌당 8~10개)만 직접 하고, 나머지는 홈의 "다음 중요한 레이스까지 자동 진행"으로 팀 지시대로 빨리 넘길 수 있어요. 자동 진행할 레이스도 "이 레이스 직접 하기"로 직접 할 수 있어요.'),
    box('row', ksw, kText),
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
    el('p', 'hint', ctx.save.mode === 'driver'
      ? '켜면 홈에 "다음 레이스 자동 진행" 버튼이 생겨요. 예선과 레이스를 팀 지시대로 바로 끝내고 결과를 보여줘요 (훈련은 직접 해요). 커리어를 빨리 돌려 볼 때 쓰세요.'
      : '켜면 홈에 "다음 레이스 자동 진행" 버튼이 생겨요. 추천 전략으로 레이스를 바로 끝내요. 시즌을 빨리 끝까지 돌려 볼 때 쓰세요.'),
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
