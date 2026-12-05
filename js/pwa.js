// 앱처럼 설치하기(PWA): 서비스 워커 등록, 새 버전 알림 버튼, 설치 상태 확인.
// 게임 코드와 따로 index.html에서 불러온다. 서비스 워커를 못 쓰는 브라우저에서는 아무것도 하지 않는다.

const supported = typeof navigator !== 'undefined' && 'serviceWorker' in navigator &&
  (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1');

let reloading = false;

/** 홈 화면 앱으로 실행 중인지 (사파리 브라우저 안이면 false) */
export function isStandalone() {
  const media = window.matchMedia && window.matchMedia('(display-mode: standalone)').matches;
  return !!(media || window.navigator.standalone);
}

/** 기기에 저장된 게임 버전 (서비스 워커에게 묻는다). 모르면 null */
export function getAppVersion() {
  return new Promise((resolve) => {
    if (!supported || !navigator.serviceWorker.controller || typeof MessageChannel === 'undefined') {
      resolve(null);
      return;
    }
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve(null), 1500);
    channel.port1.onmessage = (e) => {
      clearTimeout(timer);
      resolve(e.data && e.data.version ? e.data.version : null);
    };
    navigator.serviceWorker.controller.postMessage({ type: 'GET_VERSION' }, [channel.port2]);
  });
}

/** 화면 아래 "새 버전" 버튼 */
function showUpdateButton(worker) {
  if (document.querySelector('.update-banner')) return;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'update-banner';
  btn.textContent = '새 버전이 있어요. 누르면 새로고침';
  btn.addEventListener('click', () => {
    btn.disabled = true;
    btn.textContent = '새 버전으로 바꾸는 중…';
    worker.postMessage({ type: 'SKIP_WAITING' });
    // 혹시 바뀜 신호가 오지 않으면 잠시 뒤 직접 새로고침
    setTimeout(() => { if (!reloading) { reloading = true; location.reload(); } }, 3000);
  });
  document.body.appendChild(btn);
}

function watch(reg) {
  // 이미 기다리는 새 버전이 있으면 (예전에 받아 두고 아직 안 바꾼 것)
  if (reg.waiting && navigator.serviceWorker.controller) showUpdateButton(reg.waiting);
  reg.addEventListener('updatefound', () => {
    const worker = reg.installing;
    if (!worker) return;
    worker.addEventListener('statechange', () => {
      // 처음 설치(controller 없음)일 때는 알리지 않는다. 바꿔 끼울 예전 버전이 있을 때만
      if (worker.state === 'installed' && navigator.serviceWorker.controller) showUpdateButton(worker);
    });
  });
}

function start() {
  if (!supported) return;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) return;
    // 처음 설치 때도 controllerchange가 오지만, 그때는 새로고침할 필요가 없다
    if (!document.querySelector('.update-banner')) return;
    reloading = true;
    location.reload();
  });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
    watch(reg);
    // 앱을 오래 켜 두는 경우를 위해, 화면으로 돌아올 때마다 새 버전 확인
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update().catch(() => {});
    });
  }).catch(() => {
    // 등록에 실패해도 게임은 그대로 돈다 (인터넷이 있어야 할 뿐)
  });
}

start();
