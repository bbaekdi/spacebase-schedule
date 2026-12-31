// 알림 설정 화면 시험 (연습용 Firebase). 실행 방법은 e2e-auth.cjs 와 같음:
// 에뮬레이터(auth,database) + 로컬 서버(public, 8080) → node tools/test/emu-seed.mjs && node tools/test/e2e-notify.cjs <스크린샷 폴더>
// 휴대폰 알림 켜짐 상태는 가짜로 만들어서 시험한다 (진짜 알림 구독은 시험 환경에서 못 함).
const { chromium, devices } = require('playwright');
const SH = process.argv[2], B = 'http://127.0.0.1:8080/', DB = 'http://127.0.0.1:9000/', NS = '?ns=spacebase-schedule-default-rtdb';
let fails = 0; const log = (ok, m) => { if (!ok) fails++; console.log((ok ? '✓ ' : '✗ ') + m); };
const get = async (p) => (await fetch(DB + p + '.json' + NS, { headers: { Authorization: 'Bearer owner' } })).json();
(async () => {
  const br = await chromium.launch(); const errs = [];
  const c = await br.newContext({ ...devices['iPhone 13'] });
  await c.addInitScript(() => {
    try { localStorage.setItem('sb_emu', '1'); localStorage.setItem('sb_auth', 'google'); localStorage.setItem('sb_install_later', String(Date.now())); localStorage.setItem('sbe_ext_later', String(Date.now())); } catch {}
    document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '#sbWn{display:none!important}'; document.head.append(st); });
    let v; Object.defineProperty(window, 'SBPush', { configurable: true, get: () => v, set: (x) => { v = { ...x, supported: () => true, status: async () => (window.__devOn ? 'on' : 'off'), enable: async () => { window.__devOn = true; }, disable: async () => { window.__devOn = false; } }; } });
  });
  const p = await c.newPage(); p.on('pageerror', (e) => errs.push(e.message)); p.on('dialog', (d) => d.accept());
  await p.goto(B + 'portal.html'); await p.waitForSelector('#sbG');
  await p.evaluate(() => firebase.auth().signInWithCredential(firebase.auth.GoogleAuthProvider.credential(JSON.stringify({ sub: 'uidA', email: 'admin@test.com', email_verified: true, name: 'Admin Kim' }))));
  await p.waitForSelector('#sbAdmin'); await p.click('#sbAdmin');
  await p.fill('input[name=pw]', 'admin-password-123'); await p.fill('input[name=name]', '김테스트'); await p.click('#sbAuth button.primary');
  await p.waitForSelector('#wsMembers', { timeout: 15000 });
  await p.waitForTimeout(1200);
  const UID = await p.evaluate(() => firebase.auth().currentUser.uid);
  const bell = p.locator('.toplinks a[href="notify.html"]');
  log(await bell.count() === 1, '홈 위쪽 아이콘 줄에 알림 설정 아이콘이 있음');
  await p.screenshot({ path: SH + '/n1-home.png', clip: { x: 0, y: 0, width: 390, height: 120 } });
  await bell.click(); await p.waitForSelector('.master');
  log(await p.locator('#tones').isVisible() && /이 기기는 알림이 꺼져/.test(await p.locator('#root').innerText()), '이 기기 알림이 꺼져 있어도 알림음·세부 설정이 보이고, 꺼져 있다고 알려 줌');
  await p.screenshot({ path: SH + '/n2-off.png' });
  await p.evaluate(() => { window.__devOn = true; }); await p.locator('#dev').click(); await p.waitForTimeout(800);
  log(await p.locator('#dev').isChecked() && !/이 기기는 알림이 꺼져/.test(await p.locator('#root').innerText()), '전체 푸시 알림 켜기');
  await p.click('#qon + i, #qon', { force: true }); await p.waitForTimeout(800); 
  log((await get('push/prefs/' + UID + '/quiet/on')) === true, '알림 차단 시간 켜기 저장: ' + JSON.stringify(await get('push/prefs/' + UID)));
  await p.fill('#qf', '21:30'); await p.locator('#qf').dispatchEvent('change'); await p.waitForTimeout(500);
  log((await get('push/prefs/' + UID + '/quiet/from')) === '21:30' && (await get('push/prefs/' + UID + '/quiet/to')) === '07:00', '차단 시간 시작 21:30 저장, 끝 07:00 유지');
  await p.locator('#k-notice').click({ force: true }); await p.waitForTimeout(500);
  log((await get('push/prefs/' + UID + '/kinds/notice')) === false, '공지글 알림 끄기 저장');
  await p.locator('#mute').click({ force: true }); await p.waitForTimeout(500);
  log((await get('push/prefs/' + UID + '/mute')) === true && await p.locator('#vibRow.hidden').count() === 1, '조용히 받기 켜기 저장, 진동 줄은 숨김');
  await p.locator('#mute').click({ force: true }); await p.locator('#vib').click({ force: true }); await p.waitForTimeout(500);
  log((await get('push/prefs/' + UID + '/vib')) === false, '진동 끄기 저장');
  await p.click('[data-t="meow"]'); log(await p.evaluate(() => localStorage.getItem('sb_tone')) === 'meow' && await p.locator('[data-t="meow"].primary').count() === 1, '알림음 "야옹" 고르기 (이 기기에 저장)');
  await p.click('[data-t="msg"]'); log(await p.evaluate(() => localStorage.getItem('sb_tone')) === null, '기본 알림음(메시지 팝)으로 되돌리면 저장 지움');
  await p.click('[data-p="3"]'); await p.waitForTimeout(600);
  const u = await get('push/prefs/' + UID + '/until'); log(u > Date.now() + 2.9 * 3600e3 && u < Date.now() + 3.1 * 3600e3, '3시간 일시 정지 저장');
  log(await p.locator('#pst').innerText() !== '꺼짐', '일시 정지 상태 글자: ' + await p.locator('#pst').innerText());
  await p.screenshot({ path: SH + '/n3-on.png', fullPage: true });
  await p.click('[data-p="0"]'); await p.waitForTimeout(500);
  log((await get('push/prefs/' + UID + '/until')) === null, '정지 풀기');
  await p.evaluate(() => { window.__devOn = true; });
  // 폰이 답을 안 주면 (진짜 pwa.js, 허용 창이 끝나지 않는 상태)
  const c2 = await br.newContext({ ...devices['Galaxy S9+'], userAgent: 'Mozilla/5.0 (Linux; Android 15; SM-S931N) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0 Mobile Safari/537.36' });
  await c2.addInitScript(() => { window.Notification = class { static permission = 'default'; static requestPermission() { return new Promise(() => {}); } }; window.PushManager = window.PushManager || class {}; });
  const q = await c2.newPage(); await q.clock.install(); await q.goto(B + 'portal.html'); await q.waitForFunction(() => window.SBPush && window.SBPush.enable);
  await q.evaluate(() => { window.SB_VAPID_PUBLIC = window.SB_VAPID_PUBLIC || 'AAAA'; window.__r = ''; SBPush.enable(null, 'x').catch((e) => { window.__r = e.message; }); });
  await q.clock.fastForward(41000); await q.waitForFunction(() => window.__r);
  log(/"알림 허용" 단계에서 멈췄어요/.test(await q.evaluate(() => window.__r)), '폰이 답을 안 주면 어디서 멈췄는지 알려 줌');
  log(/삼성 인터넷[\s\S]*사이트 및 다운로드/.test(await q.evaluate(() => window.__r)), '삼성 인터넷이면 그 브라우저의 사이트 알림 켜는 법을 알려 줌');
  await c2.close();
  log(errs.length === 0, '화면 오류 없음' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await br.close(); console.log(fails ? `실패 ${fails}개` : '모두 통과'); process.exit(fails ? 1 : 0);
})();
