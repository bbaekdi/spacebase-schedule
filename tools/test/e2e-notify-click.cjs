// 알림 "누르기" 시험 (앱 화면 쪽, 연습용 Firebase): 새 글 알림을 누르면 홈이 아니라 그 글/일정 화면으로 가는지.
// 실행: 에뮬레이터(auth,database) + 로컬 서버(public, 8080)를 켠 뒤 node tools/test/emu-seed.mjs && node tools/test/e2e-notify-click.cjs <스크린샷 폴더>
// 진짜 폰 알림은 시험 환경에서 못 띄우므로, 알림을 눌렀을 때 서비스 워커가 남기는 것(주소 메모·이동 신호)을 화면에서 직접 흉내 낸다.
// 서비스 워커 쪽(알림 누르기 함수)은 tools/test/sw-click.test.mjs 가 시험한다.
const { chromium } = require('playwright');
const SH = process.argv[2] || '.', B = 'http://127.0.0.1:8080/', DB = 'http://127.0.0.1:9000/', NS = '?ns=spacebase-schedule-default-rtdb';
let fails = 0; const log = (ok, m) => { if (!ok) fails++; console.log((ok ? '✓ ' : '✗ ') + m); };
const put = (p, v) => fetch(DB + p + '.json' + NS, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify(v) });
(async () => {
  const br = await chromium.launch(); const errs = [];
  const c = await br.newContext({ viewport: { width: 390, height: 800 } });
  await c.addInitScript(() => { try { localStorage.setItem('sb_emu', '1'); localStorage.setItem('sb_auth', 'google'); localStorage.setItem('sbe_ext_later', String(Date.now())); localStorage.setItem('sb_install_later', String(Date.now())); } catch {} });
  await c.route(/workers\.dev\//, (r) => r.fulfill({ status: 503, body: 'test' })); // 실제 중계 서버는 시험 환경에서 못 붙음
  const open = async (path) => { const p = await c.newPage(); p.on('pageerror', (e) => errs.push(p.url().replace(B, '') + ' → ' + e.message)); await p.goto(B + path); await p.waitForLoadState('load'); await p.waitForTimeout(1200); return p; };
  const waitUrl = async (pg, re) => { try { await pg.waitForURL(re, { timeout: 8000 }); return true; } catch { return false; } };
  // 서비스 워커가 알림을 눌렀을 때 남기는 것을 화면에서 흉내 낸다 (Cache Storage 는 서비스 워커와 화면이 같이 쓴다)
  const putPending = (pg, url, ageMs = 0) => pg.evaluate(async ({ url, ageMs }) => { const ca = await caches.open('sb-pending'); await ca.put('/pending', new Response(JSON.stringify({ url: new URL(url, location.origin + '/').href, at: Date.now() - ageMs }))); }, { url, ageMs });
  const hasPending = (pg) => pg.evaluate(async () => !!(await (await caches.open('sb-pending')).match('/pending')));
  const clearAll = (pg) => pg.evaluate(async () => { await caches.delete('sb-pending'); });
  const signal = (pg, url) => pg.evaluate((url) => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'sb-open', url: new URL(url, location.origin + '/').href } })), url);

  // 로그인 (시험용 가짜 계정)
  let p = await open('portal.html');
  await p.waitForSelector('#sbG');
  const uid = await p.evaluate((email) => firebase.auth().signInWithCredential(firebase.auth.GoogleAuthProvider.credential(JSON.stringify({ sub: email, email, email_verified: true }))).then((r) => r.user.uid), 'a@test.com');
  await put('ws/members/' + uid, { name: '김테스트', email: 'a@test.com', joinedAt: 1 }); await put('ws/admins/' + uid, true);
  await p.waitForTimeout(1500); await p.close(); // 로그인 직후 화면이 스스로 다시 불러올 수 있어서 잠깐 기다린 뒤 닫는다

  // 1) 홈이 열려 있을 때 알림을 누름 (이동 신호가 옴) → 그 글로 이동, 메모는 지워짐
  p = await open('portal.html');
  await putPending(p, 'band.html#post=P1'); await signal(p, 'band.html#post=P1');
  log(await waitUrl(p, /band\.html(#post=P1)?$/), '1) 홈이 열려 있을 때 글 알림을 누르면 그 글 주소로 이동');
  await p.waitForTimeout(800);
  log(!(await hasPending(p)), '1) 이동한 뒤에는 임시 메모가 지워짐 (나중에 엉뚱하게 또 튀지 않게)');
  await p.close();

  // 2) 폰이 알림의 주소를 무시하고 앱을 처음 화면(홈)으로 새로 열었을 때 → 메모를 보고 그 글로 이동
  p = await c.newPage(); p.on('pageerror', (e) => errs.push(p.url().replace(B, '') + ' → ' + e.message));
  await p.goto(B + 'privacy.html'); await putPending(p, 'band.html#post=P2'); await p.goto(B + 'portal.html');
  log(await waitUrl(p, /band\.html(#post=P2)?$/), '2) 폰이 홈으로 새로 열어도 메모를 보고 그 글로 이동');
  await p.close();

  // 3) 앱이 켜져 있던 채로 다시 앞으로 나온 경우(화면을 새로 열지 않음) + 이동 신호는 못 받음 → 메모를 보고 이동
  p = await open('portal.html'); await clearAll(p);
  await putPending(p, 'calendar.html#event=E1');
  await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  log(await waitUrl(p, /calendar\.html#event=E1$/), '3) 켜져 있던 앱이 다시 앞으로 나와도 메모를 보고 그 일정으로 이동');
  await p.close();
  p = await open('portal.html'); await clearAll(p);
  await putPending(p, 'band.html#post=P3'); await p.evaluate(() => window.dispatchEvent(new Event('focus')));
  log(await waitUrl(p, /band\.html(#post=P3)?$/), '3) 창이 다시 선택(focus)돼도 메모를 보고 그 글로 이동');
  await p.close();

  // 4) 2분이 지난 메모는 무시 (오래된 알림이 갑자기 열리면 안 됨)
  p = await open('portal.html'); await clearAll(p);
  await putPending(p, 'band.html#post=OLD', 3 * 60e3);
  await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await p.waitForTimeout(1500);
  log(/portal\.html$/.test(p.url()) && !(await hasPending(p)), '4) 3분 지난 메모는 무시하고 홈에 그대로 있음 (메모는 정리됨)');
  await p.close();

  // 5) 신호와 메모가 둘 다 와도 그 글에 한 번만 도착
  p = await open('portal.html'); await clearAll(p);
  await putPending(p, 'band.html#post=P5'); await signal(p, 'band.html#post=P5');
  await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))).catch(() => {}); // 이미 이동 중일 수 있음
  log(await waitUrl(p, /band\.html(#post=P5)?$/), '5) 신호와 메모가 같이 와도 그 글로 이동');
  await p.waitForTimeout(1200); log(/band\.html/.test(p.url()), '5) 이동 뒤 다시 튀지 않음 (Band 에 그대로 있음)');
  await p.close();

  // 6) 이미 Band 가 열려 있고 글 번호만 다를 때 → 같은 화면 안에서 그 글로 바뀜 (Band 는 글을 연 뒤 주소의 #post= 를 지우므로, 바뀌는 순간을 기록해서 본다)
  p = await open('band.html#post=A'); await clearAll(p);
  await p.evaluate(() => { window.__seen = []; addEventListener('hashchange', (e) => window.__seen.push(new URL(e.newURL).hash)); });
  await signal(p, 'band.html#post=B');
  for (let i = 0; i < 40 && !(await p.evaluate(() => window.__seen.includes('#post=B'))); i++) await p.waitForTimeout(100);
  log(await p.evaluate(() => window.__seen.includes('#post=B')) && /band\.html/.test(p.url()), '6) Band 가 열려 있을 때 다른 글 알림을 누르면 같은 화면에서 그 글로 바뀜');
  await p.screenshot({ path: SH + '/notify-click.png' });
  await p.close();

  // 7) 다른 사이트 주소는 무시 (안전)
  p = await open('portal.html'); await clearAll(p);
  await p.evaluate(() => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'sb-open', url: 'https://evil.example/x' } })));
  await p.waitForTimeout(1200);
  log(/portal\.html$/.test(p.url()), '7) 다른 사이트 주소로는 이동하지 않음');
  await p.close();

  log(errs.length === 0, '화면 오류 없음' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await br.close(); console.log(fails ? `실패 ${fails}개` : '모두 통과'); process.exit(fails ? 1 : 0);
})();
