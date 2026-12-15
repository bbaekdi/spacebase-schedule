// 홈 종 아이콘 "안 읽은 새 글" 창 시험 (연습용 Firebase). 실행 방법은 e2e-auth.cjs 와 같음:
// 에뮬레이터(auth,database) + 로컬 서버(8080) + node tools/test/emu-seed.mjs 뒤에 node tools/test/e2e-unread.cjs <스크린샷 폴더>
const { chromium, devices } = require('playwright');
const SH = process.argv[2], B = 'http://127.0.0.1:8080/', DB = 'http://127.0.0.1:9000/', NS = '?ns=spacebase-schedule-default-rtdb';
let fails = 0; const log = (ok, m) => { if (!ok) fails++; console.log((ok ? '✓ ' : '✗ ') + m); };
const put = (path, v) => fetch(DB + path + '.json' + NS, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify(v) });
const noWn = (p) => p.evaluate(() => { const w = document.getElementById('sbWn'); if (w) w.remove(); }); // 처음 한 번 뜨는 업데이트 안내 팝업이 가리지 않게
(async () => {
  const br = await chromium.launch(); const errs = [];
  async function user(email, name, opt = {}) {
    const c = await br.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1, ...opt });
    await c.addInitScript(() => { try { localStorage.setItem('sb_emu', '1'); localStorage.setItem('sb_auth', 'google'); localStorage.setItem('sbe_ext_later', String(Date.now())); } catch {} });
    const p = await c.newPage(); p.on('pageerror', (e) => errs.push(e.message)); p.on('dialog', (d) => d.accept());
    await p.goto(B + 'band.html'); await p.waitForSelector('#sbG');
    const uid = await p.evaluate((email) => firebase.auth().signInWithCredential(firebase.auth.GoogleAuthProvider.credential(JSON.stringify({ sub: email, email, email_verified: true }))).then((r) => r.user.uid), email);
    await put('ws/members/' + uid, { name, email, joinedAt: 1 }); p.uid = uid;
    return p;
  }
  const a = await user('a@test.com', '김테스트'), b = await user('b@test.com', '이시험');
  const now = Date.now(), day = 864e5;
  await put('board/posts/p1', { cat: 'notice', title: '다른 사람 공지', text: '내용', name: '이시험', uid: b.uid, at: now - 60e3 });
  await put('board/posts/p2', { cat: 'notice', title: '내가 쓴 글', text: '내용', name: '김테스트', uid: a.uid, at: now - 120e3 });
  await put('board/posts/p3', { cat: 'as', title: '지운 글', text: '내용', name: '이시험', uid: b.uid, at: now - 180e3, deleted: true });
  await put('board/posts/p4', { cat: 'notice', title: '오래된 글', text: '내용', name: '이시험', uid: b.uid, at: now - 20 * day });
  await put('board/posts/p5', { cat: 'anon', title: '익명 글', text: '내용', at: now - 240e3 });
  await put('board/posts/p6', { cat: 'photo', siteName: '시험현장', text: '사진 1장', photos: [{ id: 'x' }], name: '이시험', uid: b.uid, at: now - 300e3 });
  await put('board/myreads/' + a.uid + '/p6', now); // p6 은 이미 읽음
  await a.goto(B + 'portal.html'); await a.waitForSelector('#unreadBell');
  await a.waitForFunction(() => !document.querySelector('#unreadBell b').hidden);
  log((await a.textContent('#unreadBell b')) === '2', '개수 2: 다른 사람 공지 + 익명 글 (내 글·지운 글·오래된 글·읽은 글은 빠짐)');
  await noWn(a); await a.click('#unreadBell'); await a.waitForSelector('#unreadDlg[open]');
  const items = await a.locator('.un-list li').allInnerTexts();
  log(items.length === 2 && /다른 사람 공지/.test(items[0]) && /익명 글/.test(items[1]), '창에 안 읽은 글 2개가 최신순으로 나옴');
  log(!/이시험/.test(items[1]), '익명 글에는 쓴 사람 이름이 안 나옴');
  if (SH) await a.screenshot({ path: SH + '/unread-pc.png' });
  await a.click('.un-list li:first-child a'); await a.waitForURL(/band\.html#post=p1/);
  await a.waitForTimeout(1500); await a.goto(B + 'portal.html'); await a.waitForSelector('#unreadBell');
  await a.waitForFunction(() => document.querySelector('#unreadBell b').textContent === '1');
  log(true, '글을 열고 홈으로 돌아오면 개수 1');
  const reads = await (await fetch(DB + 'board/myreads/' + a.uid + '.json' + NS, { headers: { Authorization: 'Bearer owner' } })).json();
  log(!!(reads && reads.p1), '읽음 기록은 Band 가 하던 그대로 남음');
  await a.evaluate(() => localStorage.setItem('bd_anon_read', JSON.stringify({ p5: 1 }))); await a.reload(); await a.waitForSelector('#unreadBell');
  await a.waitForTimeout(1500);
  log(await a.locator('#unreadBell b').isHidden(), '다 읽으면 개수 표시가 사라짐');
  await noWn(a); await a.click('#unreadBell'); log(/안 읽은 새 글이 없어요/.test(await a.locator('#unreadDlg').innerText()), '없을 때 안내 문구');
  const ph = await br.newContext({ ...devices['Pixel 7'] }); const pp = await ph.newPage();
  await ph.addInitScript(() => { try { localStorage.setItem('sb_emu', '1'); localStorage.setItem('sb_auth', 'google'); localStorage.setItem('sbe_ext_later', String(Date.now())); } catch {} });
  await pp.goto(B + 'band.html'); await pp.waitForSelector('#sbG');
  await pp.evaluate(() => firebase.auth().signInWithCredential(firebase.auth.GoogleAuthProvider.credential(JSON.stringify({ sub: 'b@test.com', email: 'b@test.com', email_verified: true }))));
  await put('board/posts/p7', { cat: 'notice', title: '폰 시험 공지', text: '내용', name: '김테스트', uid: a.uid, at: Date.now() - 5e3 });
  await pp.goto(B + 'portal.html'); await pp.waitForSelector('#unreadBell'); await pp.waitForFunction(() => !document.querySelector('#unreadBell b').hidden);
  await noWn(pp); await pp.click('#unreadBell'); await pp.waitForSelector('#unreadDlg[open]');
  log(await pp.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), '폰 화면에서 가로로 밀리지 않음');
  if (SH) await pp.screenshot({ path: SH + '/unread-phone.png' });
  await pp.click('.un-all'); await pp.waitForFunction(() => document.querySelector('#unreadBell b').hidden);
  log(/안 읽은 새 글이 없어요/.test(await pp.locator('#unreadDlg').innerText()), '모두 읽음: 개수가 사라지고 창에 안내 문구');
  const rb = await (await fetch(DB + 'board/myreads/' + b.uid + '.json' + NS, { headers: { Authorization: 'Bearer owner' } })).json();
  log(!!(rb && rb.p7 && rb.p2 && !rb.p5), '모두 읽음: 일반 글은 서버에 읽음 기록, 익명 글은 서버에 안 남김');
  log(await pp.evaluate(() => !!JSON.parse(localStorage.getItem('bd_anon_read') || '{}').p5), '모두 읽음: 익명 글은 이 기기에만 기록');
  log(errs.length === 0, '화면 오류 없음' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await br.close(); console.log(fails ? `\n실패 ${fails}개` : '\n모두 통과'); process.exit(fails ? 1 : 0);
})();
