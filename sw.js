// 서비스 워커: 게임 파일을 기기에 저장해서 인터넷 없이도 실행되게 한다.
//
// ★ 게임 파일(HTML, CSS, JS, world.json)을 바꿔서 올릴 때마다 아래 VERSION을 올린다.
//   VERSION이 바뀌어야 기기들이 새 파일을 받고 "새 버전이 있어요" 버튼이 뜬다.
//   새 파일을 만들면 FILES 목록에도 넣는다 (빠뜨려도 인터넷이 될 때 한 번 받아 저장하지만, 첫 실행부터 오프라인이면 없다).

const VERSION = 'v69';
const CACHE = `racing-manager-${VERSION}`;

const FILES = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/style.css',
  'data/world.json',
  'assets/cars/mercedes.webp',
  'assets/cars/ferrari.webp',
  'assets/cars/mclaren.webp',
  'assets/cars/redbull.webp',
  'assets/cars/williams.webp',
  'assets/cars/racingbulls.webp',
  'assets/cars/haas.webp',
  'assets/cars/alpine.webp',
  'assets/cars/astonmartin.webp',
  'assets/cars/audi.webp',
  'assets/cars/cadillac.webp',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/favicon-64.png',
  'js/main.js',
  'js/pwa.js',
  'js/data.js',
  'js/state.js',
  'js/sim/random.js',
  'js/sim/pace.js',
  'js/sim/perks.js',
  'js/sim/strategy.js',
  'js/sim/qualifying.js',
  'js/sim/race.js',
  'js/sim/season.js',
  'js/sim/weekend.js',
  'js/sim/keyrace.js',
  'js/sim/story.js',
  'js/sim/sponsor.js',
  'js/sim/weather.js',
  'js/sim/economy.js',
  'js/sim/career.js',
  'js/sim/board.js',
  'js/sim/news.js',
  'js/sim/batch.js',
  'js/ui/dom.js',
  'js/ui/format.js',
  'js/ui/widgets.js',
  'js/ui/auto-summary.js',
  'js/ui/shell.js',
  'js/ui/title.js',
  'js/ui/team-select.js',
  'js/ui/mode-select.js',
  'js/ui/maintenance.js',
  'js/ui/driver-create.js',
  'js/ui/driver-home.js',
  'js/ui/icons.js',
  'fonts/titillium-600.woff2',
  'fonts/titillium-700.woff2',
  'fonts/titillium-700-italic.woff2',
  'js/ui/driver-weekend.js',
  'js/ui/driver-season.js',
  'js/ui/hall.js',
  'js/ui/legacy.js',
  'js/sim/legacy.js',
  'js/sim/collect.js',
  'js/ui/collect.js',
  'js/ui/driver-parts.js',
  'js/ui/driver-training.js',
  'js/ui/driver-team.js',
  'js/ui/home.js',
  'js/ui/standings.js',
  'js/ui/calendar.js',
  'js/ui/team.js',
  'js/ui/market.js',
  'js/ui/name-editor.js',
  'js/ui/settings.js',
  'js/ui/save-code.js',
  'js/ui/weekend.js',
  'js/ui/quali-panel.js',
  'js/ui/race.js',
  'js/ui/start-lights.js',
  'js/ui/pit-game.js',
  'js/ui/quali-game.js',
  'js/ui/quali-drive.js',
  'js/ui/track-map.js',
  'js/ui/onboard.js',
  'js/ui/onboard-art.js',
  'assets/cars/rear.webp',
  'assets/circuits/monaco-harbour.webp',
  'assets/circuits/monaco-buildings.webp',
  'js/ui/onboard-scene.js',
  'js/ui/race-result.js',
  'js/ui/season-end.js',
  'sim-test.html',
  'js/ui/sim-test.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // cache: 'reload' = 브라우저의 HTTP 캐시를 건너뛰고 서버에서 새로 받는다 (예전 파일이 섞이지 않게)
    await cache.addAll(FILES.map((url) => new Request(url, { cache: 'reload' })));
    // 새 버전은 바로 바꾸지 않고 기다린다. 화면의 "새 버전" 버튼을 누르면 바꾼다 (게임 도중 갑자기 바뀌지 않게)
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // 예전 버전 저장분 지우기
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('racing-manager-') && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') self.skipWaiting();
  if (data.type === 'GET_VERSION' && event.ports && event.ports[0]) event.ports[0].postMessage({ version: VERSION });
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // 1) 이 버전에 저장된 파일이 있으면 그것을 쓴다 (버전 안의 파일끼리 섞이지 않게)
    const cached = await cache.match(req, { ignoreSearch: true });
    if (cached) return cached;
    if (req.mode === 'navigate' && url.pathname.endsWith('/')) {
      const index = await cache.match('index.html');
      if (index) return index;
    }
    // 2) 없으면 인터넷에서 받아 저장해 둔다
    try {
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') cache.put(req, res.clone());
      return res;
    } catch (err) {
      // 3) 오프라인인데 처음 보는 페이지면 게임 첫 화면을 보여준다
      if (req.mode === 'navigate') {
        const index = await cache.match('index.html');
        if (index) return index;
      }
      throw err;
    }
  })());
});
