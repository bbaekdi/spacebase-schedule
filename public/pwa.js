// 휴대폰에 앱처럼 설치 + 새 글 알림 켜고 끄기 (웹사이트 전용, 데스크톱 앱에서는 동작 안 함)
// - 안드로이드·PC 크롬: "설치하기" 버튼 → 바로 설치
// - 아이폰: 공유 버튼 → "홈 화면에 추가" 안내 (아이폰은 홈 화면에 추가한 앱에서만 알림이 옴)
(function () {
  const ok = 'serviceWorker' in navigator && (location.protocol === 'https:' || /^(localhost|127\.0\.0\.1)$/.test(location.hostname));
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const mobile = ios || /Android/i.test(ua);
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const lsSet = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} };
  if (!ok) { window.SBPush = { supported: () => false, ios, standalone }; return; }
  const ready = navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).catch(() => null);

  // ---------- 알림을 눌러 열었을 때 그 글로 이동 + 앱 아이콘 배지 지우기 ----------
  const goTo = (url) => {
    try {
      const u = new URL(url, location.href);
      if (u.origin !== location.origin) return;
      if (u.pathname === location.pathname) { if (u.hash && u.hash !== location.hash) location.hash = u.hash; }
      else location.replace(u.href);
    } catch {}
  };
  // 알림 주소 메모(sb-pending)를 읽어서, 2분 안의 것이면 그 주소로 이동한다. 읽으면 지운다.
  const clearPending = async () => { try { if (window.caches) await caches.delete('sb-pending'); } catch {} };
  const checkPending = async () => {
    try {
      if (!window.caches) return;
      const c = await caches.open('sb-pending'), r = await c.match('/pending'); if (!r) return;
      await c.delete('/pending');
      const j = await r.json();
      if (j && j.url && Date.now() - j.at < 2 * 60e3) goTo(j.url);
    } catch {}
  };
  // 알림을 누르면 서비스 워커가 "이 주소로 가" 신호를 보낸다. 받으면 이동하고 메모는 지운다 (나중에 엉뚱하게 또 튀지 않게).
  navigator.serviceWorker.addEventListener('message', (e) => { if (e.data && e.data.type === 'sb-open') { clearPending(); goTo(e.data.url); } });
  // 화면을 새로 열었을 때, 그리고 켜져 있던 앱이 다시 앞으로 나왔을 때 확인한다.
  // (폰이 신호를 늦게 주거나 안 줘도, 메모를 보고 그 글로 이동. 예전에는 화면을 새로 열 때만 확인해서 홈에 그대로 남을 수 있었다)
  checkPending();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkPending(); });
  addEventListener('focus', checkPending);
  addEventListener('pageshow', (e) => { if (e.persisted) checkPending(); });
  // 화면을 보면 숫자 배지도 지우고, 컴퓨터 화면·알림 센터에 남은 알림도 모두 닫는다 (폰에서 확인해도 컴퓨터 알림은 따로라서)
  const clearBadge = () => {
    try { navigator.clearAppBadge && navigator.clearAppBadge(); } catch {}
    ready.then((reg) => reg && reg.getNotifications().then((l) => l.forEach((n) => n.close()))).catch(() => {});
  };
  clearBadge();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') clearBadge(); });
  addEventListener('focus', clearBadge);

  // ---------- 앱 설치 ----------
  let deferred = null;
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; showBar(); });
  addEventListener('appinstalled', () => { deferred = null; const b = document.getElementById('sbInstall'); if (b) b.remove(); });
  function iosGuide() {
    let d = document.getElementById('sbIosGuide');
    if (!d) {
      d = document.createElement('dialog'); d.id = 'sbIosGuide'; d.className = 'sb-guide';
      const share = '<svg class="sb-shareic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M7 10H6v10h12V10h-1"/></svg>';
      d.innerHTML = `<h3>아이폰에 SPACEBASE 앱 설치</h3>
        <ol>
          <li><b>공유 버튼</b> <span class="sb-share">${share}</span> 을 눌러요. (네모 위로 화살표 모양)
            <ul class="sb-where">
              <li>화면 <b>맨 아래 버튼 줄의 가운데</b> 버튼이에요. 버튼 줄이 안 보이면 화면을 손가락으로 살짝 아래로 끌어 주세요.</li>
              <li>아래에 <b>주소창만</b> 있으면: 주소창 오른쪽 <b class="sb-dots">⋯</b> → <b>공유</b> ${share}</li>
              <li>주소창이 <b>화면 위</b>에 있으면: 주소창 오른쪽 끝에 있어요.</li>
            </ul></li>
          <li>목록을 아래로 내려 <b>"홈 화면에 추가"</b>를 눌러요. <small>(안 보이면 맨 아래 "작업 편집"에서 추가)</small></li>
          <li>오른쪽 위 <b>"추가"</b>를 누르면 홈 화면에 SPACEBASE 아이콘이 생겨요.</li>
        </ol>
        <p class="sb-warn">⚠️ <b>카카오톡·네이버 앱 안</b>에서 열었다면 공유 버튼이 없어요. 오른쪽 아래(또는 위) 메뉴에서 <b>"Safari로 열기"</b>를 먼저 눌러 주세요.</p>
        <p>설치한 아이콘으로 열면 새 글 알림도 받을 수 있어요. (iOS 16.4 이상)</p>
        <button class="btn primary" type="button">알겠어요</button>`;
      d.querySelector('button').onclick = () => d.close();
      document.body.append(d);
    }
    d.showModal();
  }
  function install() {
    if (deferred) { deferred.prompt(); deferred.userChoice.finally(() => { deferred = null; }); return; }
    if (ios) return iosGuide();
    alert('브라우저 메뉴(⋮)에서 "앱 설치" 또는 "홈 화면에 추가"를 눌러 주세요.');
  }
  function showBar() {
    if (standalone() || !mobile || document.getElementById('sbInstall')) return;
    if (Date.now() - (+lsGet('sb_install_later') || 0) < 7 * 864e5) return;
    const bar = document.createElement('div');
    bar.id = 'sbInstall'; bar.className = 'extbar sb-installbar';
    bar.innerHTML = `<img src="icons/icon-192.png" alt="" width="36" height="36"><span><b>SPACEBASE 앱 설치</b><br>홈 화면에서 열고 알림 받기</span>
      <button class="btn primary" type="button" data-i>설치하기</button><button class="btn" type="button" data-l>나중에</button>`;
    bar.querySelector('[data-i]').onclick = () => { install(); };
    bar.querySelector('[data-l]').onclick = () => { lsSet('sb_install_later', String(Date.now())); bar.remove(); };
    document.body.append(bar);
  }
  if (ios && !standalone()) setTimeout(showBar, 1500);

  // ---------- 새 글 알림 ----------
  const b64 = (s) => { s = s.replace(/-/g, '+').replace(/_/g, '/'); const r = atob(s + '='.repeat((4 - (s.length % 4)) % 4)); return Uint8Array.from(r, (c) => c.charCodeAt(0)); };
  const sameKey = (sub, key) => { try { const a = new Uint8Array(sub.options.applicationServerKey), b = b64(key); return a.length === b.length && a.every((x, i) => x === b[i]); } catch { return false; } };
  async function subId(endpoint) {
    const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
    return [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, 24);
  }
  const supported = () => 'PushManager' in window && 'Notification' in window;
  async function status() {
    if (!supported() || Notification.permission !== 'granted') return 'off';
    const r = await ready; const sub = r && (await r.pushManager.getSubscription());
    return sub && sameKey(sub, window.SB_VAPID_PUBLIC || '') ? 'on' : 'off';
  }
  // 폰 앱 알림과 별개로, 브라우저에는 "이 사이트 알림" 허용이 따로 있다 (허용 창이 안 뜨면 여기서 직접 켜야 함)
  const siteGuide = () => {
    if (ios) return '아이폰 설정 → 알림 → SPACEBASE → 알림 허용을 켜 주세요.';
    if (!/Android/i.test(ua)) return '주소창 왼쪽 아이콘 → 알림 → 허용으로 바꾼 뒤 새로고침해 주세요.';
    const how = /SamsungBrowser/i.test(ua)
      ? '삼성 인터넷 아래 ≡ → 설정 → 사이트 및 다운로드 → 알림 → "사이트 허용"에서 bbaekdi.github.io 를 켜기'
      : 'Chrome 오른쪽 위 ⋮ → 설정 → 사이트 설정 → 알림 → 맨 위 스위치 켜기 → 아래 목록의 bbaekdi.github.io 를 "허용"';
    return `1. ${how}\n2. 휴대폰 설정 → 애플리케이션 → 그 브라우저 → 알림 켜기\n3. 이 화면을 새로고침하고 스위치를 다시 켜기\n\n(카카오톡 안에서 열었다면 Chrome 이나 삼성 인터넷으로 열어 주세요.)`;
  };
  // 폰·브라우저가 답을 안 주면 스위치가 흐린 채 멈추므로, 어디서 멈췄는지 알려 주고 끝냄
  const wait = (p, what, ms = 20000) => new Promise((ok, no) => {
    const t = setTimeout(() => no(new Error(`알림을 켜다가 "${what}" 단계에서 멈췄어요.\n${siteGuide()}`)), ms);
    p.then((v) => { clearTimeout(t); ok(v); }, (e) => { clearTimeout(t); no(e); });
  });
  async function enable(db, uid) {
    if (ios && !standalone()) { const e = new Error('아이폰은 홈 화면에 추가한 앱에서만 알림을 받을 수 있어요.'); e.code = 'ios-install'; throw e; }
    if (!supported()) throw new Error('이 브라우저는 알림을 지원하지 않아요.');
    const key = window.SB_VAPID_PUBLIC; if (!key) throw new Error('알림 설정이 아직 준비되지 않았어요. (관리자 확인 필요)');
    const perm = Notification.permission === 'granted' ? 'granted' : await wait(Notification.requestPermission(), '알림 허용', 40000);
    if (perm !== 'granted') { const e = new Error('이 사이트의 알림이 막혀 있어요.\n' + siteGuide()); e.code = 'denied'; throw e; }
    const r = await wait(ready, '알림 준비'); if (!r) throw new Error('알림 준비에 실패했어요.');
    let sub = await wait(r.pushManager.getSubscription(), '기기 확인');
    if (sub && !sameKey(sub, key)) { await wait(sub.unsubscribe(), '이전 등록 지우기'); sub = null; }
    if (!sub) sub = await wait(r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) }), '기기 등록');
    const j = sub.toJSON(), id = await subId(j.endpoint);
    await db.ref('push/subs/' + uid + '/' + id).set({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, at: Date.now(), dev: (ios ? 'iPhone' : /Android/i.test(ua) ? 'Android' : 'PC') + (standalone() ? ' 앱' : '') });
    lsSet('sb_push_id', id);
  }
  async function disable(db, uid) {
    const r = await ready; const sub = r && (await r.pushManager.getSubscription());
    if (sub) { const id = await subId(sub.endpoint); await sub.unsubscribe().catch(() => {}); await db.ref('push/subs/' + uid + '/' + id).remove().catch(() => {}); }
    lsSet('sb_push_id', null);
  }
  // ---------- 앱이 열려 있을 때 울리는 알림음 (sounds/ 안의 mp3, 이 기기에만 저장) ----------
  // 앱이 닫혀 있을 때의 소리는 폰이 정한다 (웹 알림은 소리 파일을 지정할 수 없음).
  const TONES = { meow: ['야옹', 'sounds/meow.mp3'], msg: ['메시지 팝', 'sounds/msg.mp3'], pop: ['귀여운 팝', 'sounds/pop.mp3'], bell: ['종소리', 'sounds/bell.mp3'] };
  const toneGet = () => { const t = lsGet('sb_tone'); return t === 'off' || TONES[t] ? t : 'msg'; };
  const toneSet = (t) => lsSet('sb_tone', t === 'msg' ? null : t);
  const clips = {};
  const clip = (t) => (clips[t] = clips[t] || Object.assign(new Audio(TONES[t][1]), { preload: 'auto' }));
  // 아이폰은 한 번 눌러 본 뒤에야 소리를 허락하므로, 첫 터치 때 조용히 한 번 열어 둔다
  const unlock = () => { Object.keys(TONES).forEach((t) => { const a = clip(t); a.muted = true; a.play().then(() => { a.pause(); a.currentTime = 0; a.muted = false; }).catch(() => { a.muted = false; }); }); };
  ['touchstart', 'click'].forEach((ev) => addEventListener(ev, unlock, { once: true, passive: true }));
  function playTone(t) {
    t = t || toneGet(); if (t === 'off' || !TONES[t]) return;
    try { const a = clip(t); a.pause(); a.currentTime = 0; a.volume = 1; const r = a.play(); if (r && r.catch) r.catch(() => {}); } catch {}
  }
  navigator.serviceWorker.addEventListener('message', (e) => { if (e.data && e.data.type === 'sb-sound' && document.visibilityState === 'visible') playTone(); });
  // 읽은 알림(tag)을 이 계정의 다른 기기에서도 지우게 서버에 알림 (실패해도 조용히 넘어감). 이 기기의 알림은 바로 닫는다.
  async function clear(tags) {
    try {
      tags = [...new Set(tags)].filter(Boolean);
      const reg = await ready; if (!reg || !tags.length) return;
      for (const tag of tags) (await reg.getNotifications({ tag })).forEach((n) => n.close());
      const api = String(window.SB_BAND_API || '').replace(/\/$/, ''), u = window.firebase && firebase.auth().currentUser;
      if (!api || !u) return;
      const sub = await reg.pushManager.getSubscription();
      fetch(api + '/push/clear', { method: 'POST', headers: { Authorization: 'Bearer ' + (await u.getIdToken()), 'Content-Type': 'application/json' }, body: JSON.stringify({ tags: tags.slice(0, 30), from: sub ? sub.endpoint : '' }) }).catch(() => {});
    } catch {}
  }
  window.SBPush = { clear, supported, ios, standalone, status, enable, disable, install, iosGuide, TONES, toneGet, toneSet, playTone };
})();

// 아이폰 옛 방식 두 손가락 확대 막기 (Band 사진 크게 보기 안에서만 허용)
// (주간 스케줄 화면에서는 휴대폰에서 두 손가락으로 벌려 확대할 수 있게 둠)
document.addEventListener('gesturestart', (e) => { if (!(e.target.closest && (e.target.closest('.bd-lb') || e.target.closest('.page')))) e.preventDefault(); });

// 예전 화면이 휴대폰에 남아 있으면 새 화면으로 바꿔 줌 (웹사이트 전용: 올릴 때 version.json 과 각 파일 주소 뒤 ?v= 가 같이 바뀜)
// 페이지를 열 때뿐 아니라, 홈 화면 앱을 다시 꺼내 볼 때(백그라운드 → 앞)도 확인한다. (홈 화면 앱은 닫아도 예전 화면이 그대로 살아 있어서)
(function () {
  if (!/^https?:$/.test(location.protocol)) return;
  try {
    const me = [...document.scripts].find((x) => /pwa\.js\?v=/.test(x.src)); if (!me) return;
    const mine = new URL(me.src).searchParams.get('v');
    let last = 0;
    const check = () => {
      if (Date.now() - last < 30e3) return; last = Date.now();
      fetch('version.json?t=' + Date.now(), { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => {
        if (!j || !j.v || j.v === mine) return;
        const k = 'sb_reload_' + j.v; if (sessionStorage.getItem(k)) return; // 한 번만
        sessionStorage.setItem(k, '1');
        const u = new URL(location.href); u.searchParams.set('r', j.v); location.replace(u.href);
      }).catch(() => {});
    };
    check();
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
    addEventListener('pageshow', (e) => { if (e.persisted) check(); });
  } catch {}
})();
