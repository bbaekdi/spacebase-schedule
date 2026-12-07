// Band "현장 사진" 현장별 앨범(폴더) 화면 시험 (연습용 Firebase + 가짜 드라이브). 실행 방법은 e2e-band.cjs 와 같음:
// node tools/test/emu-seed.mjs && node tools/test/e2e-folder.cjs <스크린샷 폴더>
const { chromium, devices } = require('playwright');
const SH = process.argv[2], B = 'http://127.0.0.1:8080/', DB = 'http://127.0.0.1:9000/', NS = '?ns=spacebase-schedule-default-rtdb';
let fails = 0; const log = (ok, m) => { if (!ok) fails++; console.log((ok ? '✓ ' : '✗ ') + m); };
const put = (p, v) => fetch(DB + p + '.json' + NS, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify(v) });
const TINY = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');
(async () => {
  // 화면 확인용 색깔 사진 6장 (가짜 드라이브가 번호에 따라 돌려줌)
  const mkb = await chromium.launch(), mkp = await mkb.newPage();
  const IMGS = (await mkp.evaluate(() => [0, 1, 2, 3, 4, 5].map((n) => { const c = document.createElement('canvas'); c.width = 400; c.height = 300; const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 400, 300); g.addColorStop(0, `hsl(${n * 55} 45% 70%)`); g.addColorStop(1, `hsl(${n * 55 + 40} 40% 40%)`); x.fillStyle = g; x.fillRect(0, 0, 400, 300); x.fillStyle = 'rgba(255,255,255,.55)'; x.fillRect(40 + n * 20, 150, 140, 110); x.fillRect(230, 80 + n * 10, 110, 150); return c.toDataURL('image/jpeg', 0.8).split(',')[1]; }))).map((b) => Buffer.from(b, 'base64'));
  await mkb.close();
  const SPACE = require('crypto').createHash('sha256').update('spacebase:testcode').digest('hex');
  await put(`spaces/${SPACE}/data/groups`, [{ id: 'g1', name: 'PROJECT' }]);
  await put(`spaces/${SPACE}/data/projects`, [{ id: 'sbp1', groupId: 'g1', name: '연습빌딩 3층', period: '2026.11.01-2027.01.30' }, { id: 'sbp2', groupId: 'g1', name: '연습카페', period: '2026.10.01-2027.02.28' }]);
  const now = Date.now(), D = 864e5, ph = (n, k) => Array.from({ length: n }, (_, i) => ({ id: `FAKE${k}${i}`, w: 1, h: 1, s: 900 }));
  await put('board/posts', {
    p1: { cat: 'photo', site: 'sbp1', siteName: '연습빌딩 3층', text: '금일 작업종료', uid: 'x', name: '김테스트', at: now - 1 * D, photos: ph(5, 'a'), docs: [{ id: 'DOC1', n: '공정표.xlsx', s: 20480 }] },
    p2: { cat: 'photo', site: 'sbp1', siteName: '연습빌딩 3층', text: '천장 작업', uid: 'x', name: '이시험', at: now - 3 * D, photos: ph(3, 'b') },
    p3: { cat: 'photo', site: 'sbp2', siteName: '연습카페', text: '바닥 마감', uid: 'x', name: '박연습', at: now - 6 * D, photos: ph(4, 'c') },
    p4: { cat: 'photo', siteName: '예전 현장(이름만)', text: '예전 글', uid: 'x', name: '박연습', at: now - 30 * D, photos: ph(2, 'd') },
  });
  const br = await chromium.launch(); const errs = [];
  async function user(opt) {
    const c = await br.newContext({ deviceScaleFactor: 1, ...opt });
    await c.addInitScript(() => { try { localStorage.setItem('sb_emu', '1'); localStorage.setItem('sb_auth', 'google'); localStorage.setItem('sbe_ext_later', String(Date.now())); localStorage.setItem('sb_install_later', String(Date.now())); } catch {} });
    await c.route('**/drive/**', (r) => { const u = new URL(r.request().url()), h = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type' };
      if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: h });
      if (u.pathname === '/drive/status') return r.fulfill({ status: 200, headers: { ...h, 'Content-Type': 'application/json' }, body: '{"ready":true}' });
      if (u.pathname.startsWith('/drive/photo/')) return r.fulfill({ status: 200, headers: { ...h, 'Content-Type': 'image/jpeg' }, body: IMGS[[...u.pathname].reduce((h, ch) => h + ch.charCodeAt(0), 0) % 6] });
      return r.fulfill({ status: 404, headers: h, body: 'nf' }); });
    const p = await c.newPage(); p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(B + 'band.html'); await p.waitForSelector('#sbG');
    const email = 'f@test.com', uid = await p.evaluate((email) => firebase.auth().signInWithCredential(firebase.auth.GoogleAuthProvider.credential(JSON.stringify({ sub: email, email, email_verified: true }))).then((r) => r.user.uid), email);
    await put('ws/members/' + uid, { name: '김테스트', email, joinedAt: 1 }); await put('ws/admins/' + uid, true);
    await p.reload().catch(() => {}); await p.waitForLoadState(); return p;
  }
  for (const [tag, opt] of [['pc', { viewport: { width: 1280, height: 860 } }], ['phone', { ...devices['Pixel 7'] }]]) {
    const a = await user(opt);
    await a.waitForSelector('.bd-post'); await a.click('#cats button[data-k=photo]');
    await a.waitForSelector('.bd-folder');
    log((await a.locator('.bd-folder').count()) === 3, `[${tag}] 현장 폴더 3개 (연습빌딩·연습카페·이름만 있는 예전 현장)`);
    const t = await a.locator('.bd-folder').first().innerText();
    log(/연습빌딩 3층/.test(t) && /8장/.test(t) && /문서 1/.test(t), `[${tag}] 폴더 카드: 이름·장수·문서 (${t.replace(/\n/g, ' / ')})`);
    await a.waitForTimeout(600); await a.screenshot({ path: `${SH}/folder-${tag}-1.png` });
    await a.click('.bd-folder >> nth=0');
    await a.waitForSelector('.bd-atabs');
    log(/^글/.test(await a.locator('.bd-atabs button').first().innerText()) && (await a.locator('.bd-atabs button.on').innerText()).startsWith('글'), `[${tag}] 탭 순서 글·사진·문서, 글이 먼저 열림`);
    await a.click('[data-at=p]'); await a.waitForTimeout(600);
    log((await a.locator('.bd-agrid .bd-phi').count()) === 8, `[${tag}] 현장 안 사진 8장 모아보임`);
    await a.screenshot({ path: `${SH}/folder-${tag}-2.png` });
    await a.click('.bd-agrid .bd-phi >> nth=1'); await a.waitForSelector('#dlgPhoto[open]'); log(/2 \/ 8/.test(await a.locator('#lbCnt').innerText()), `[${tag}] 크게 보기가 8장 전체를 넘겨 봄`); await a.keyboard.press('Escape');
    await a.click('[data-at=d]'); log((await a.locator('.bd-docrow').count()) === 1 && /공정표\.xlsx/.test(await a.locator('.bd-docrow').innerText()), `[${tag}] 문서 탭에 엑셀 보임`);
    await a.screenshot({ path: `${SH}/folder-${tag}-3.png` });
    await a.click('[data-at=t]'); log((await a.locator('.bd-post').count()) === 2, `[${tag}] 글 탭에 글 2개`); await a.screenshot({ path: `${SH}/folder-${tag}-4.png` });
    await a.click('.bd-back'); await a.waitForSelector('.bd-folder');
    await a.click('.bd-folder:has-text("예전 현장") '); await a.waitForSelector('.bd-atabs'); await a.click('[data-at=p]');
    log((await a.locator('.bd-fback').count()) === 1 && (await a.locator('.bd-agrid .bd-phi').count()) === 2, `[${tag}] 이름만 있는 예전 현장 폴더도 열림`);
    await a.click('[data-fback]'); await a.waitForSelector('.bd-folder');
    await a.click('[data-fsort=name]'); log(/연습빌딩|연습카페|예전/.test(await a.locator('.bd-folder').first().innerText()), `[${tag}] 이름 순 정렬 눌러짐`);
    await a.close();
  }
  log(errs.length === 0, '화면 오류 없음' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await br.close(); process.exit(fails ? 1 : 0);
})();
