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
  for (const child of children) parent.appendChild(child);
}

/** 화면에 오류 문구 보여주기 */
export function showError(parent, message) {
  setChildren(parent, el('p', 'error-text', message));
}
