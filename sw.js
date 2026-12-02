/* 復習マネージャー用 Service Worker
   index.html と同じフォルダに置いてホスティングしてください（HTTPS または localhost）。
   起動時にアプリ本体をキャッシュし、以後はオフラインでも開けるようにします。 */
const CACHE_NAME = 'review-app-v7';
const APP_SHELL_URL = self.registration.scope; // index.html を指す（例: https://example.com/app/）

// キャッシュしてよい外部ファイル（フォントと Firebase の SDK）。
// それ以外の外部通信（Firestore の同期・ログインなど）は Service Worker を通さず、そのままネットへ流す。
// ※同期の通信までキャッシュすると、古いデータが返ったり、キャッシュが際限なく増えたりするため。
const CACHEABLE_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com', 'www.gstatic.com'];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.add(APP_SHELL_URL).catch(() => {}))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  // www.gstatic.com は Firebase の SDK（/firebasejs/）だけを対象にする
  const cacheableExternal = CACHEABLE_HOSTS.includes(url.hostname) &&
    (url.hostname !== 'www.gstatic.com' || url.pathname.startsWith('/firebasejs/'));
  if (!sameOrigin && !cacheableExternal) return; // 同期・ログインなどは素通し
  if (sameOrigin && url.pathname.endsWith('/sw.js')) return;

  const isNavigation = req.mode === 'navigate';

  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(req);
      const networkFetch = fetch(req)
        .then((response) => {
          // opaque = クロスオリジン(Googleフォント等)のレスポンス。中身は見えないがキャッシュ自体は可能
          if (response && (response.ok || response.type === 'opaque')) {
            return cache.put(req, response.clone()).catch(() => {}).then(() => response);
          }
          return response;
        })
        .catch(() => cached || (isNavigation ? cache.match(APP_SHELL_URL) : undefined));

      // キャッシュを返したあとも、裏側の最新版の取得・保存が途中で打ち切られないようにする
      if (cached) event.waitUntil(networkFetch.catch(() => {}));

      // キャッシュがあれば即座に返し、裏側で最新版に更新（stale-while-revalidate）
      return cached || networkFetch.then((r) => r || Response.error());
    })
  );
});
