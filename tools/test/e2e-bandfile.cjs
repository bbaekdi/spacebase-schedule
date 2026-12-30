// Band 글쓰기: 엑셀 파일 첨부 시험 (가짜 드라이브 중계 사용): 고르기·걸러내기·올리기·글에 붙음·받기.
// 실행: 에뮬레이터(auth,database) + 로컬 서버(public, 8080)를 켠 뒤 node tools/test/emu-seed.mjs && node tools/test/e2e-bandfile.cjs <스크린샷 폴더>
const { chromium } = require('playwright');
const SH = process.argv[2], B = 'http://127.0.0.1:8080/', DB = 'http://127.0.0.1:9000/', NS = '?ns=spacebase-schedule-default-rtdb';
let fails = 0; const log = (ok, m) => { if (!ok) fails++; console.log((ok ? '✓ ' : '✗ ') + m); };
const put = (p, v) => fetch(DB + p + '.json' + NS, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify(v) });
const get = async (p) => (await fetch(DB + p + '.json' + NS, { headers: { Authorization: 'Bearer owner' } })).json();
(async () => {
  const SPACE = require('crypto').createHash('sha256').update('spacebase:testcode').digest('hex'), dotD = (n) => new Date(Date.now() + n * 864e5 + 9 * 3600e3).toISOString().slice(0, 10).replace(/-/g, '.');
  await put(`spaces/${SPACE}/data/groups`, [{ id: 'g1', name: 'PROJECT' }]);
  await put(`spaces/${SPACE}/data/projects`, [{ id: 'sbp1', groupId: 'g1', name: '테스트빌딩 3층 사무실', period: `${dotD(-10)}-${dotD(40)}` }]);
  const br = await chromium.launch(); const errs = [], ups = [], downs = [], trashed = [];
  const c = await br.newContext({ viewport: { width: 1280, height: 900 } });
  await c.addInitScript(() => { try { localStorage.setItem('sb_emu', '1'); localStorage.setItem('sb_auth', 'google'); localStorage.setItem('sbe_ext_later', String(Date.now())); localStorage.setItem('sb_install_later', String(Date.now())); } catch {} });
  await c.addInitScript(() => { const oc = HTMLAnchorElement.prototype.click; window.__dl = []; HTMLAnchorElement.prototype.click = function () { if (this.download) window.__dl.push(this.download); return oc.call(this); }; });
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
  const J = (o, st = 200) => ({ status: st, headers: { ...cors, 'Content-Type': 'application/json' }, body: JSON.stringify(o) });
  await c.route(/workers\.dev\//, (r) => {
    const rq = r.request(), u = new URL(rq.url());
    if (rq.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    if (u.pathname === '/drive/status') return r.fulfill(J({ ready: true }));
    if (u.pathname === '/drive/upload-doc') { const n = u.searchParams.get('name'); ups.push({ site: u.searchParams.get('site'), name: n, size: (rq.postDataBuffer() || Buffer.alloc(0)).length }); return r.fulfill(J({ id: 'docid' + ups.length + 'abcdefg', size: 1234, name: n })); }
    if (/^\/drive\/doc\//.test(u.pathname)) { downs.push(u.pathname + u.search); return r.fulfill({ status: 200, headers: { ...cors, 'Content-Type': 'application/vnd.ms-excel' }, body: 'PK-fake' }); }
    if (u.pathname === '/drive/trash-files') { trashed.push(JSON.parse(rq.postData() || '{}')); return r.fulfill(J({ trashed: 1 })); }
    return r.fulfill({ status: 503, headers: cors, body: 'test' });
  });
  const p = await c.newPage(); p.on('pageerror', (e) => errs.push(e.message)); p.on('dialog', (d) => d.accept());
  await p.goto(B + 'band.html'); await p.waitForSelector('#sbG');
  const uid = await p.evaluate(() => firebase.auth().signInWithCredential(firebase.auth.GoogleAuthProvider.credential(JSON.stringify({ sub: 'a@test.com', email: 'a@test.com', email_verified: true }))).then((r) => r.user.uid));
  await put('ws/members/' + uid, { name: '김테스트', email: 'a@test.com', joinedAt: 1 });
  await p.reload().catch(() => {}); await p.waitForLoadState(); await p.waitForSelector('.bd-empty');
  await p.click('#write'); await p.click('#wCats label:has-text("현장 사진")');
  await p.waitForSelector('#wPhotos:not(.hidden)', { timeout: 8000 });
  log(await p.locator('label[for=wDoc]').isVisible(), '현장 사진 글쓰기에 "파일 첨부" 버튼이 보임');
  // 종류는 상관없이 받고, 너무 큰 파일만 걸러냄
  const xlsx = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), Buffer.alloc(500, 1)]);
  await p.setInputFiles('#wDoc', [{ name: '견적서.xlsx', mimeType: 'application/octet-stream', buffer: xlsx }, { name: '메모.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') }, { name: '큰파일.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.alloc(11 * 1024 * 1024, 1) }]);
  await p.waitForTimeout(300);
  const shown = await p.locator('#wDocs .bd-doc span').allTextContents();
  log(shown.join() === '견적서.xlsx,메모.txt', '종류 상관없이 담기고 10MB 초과만 뺌: ' + shown.join(','));
  log(/10MB보다 커서/.test(await p.textContent('#wErr')), '뺀 이유를 알려 줌');
  await p.locator('#wDocs .bd-doc').nth(1).locator('[data-rmdoc]').click(); // 메모.txt 빼기
  await p.setInputFiles('#wDoc', [{ name: '공정표.xls', mimeType: 'application/vnd.ms-excel', buffer: Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0]), Buffer.alloc(500, 2)]) }]);
  await p.locator('#wDocs .bd-doc').nth(1).locator('[data-rmdoc]').click();
  log((await p.locator('#wDocs .bd-doc').count()) === 1, '✕ 로 파일 빼기');
  await p.setInputFiles('#wDoc', [{ name: '공정표.xls', mimeType: 'application/vnd.ms-excel', buffer: Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0]), Buffer.alloc(500, 2)]) }]);
  // 글 없이 엑셀만으로도 올릴 수 있음
  const opt = await p.locator('#fWrite select[name=site] option').evaluateAll((o) => o.map((x) => [x.value, x.textContent]));
  const siteOpt = opt.find((o) => /테스트빌딩/.test(o[1]));
  await p.selectOption('#fWrite select[name=site]', siteOpt[0]);
  await p.fill('#fWrite textarea', '견적서 올립니다'); await p.click('#wSave');
  await p.waitForSelector('.bd-post', { timeout: 10000 });
  log(ups.length === 2 && ups[0].name === '견적서.xlsx' && ups[1].name === '공정표.xls' && /테스트빌딩/.test(ups[0].site), '엑셀 2개가 현장 이름과 함께 중계로 올라감: ' + ups.map((u) => u.name + '→' + u.site).join(', '));
  const posts = Object.values((await get('board/posts')) || {}), post = posts.find((x) => x.text === '견적서 올립니다');
  log(post && post.docs && post.docs.length === 2 && post.docs[0].n === '견적서.xlsx' && /^docid/.test(post.docs[0].id) && post.docs[0].s === xlsx.length, '글에 docs(파일 번호·이름·크기)가 저장됨 — 파일 자체는 드라이브에만');
  log(await p.locator('.bd-post .bd-docchip', { hasText: '파일 2개' }).count() === 1, '목록 카드에 "📎 파일 2개"');
  await p.click('.bd-post'); await p.waitForSelector('#pBody .bd-doc');
  log((await p.locator('#pBody button.bd-doc').count()) === 2, '글 보기에 파일 받기 버튼 2개');
  const dl = p.waitForEvent('download', { timeout: 8000 });
  await p.locator('#pBody button.bd-doc').first().click();
  const d = await dl;
  const dn = await p.evaluate(() => window.__dl); // (헤드리스 크롬은 한글 파일 이름을 'download' 로 바꿔 보여 줘서, 링크에 붙인 이름을 직접 확인)
  log(dn.length === 1 && dn[0] === '견적서.xlsx' && downs.length === 1 && /n=/.test(downs[0]), '눌러서 받기: 파일 이름 그대로 내려받음 (' + dn.join() + ')');
  // ---- 글 고치기: 올려 둔 엑셀 보이기 · 빼기 · 새로 추가 ----
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  if (!(await p.locator('#dlgPost[open]').count())) await p.click('.bd-post');
  await p.waitForSelector('#pBody [data-a=edit]'); await p.click('#pBody [data-a=edit]');
  await p.waitForSelector('#dlgWrite[open] #wDocs .bd-doc');
  log((await p.locator('#wDocs .bd-doc').count()) === 2 && await p.locator('#wPhotos').isVisible(), '수정 창에 올려 둔 엑셀 2개가 보임');
  const firstId = post.docs[0].id, secondId = post.docs[1].id;
  await p.locator('#wDocs .bd-doc').first().locator('[data-rmdoc]').click();
  await p.setInputFiles('#wDoc', [{ name: '새견적.xlsx', mimeType: 'application/octet-stream', buffer: xlsx }]);
  await p.click('#wSave'); await p.waitForSelector('#dlgWrite:not([open])', { state: 'attached', timeout: 10000 });
  const post2 = Object.values((await get('board/posts')) || {}).find((x) => x.text === '견적서 올립니다');
  log(ups.length === 3 && ups[2].name === '새견적.xlsx', '새 엑셀만 올라감');
  log(trashed.length === 1 && trashed[0].ids.length === 1 && trashed[0].ids[0] === firstId, '뺀 엑셀만 드라이브 휴지통 요청: ' + JSON.stringify(trashed));
  log(post2 && post2.docs.length === 2 && post2.docs[0].id === secondId && post2.docs[1].n === '새견적.xlsx' && !!post2.editedAt, '글에는 남긴 것 + 새 것만 저장됨');
  // ---- 사진: 올려 둔 사진 보이기 · 빼기 ----
  const pid = 'phototest1';
  await put('board/posts/' + pid, { cat: 'photo', text: '사진 글', uid, name: '김테스트', at: Date.now() + 1000, site: null, siteName: '테스트빌딩 3층 사무실', commentCount: 0, photos: [{ id: 'photoidAAAAAA1', w: 10, h: 10, s: 2048 }, { id: 'photoidBBBBBB2', w: 10, h: 10, s: 2048 }, { id: 'photoidCCCCCC3', w: 10, h: 10, s: 2048 }] });
  await p.waitForSelector('.bd-post:has-text("사진 글")'); await p.click('.bd-post:has-text("사진 글")');
  await p.waitForSelector('#pBody [data-a=edit]'); await p.click('#pBody [data-a=edit]');
  await p.waitForSelector('#dlgWrite[open] #wThumbs .bd-th');
  log((await p.locator('#wThumbs .bd-th').count()) === 3, '수정 창에 올려 둔 사진 3장이 보임');
  await p.locator('#wThumbs .bd-th').nth(1).locator('[data-rm]').click();
  await p.click('#wSave'); await p.waitForSelector('#dlgWrite:not([open])', { state: 'attached', timeout: 10000 });
  const post3 = await get('board/posts/' + pid);
  log(trashed.length === 2 && trashed[1].ids.join() === 'photoidBBBBBB2' && post3.photos.length === 2 && post3.photos[1].id === 'photoidCCCCCC3', '뺀 사진만 휴지통 요청 + 글에는 2장 남음');
  log(errs.length === 0, '페이지 오류: ' + (errs.join(' | ') || '없음'));
  await br.close(); console.log(fails ? `\n실패 ${fails}개` : '\n모두 통과'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('시험 중단:', e.message); process.exit(1); });
