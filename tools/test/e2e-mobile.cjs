// 휴대폰 화면 시험 (연습용 Firebase): 주간 스케줄도 메뉴가 아래에 있는지, 화면 확대는 막고 Band 사진 크게 보기만 확대되는지.
// 실행: 에뮬레이터(auth,database) + 로컬 서버(public, 8080)를 켠 뒤 node tools/test/emu-seed.mjs && node tools/test/e2e-mobile.cjs <스크린샷 폴더>
const { chromium, devices } = require('playwright');
const SH = process.argv[2], B = 'http://127.0.0.1:8080/', DB = 'http://127.0.0.1:9000/', NS = '?ns=spacebase-schedule-default-rtdb';
let fails = 0; const log = (ok, m) => { if (!ok) fails++; console.log((ok ? '✓ ' : '✗ ') + m); };
const put = (p, v) => fetch(DB + p + '.json' + NS, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify(v) });
(async () => {
  const br = await chromium.launch(); const errs = [];
  const c = await br.newContext({ ...devices['iPhone 13'] });
  await c.addInitScript(() => { try { localStorage.setItem('sb_emu', '1'); localStorage.setItem('sb_auth', 'google'); localStorage.setItem('sb_install_later', String(Date.now())); } catch {} });
  const p = await c.newPage(); p.on('pageerror', (e) => errs.push(p.url().split('/').pop() + ': ' + e.message));
  // 1) 주간 스케줄: 메뉴는 아래
  await p.goto(B + 'index.html'); await p.waitForSelector('.wsbottom', { state: 'attached' });
  const vis = (s) => p.evaluate((s) => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(); return getComputedStyle(e).display !== 'none' && r.height > 0; }, s);
  log(await vis('.wsbottom') && !(await vis('.wsnav nav')), '주간 스케줄(휴대폰): 메뉴가 아래에 있고 위쪽 메뉴 글자는 없음');
  const bot = await p.evaluate(() => { const r = document.querySelector('.wsbottom').getBoundingClientRect(); return Math.round(window.innerHeight - r.bottom); });
  log(bot === 0, '아래 메뉴가 화면 맨 아래에 붙어 있음');
  log((await p.locator('.wsbottom a').allInnerTexts()).join('|') === 'Home|Weekly Schedule|Calendar|Band|Design|Site', '아래 메뉴 6개: ' + (await p.locator('.wsbottom a').allInnerTexts()).join(' / '));
  log((await p.locator('.wsbottom a.on').innerText()) === 'Weekly Schedule', '지금 화면(Weekly Schedule)이 표시됨');
  await p.screenshot({ path: SH + '/m1-schedule.png' });
  // 데스크톱 폭에서는 아래 메뉴 없음
  await p.setViewportSize({ width: 1200, height: 800 }); await p.waitForTimeout(200);
  log(!(await vis('.wsbottom')) && await vis('.wsnav nav'), '넓은 화면(PC): 아래 메뉴 없이 위쪽 메뉴');
  await p.setViewportSize({ width: 390, height: 844 });
  // 2) 확대 막기
  for (const f of ['index', 'portal', 'calendar', 'band', 'site', 'members', 'login', 'guide', 'privacy']) {
    const m = await p.goto(B + f + '.html').then(() => p.evaluate(() => (document.querySelector('meta[name=viewport]') || {}).content || ''));
    // 위클리 스케줄(index)은 두 손가락으로 벌려 확대할 수 있게 일부러 열어 둔다 (릴리즈 노트 참고). 나머지 화면은 확대를 막는다.
    if (f === 'index') log(!/user-scalable=no/.test(m) && /maximum-scale=([2-9]|\d\d)/.test(m), f + ': 위클리 스케줄은 확대 허용');
    else log(/user-scalable=no/.test(m) && /maximum-scale=1/.test(m), f + ': 확대 막는 설정');
  }
  const ta = await p.evaluate(() => getComputedStyle(document.documentElement).touchAction);
  log(ta === 'pan-x pan-y', '두 손가락 확대·두 번 눌러 확대 막기 (touch-action: ' + ta + ')');
  // 3) 사진 크게 보기만 확대 가능 (Band)
  await p.goto(B + 'band.html'); await p.waitForSelector('#sbG');
  const uid = await p.evaluate(() => firebase.auth().signInWithCredential(firebase.auth.GoogleAuthProvider.credential(JSON.stringify({ sub: 'm@test.com', email: 'm@test.com', email_verified: true }))).then((r) => r.user.uid));
  await put('ws/members/' + uid, { name: '김테스트', email: 'm@test.com', joinedAt: 1 });
  await p.reload().catch(() => {}); await p.waitForLoadState(); await p.waitForSelector('#list');
  const lbTa = await p.evaluate(() => {
    const d = document.querySelector('#dlgPhoto'), img = document.querySelector('#lbImg');
    img.src = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#69c"/></svg>');
    d.showModal(); return getComputedStyle(document.querySelector('.bd-lbimg')).touchAction;
  });
  log(lbTa === 'none', '사진 크게 보기 창은 확대·이동을 직접 처리함 (touch-action: ' + lbTa + ')');
  const touch = (type, pts) => p.evaluate(({ type, pts }) => {
    const img = document.querySelector('#lbImg');
    const mk = (q) => new Touch({ identifier: q[2], target: img, clientX: q[0], clientY: q[1] });
    const list = pts.map(mk);
    img.dispatchEvent(new TouchEvent(type, { touches: type === 'touchend' ? [] : list, changedTouches: list, bubbles: true, cancelable: true }));
  }, { type, pts });
  const tf = () => p.evaluate(() => document.querySelector('#lbWrap').style.transform || '');
  await touch('touchstart', [[150, 400, 1], [250, 400, 2]]);
  await touch('touchmove', [[100, 400, 1], [300, 400, 2]]);
  const t1 = await tf(); await touch('touchend', [[100, 400, 1], [300, 400, 2]]);
  { const r = await p.evaluate(() => { const i = document.querySelector('#lbImg').getBoundingClientRect(), b = document.querySelector('.bd-lbimg'), o = getComputedStyle(b).overflow; return { w: i.width, vw: window.innerWidth, o }; });
    log(r.w > r.vw && r.o === 'visible', '사진 자체가 커짐: 확대한 사진 폭 ' + Math.round(r.w) + 'px > 화면 폭 ' + r.vw + 'px (사진 상자 안에 갇히지 않음)'); }
  log(/scale\(2/.test(t1), '사진: 두 손가락을 벌리면 확대됨 (' + t1 + ')');
  await touch('touchstart', [[200, 400, 1]]); await touch('touchmove', [[240, 430, 1]]); const t2 = await tf(); await touch('touchend', [[240, 430, 1]]);
  log(/translate\(40px, 30px\)/.test(t2), '사진: 확대한 뒤 한 손가락으로 움직임');
  await touch('touchstart', [[150, 400, 1], [250, 400, 2]]); await touch('touchmove', [[200, 400, 1], [210, 400, 2]]); await touch('touchend', [[200, 400, 1], [210, 400, 2]]);
  log((await tf()) === '', '사진: 오므리면 원래 크기로 돌아옴');
  await touch('touchstart', [[200, 400, 1]]); await touch('touchend', [[200, 400, 1]]); await touch('touchstart', [[200, 400, 1]]); await touch('touchend', [[200, 400, 1]]);
  log(/scale\(2\.5\)/.test(await tf()), '사진: 두 번 누르면 확대');
  await touch('touchstart', [[200, 400, 1]]); await touch('touchend', [[200, 400, 1]]); await touch('touchstart', [[200, 400, 1]]); await touch('touchend', [[200, 400, 1]]);
  log((await tf()) === '', '사진: 다시 두 번 누르면 원래대로');
  await p.screenshot({ path: SH + '/m2-photo.png' });
  const real = errs.filter((x) => !x.startsWith('login.html')); // 로그인 화면은 시험용 서버에 /api 가 없어 나는 오류라 뺌
  log(real.length === 0, '페이지 오류: ' + (real.join(' | ') || '없음'));
  await br.close(); console.log(fails ? `\n실패 ${fails}개` : '\n모두 통과'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('시험 중단:', e.message); process.exit(1); });
