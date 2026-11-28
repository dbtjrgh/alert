// 메이플 사냥 알리미 - 웹사이트(깃허브 페이지)용 서비스 워커.
// 거탐 AI(onnxruntime)를 여러 코어로 돌리려면 페이지가 '교차 출처 격리'(crossOriginIsolated)여야 해요.
// 깃허브 페이지는 그 헤더(COOP/COEP)를 못 붙이니, 이 워커가 같은 사이트에서 받은 응답에 붙여 줘요.
// 다른 일은 안 해요 (캐시 저장·요청 바꾸기 없음). PC 의 우리 서버로 열면 등록하지 않아요.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (new URL(req.url).origin !== self.location.origin) return; // 다른 사이트 요청(디스코드 웹훅 등)은 그대로
  if (req.cache === 'only-if-cached' && req.mode !== 'same-origin') return;
  e.respondWith(
    fetch(req).then((res) => {
      if (res.status === 0) return res;
      const h = new Headers(res.headers);
      h.set('Cross-Origin-Opener-Policy', 'same-origin');
      h.set('Cross-Origin-Embedder-Policy', 'credentialless');
      h.set('Cross-Origin-Resource-Policy', 'same-origin');
      return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
    })
  );
});
