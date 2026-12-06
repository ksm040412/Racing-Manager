// 화면을 그릴 때 쓰는 작은 도우미. 오래된 브라우저에서도 동작하는 방법만 쓴다.

/** 요소 만들기: el('p', 'hint', '글자') */
export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** 안의 내용을 모두 지우고 새로 넣기 (replaceChildren 대신) */
export function setChildren(parent, ...children) {
  while (parent.firstChild) parent.removeChild(parent.firstChild);
  for (const child of children) if (child) parent.appendChild(child);
}

/** 화면에 오류 문구 보여주기 */
export function showError(parent, message) {
  setChildren(parent, el('p', 'error-text', message));
}

/** 버튼 만들기. kind: 'primary' | 'ghost' | 'danger' */
export function button(label, onClick, kind = 'primary') {
  const b = el('button', `btn btn-${kind}`, label);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

/** 여러 요소를 한 상자에 담기 */
export function box(className, ...children) {
  const node = el('div', className);
  for (const child of children) if (child) node.appendChild(child);
  return node;
}

/** 화면 아래에 잠깐 떴다 사라지는 알림 */
export function toast(message) {
  const old = document.querySelector('.toast');
  if (old) old.remove();
  const t = el('div', 'toast', message);
  t.setAttribute('role', 'status');
  document.body.appendChild(t);
  setTimeout(() => t.classList.add('toast-hide'), 1800);
  setTimeout(() => t.remove(), 2300);
}

/**
 * 화면 안의 확인 창 (브라우저 기본 팝업 대신).
 * 돌려주는 값: 확인을 누르면 true, 취소면 false (Promise)
 */
export function confirmDialog({ title, message, confirmLabel = '확인', cancelLabel = '취소', danger = false, extra = null }) {
  return new Promise((resolve) => {
    const overlay = el('div', 'overlay');
    const dialog = el('div', 'dialog');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    const before = document.activeElement; // 닫은 뒤 원래 누르던 버튼으로 돌아간다
    const close = (answer) => {
      document.removeEventListener('keydown', onKey, true);
      overlay.remove();
      if (before && typeof before.focus === 'function' && document.body.contains(before)) before.focus();
      resolve(answer);
    };
    // 키보드: Esc는 취소, 탭 키는 창 안의 버튼만 돈다
    const onKey = (e) => {
      if (e.key === 'Escape' || e.key === 'Esc') {
        e.preventDefault();
        close(false);
      } else if (e.key === 'Tab') {
        const items = dialog.querySelectorAll('button, input');
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey, true);
    if (title) {
      const h = el('h2', 'dialog-title', title);
      h.id = `dialog-title-${Date.now()}`;
      dialog.setAttribute('aria-labelledby', h.id);
      dialog.appendChild(h);
    }
    if (message) dialog.appendChild(el('p', 'dialog-message', message));
    if (extra) dialog.appendChild(extra); // 추가 선택지 (예: 체크 상자). 결과는 부른 쪽에서 extra를 읽는다
    const actions = box(
      'dialog-actions',
      button(cancelLabel, () => close(false), 'ghost'),
      button(confirmLabel, () => close(true), danger ? 'danger' : 'primary'),
    );
    dialog.appendChild(actions);
    overlay.appendChild(dialog);
    // 바깥 어두운 곳을 누르면 취소
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close(false);
    });
    document.body.appendChild(overlay);
    actions.lastChild.focus();
  });
}
