// 세이브 코드 복사 / 붙여넣기 화면 조각 (타이틀과 설정에서 같이 쓴다)
import { el, box, button, toast } from './dom.js';
import { exportSaveCode, importSaveCode, loadHall, loadLegacy } from '../state.js';
import { isEmptyLegacy } from '../sim/legacy.js';

/** 글자를 클립보드에 복사. 최신 방법이 안 되면 예전 방법으로 */
async function copyText(text, textarea) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (err) {
    // 아래 예전 방법으로
  }
  textarea.focus();
  textarea.select();
  textarea.setSelectionRange(0, text.length);
  try {
    return document.execCommand('copy');
  } catch (err) {
    return false;
  }
}

/** 세이브 코드 보여주기 + 복사 버튼. world: 기본 데이터 (코인 기록을 읽을 때 규칙이 필요하다) */
export function saveCodeExport(save, world) {
  const hall = loadHall();
  const legacy = loadLegacy(world);
  const code = exportSaveCode(save, hall, legacy);
  const area = codeBox();
  area.readOnly = true;
  area.value = code;
  area.rows = 4;
  area.setAttribute('aria-label', '세이브 코드');
  area.addEventListener('focus', () => area.select());

  const copyBtn = button('복사', async () => {
    const ok = await copyText(code, area);
    toast(ok ? '세이브 코드를 복사했어요' : '자동 복사가 안 돼요. 글자를 길게 눌러 전체 선택 후 복사해 주세요');
  });

  return box(
    'panel',
    el('h2', 'panel-title', '세이브 코드 복사'),
    el('p', 'hint', `이 코드를 다른 기기에 붙여넣으면 지금 진행 상황 그대로 이어서 할 수 있어요.${hall.length ? ` 명예의 전당(${hall.length}명)${isEmptyLegacy(legacy) ? '' : '과 코인'}도 함께 들어가요.` : ''} 메모 앱이나 카톡 나에게 보내기에 저장해 두면 안전해요.`),
    area,
    box('row', copyBtn, el('span', 'hint', `${code.length.toLocaleString()}자`)),
  );
}

/**
 * 세이브 코드 붙여넣기 칸.
 * onLoaded(save)는 코드가 올바를 때 불린다 (덮어쓰기 확인은 부르는 쪽에서).
 */
export function saveCodeImport(world, onLoaded) {
  const area = codeBox();
  area.rows = 4;
  area.placeholder = 'RM으로 시작하는 세이브 코드를 여기에 붙여넣으세요';
  area.setAttribute('aria-label', '세이브 코드 붙여넣기');
  area.autocapitalize = 'off';
  area.spellcheck = false;
  const message = el('p', 'error-text');
  message.hidden = true;

  const loadBtn = button('불러오기', () => {
    message.hidden = true;
    let save;
    try {
      save = importSaveCode(world, area.value);
    } catch (err) {
      message.textContent = err.message;
      message.hidden = false;
      return;
    }
    onLoaded(save);
  });

  return box(
    'panel',
    el('h2', 'panel-title', '세이브 코드로 불러오기'),
    area,
    message,
    box('row', loadBtn),
  );
}

/** 세이브 코드 칸: 자동 수정·첫 글자 대문자·맞춤법 밑줄이 코드를 바꾸지 않게 */
function codeBox() {
  const area = el('textarea', 'code-box');
  area.setAttribute('autocomplete', 'off');
  area.setAttribute('autocorrect', 'off');
  area.setAttribute('autocapitalize', 'off');
  area.spellcheck = false;
  return area;
}
