// 서비스 워커: 첫 화면(index.html)은 인터넷에서 먼저 받고(안 되면 저장해 둔 것), 나머지 앱 파일과 글꼴은 저장해 둔 것을 먼저 쓴다(없으면 받아서 저장).
// 다른 출처(앱스 스크립트·구글)와 POST, server/ 는 건드리지 않는다.
// 앱 파일을 고친 뒤에는 `npm run sw:version`으로 VERSION을 새로 계산해야 휴대폰이 새로 받는다(안 하면 tests/unit/sw-version.test.mjs가 실패).
const VERSION = 'todak-55f858c2f3';
const CORE = [
  './', 'index.html', 'manifest.webmanifest', 'fonts/pretendard/pretendard.css',
  'css/tokens.css', 'css/app.css', 'css/motion.css', 'css/tablet.css', 'css/settings.css', 'css/fit.css',
  'js/main.js', 'js/shell.js', 'js/auth.js', 'js/screens/login.js', 'js/screens/setup.js', 'js/screens/setup-google.js', 'js/config.js', 'js/google-setup.js', 'js/google-token.js', 'js/google-login.js', 'js/google-find.js', 'js/server-version.js', 'js/screens/home.js', 'js/screens/home/common.js', 'js/screens/home/card.js', 'js/screens/home/actions.js', 'js/screens/home/sheets.js', 'js/screens/home/memo.js', 'js/screens/home/temp.js', 'js/screens/home/buttons.js', 'js/screens/home/layout.js', 'js/screens/home/tablet.js', 'js/screens/home/weight.js', 'js/screens/home/more.js', 'js/screens/home/value.js', 'js/screens/today.js', 'js/screens/dial.js', 'js/screens/stats.js', 'js/screens/stats-data.js', 'js/screens/stats-range.js', 'js/screens/chart.js', 'js/screens/timeline.js', 'js/screens/record-edit.js', 'js/screens/settings.js', 'js/screens/settings/sheets.js', 'js/screens/settings/buttons.js', 'js/screens/settings/server.js', 'js/screens/settings/family.js', 'js/screens/settings/reminders.js', 'js/reminders.js', 'js/screens/reminder-popup.js', 'js/screens/baby-edit.js', 'js/screens/siri.js', 'js/photo.js', 'guide/siri.html', 'guide/privacy.html', 'guide/terms.html', 'guide/start.html', 'guide/google-setup.html', 'guide/guide.css',
  'guide/img/start-1-login.webp', 'guide/img/start-2-google.webp', 'guide/img/start-4-switch.webp', 'guide/img/start-5-allow.webp', 'guide/img/start-6-done.webp', 'guide/img/start-7-kakao.webp', 'guide/img/start-8-baby.webp', 'guide/img/owner-server-update.webp',
  'img/login.jpg', 'js/api.js', 'js/store.js', 'js/records-db.js', 'js/outbox.js', 'js/sync.js', 'js/time.js', 'js/rules.js', 'js/stats.js',
  'js/ui/dom.js', 'js/ui/icons.js', 'js/ui/sheet.js', 'js/back.js', 'js/ui/toast.js', 'js/ui/wheel.js', 'js/ui/ruler.js', 'js/ui/seg.js', 'js/theme.js', 'js/nozoom.js', 'js/version.js', 'js/autosleep.js', 'js/ui/swipe.js', 'js/ui/qr.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(CORE.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('/server/')) return; // 서버 코드(server/ 폴더)는 늘 새로 받음
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    // 첫 화면: 인터넷 먼저(보통 새로고침으로 최신을 받게), 4초 안에 안 오거나 끊기면 저장해 둔 것.
    // 주소 뒤 ?code= 같은 것이 붙은 첫 화면도 같은 index.html. 안내 페이지(guide/)는 앱 껍데기가 아니라 자기 파일.
    if (req.mode === 'navigate' && !url.pathname.includes('/guide/')) {
      const net = fetch(req.url, { cache: 'no-store', credentials: 'same-origin' }).then((res) => {
        if (res.status === 200 && res.type === 'basic') { cache.put('index.html', res.clone()); return res; }
        return null;
      }).catch(() => null);
      const late = new Promise((r) => setTimeout(() => r(null), 4000));
      const res = await Promise.race([net, late]);
      return res || (await cache.match('index.html')) || (await cache.match(req)) || (await net) || fetch(req);
    }
    const hit = await cache.match(req);
    if (hit) return hit;
    const res = await fetch(req);
    if (res.status === 200 && res.type === 'basic') cache.put(req, res.clone());
    return res;
  })());
});
