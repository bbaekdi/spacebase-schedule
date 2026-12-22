// 서비스 워커: 휴대폰에 앱처럼 설치 + 새 글 알림 받기
// 화면 파일은 따로 저장해 두지 않는다(항상 최신 화면). 알림만 다룬다.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

// 앱 아이콘 배지(숫자): 아직 안 읽은 알림 수. 앱을 열면 pwa.js 가 지움.
// (아이폰: 홈 화면에 추가한 앱에서 숫자가 뜸. 안드로이드: 안 읽은 알림이 있으면 아이콘에 점/숫자가 뜸 — 기종·런처마다 달라서 폰이 정함)
async function syncBadge() {
  try {
    const n = (await self.registration.getNotifications()).length;
    if (n > 0) { if (self.navigator.setAppBadge) await self.navigator.setAppBadge(n); }
    else if (self.navigator.clearAppBadge) await self.navigator.clearAppBadge();
  } catch {}
}

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  e.waitUntil((async () => {
    // 다른 기기에서 읽어서 "지워" 신호가 온 것: 같은 이름 알림을 닫는다. (브라우저 규칙상 알림 하나는 보여야 해서, 조용히 한 번 띄웠다가 바로 닫음)
    if (Array.isArray(d.clear)) {
      for (const tag of d.clear.slice(0, 30)) {
        await self.registration.showNotification('SPACEBASE', { tag, silent: true, vibrate: [], icon: 'icons/icon-192.png', badge: 'icons/badge-96.png' });
        (await self.registration.getNotifications({ tag })).forEach((n) => n.close());
      }
      await syncBadge();
      return;
    }
    await self.registration.showNotification(d.title || 'SPACEBASE', {
      body: d.body || 'Band 에 새 글이 올라왔어요.',
      icon: 'icons/icon-192.png',
      badge: 'icons/badge-96.png',
      tag: d.tag || 'band',
      ...(d.silent ? { silent: true } : d.vibrate === false ? { vibrate: [] } : {}),
      data: { url: d.url || 'band.html' },
    });
    await syncBadge();
    // 앱이 열려 있으면 화면이 알림음을 울린다 (조용히 받기면 울리지 않음)
    if (!d.silent) { const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true }); all.forEach((c) => c.postMessage({ type: 'sb-sound' })); }
  })());
});

// 알림을 눌렀을 때 열 주소를 잠깐 적어 둔다. 폰이 알림의 주소를 무시하고 앱을 처음 화면으로 열어도,
// 열린 화면(pwa.js)이 이걸 보고 그 글로 이동한다.
async function savePending(url) {
  try { const c = await caches.open('sb-pending'); await c.put('/pending', new Response(JSON.stringify({ url, at: Date.now() }))); } catch {}
}

// 오래 걸리는 일은 일정 시간만 기다리고 넘어간다. (폰에 따라 알림 목록 읽기 같은 일이 끝나지 않을 수 있는데,
// 그걸 기다리다 보면 뒤의 "그 글로 이동"이 실행되지 않고 앱이 홈으로 열린다)
const quick = (p, ms = 1500) => Promise.race([Promise.resolve(p).catch(() => {}), new Promise((r) => setTimeout(r, ms))]);

// 알림을 눌렀을 때 할 일 (시험할 수 있게 함수로 분리):
// 1) 열 주소를 적어 두고 2) 열린 창이 있으면 그 창을 옮기고, 없으면 새 창을 연다 3) 맨 마지막에 앱 아이콘 숫자를 맞춘다.
async function openFromNotification(rawUrl) {
  const url = new URL(rawUrl || 'band.html', self.registration.scope).href;
  await quick(savePending(url));
  try {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // 열린 창이 여럿이면 지금 보고 있는 창을 먼저, 그다음 화면에 보이는 창, 마지막으로 아무 창
    const mine = all.filter((c) => c.url.startsWith(self.registration.scope));
    const same = mine.find((c) => c.focused) || mine.find((c) => c.visibilityState === 'visible') || mine[0];
    if (same) {
      // 앞으로 가져오기(focus)는 기다리지 않는다: 폰에 따라 끝나지 않거나 거부돼서, 기다리면 이동이 실행되지 않는다.
      try { same.focus().catch(() => {}); } catch {}
      same.postMessage({ type: 'sb-open', url });
      try { await quick(same.navigate(url), 4000); } catch {}
    } else {
      await self.clients.openWindow(url);
    }
  } finally {
    await quick(syncBadge());
  }
}

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(openFromNotification(e.notification.data && e.notification.data.url));
});
