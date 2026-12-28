// Band 익명게시판 화면 시험 (연습용 Firebase). 실행 방법은 e2e-band.cjs 와 같음:
// 에뮬레이터 + 로컬 서버를 켠 뒤 node tools/test/emu-seed.mjs && node tools/test/e2e-anon.cjs <스크린샷 폴더>
// 삭제 중계(worker/anon.js)는 실제 코드를 그대로 불러 와서 브라우저의 요청에 답하게 한다 (시험용 로그인만 건너뜀).
const { chromium } = require('playwright');
const path = require('path');
const SH = process.argv[2], B = 'http://127.0.0.1:8080/', DB = 'http://127.0.0.1:9000/', NS = '?ns=spacebase-schedule-default-rtdb';
let fails = 0; const log = (ok, m) => { if (!ok) fails++; console.log((ok ? '✓ ' : '✗ ') + m); };
const put = (p, v) => fetch(DB + p + '.json' + NS, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify(v) });
const get = async (p) => (await fetch(DB + p + '.json' + NS, { headers: { Authorization: 'Bearer owner' } })).json();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const { anon } = await import(path.resolve(__dirname, '../../worker/anon.js'));
  const br = await chromium.launch(); const errs = [], pushed = [];
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
  async function user(email, name, admin) {
    const c = await br.newContext({ viewport: { width: 1280, height: 860 } });
    await c.addInitScript(() => { try { localStorage.setItem('sb_emu', '1'); localStorage.setItem('sb_auth', 'google'); localStorage.setItem('sbe_ext_later', String(Date.now())); localStorage.setItem('sb_install_later', String(Date.now())); } catch {} });
    const me = { uid: null };
    await c.route('**/anon/*', async (r) => { // 실제 중계 코드로 답함
      if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
      const url = new URL(r.request().url()), env = { TEST_DB: 'http://127.0.0.1:9000', FIREBASE_SERVICE_ACCOUNT: '{"private_key":"test-only"}', TEST_UID: me.uid };
      const res = await anon(new Request(url, { method: 'POST', body: r.request().postData() }), env, url, (b, st = 200) => new Response(b, { status: st }));
      return r.fulfill({ status: res.status, headers: cors, body: await res.text() });
    });
    await c.route('**/push/notify', async (r) => { if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors }); pushed.push(JSON.parse(r.request().postData() || '{}').post); return r.fulfill({ status: 200, headers: cors, body: '{}' }); });
    await c.route('**/drive/status', (r) => r.fulfill({ status: 200, headers: { ...cors, 'Content-Type': 'application/json' }, body: '{"ready":true}' }));
    const p = await c.newPage(); p.on('pageerror', (e) => errs.push(e.message)); p.on('dialog', (d) => d.accept());
    await p.goto(B + 'band.html'); await p.waitForSelector('#sbG');
    me.uid = await p.evaluate((email) => firebase.auth().signInWithCredential(firebase.auth.GoogleAuthProvider.credential(JSON.stringify({ sub: email, email, email_verified: true }))).then((r) => r.user.uid), email);
    await put('ws/members/' + me.uid, { name, email, joinedAt: 1 }); if (admin) await put('ws/admins/' + me.uid, true);
    await p.reload().catch(() => {}); await p.waitForLoadState(); p.me = me; p.ctx = c; return p;
  }
  const posts = async () => Object.entries((await get('board/posts')) || {});
  const a = await user('a@test.com', '김테스트', true);
  await a.waitForSelector('.bd-empty');

  // ---- 게시판 이름 ----
  const tabs = await a.locator('#cats button').allInnerTexts();
  log(tabs.join('|') === '전체|현장 사진|A/S|프로젝트|공지글|업데이트 요청|익명게시판', `게시판: ${tabs.join(' / ')} ("공지·자유글"이 공지글과 익명게시판으로 나뉨)`);

  // ---- 익명 글쓰기 ----
  await a.click('#write'); await a.waitForSelector('#dlgWrite[open]'); await a.click('#wCats label:has-text("익명게시판")');
  log(/이 기기에서만 내 글을 고치고 지울 수 있어요/.test(await a.locator('.bd-anonnote').innerText()) && await a.locator('label[for=wDoc]').isHidden(), '익명게시판을 고르면 안내가 나오고 엑셀 첨부는 없음 (사진은 올릴 수 있음)');
  await a.evaluate(() => { const t = document.querySelector('#fWrite [name=title]'); if (t && !t.classList.contains('hidden') && !t.value) t.value = '시험 제목'; }); await a.fill('#fWrite textarea', '익명으로 쓴 첫 글입니다'); await a.screenshot({ path: SH + '/an1-write.png' }); await a.click('#wSave');
  await a.waitForSelector('.bd-post:has-text("익명으로 쓴 첫 글")');
  const [aid, ap] = (await posts()).find(([, v]) => v.text === '익명으로 쓴 첫 글입니다');
  const raw = JSON.stringify(ap);
  log(ap.title === '시험 제목' && (await a.locator('.bd-post:has-text("익명으로 쓴 첫 글") .bd-ptitle', { hasText: '시험 제목' }).count()) === 1, '익명 글: 제목이 저장되고 카드에 굵게 보임');
  await a.screenshot({ path: SH + '/an1-list.png' });
  log(!('uid' in ap) && !('name' in ap) && !raw.includes('김테스트') && !raw.includes(a.me.uid), '저장된 익명 글에는 쓴 사람 번호(uid)·이름이 없음');
  log(!aid.startsWith('-') && aid.length >= 16, `글 번호가 시각이 드러나는 번호가 아님 (${aid.slice(0, 4)}…)`);
  log(ap.at % 300000 === 0 && Math.abs(Date.now() - ap.at) < 15 * 60e3 && /^[0-9a-f]{64}$/.test(ap.dh), '글 시각은 5분 단위로 뭉뚱그려 저장, 삭제 열쇠는 암호(64자)만 저장');
  await sleep(800); log(pushed.includes(aid), '새 글 알림 요청이 감');
  log((await a.locator('.bd-post:has-text("익명으로 쓴 첫 글") .bd-meta b').innerText()) === '익명' && (await a.locator('.bd-post:has-text("익명으로 쓴 첫 글") .bd-chip').innerText()) === '익명게시판', '글 카드: 이름 자리에 "익명", 게시판 "익명게시판"');
  const ls = await a.evaluate(() => localStorage.getItem('bd_anon'));
  log(ls && Object.keys(JSON.parse(ls)).some((k) => k === 'p:' + aid) && !ls.includes(ap.dh), '삭제 열쇠는 이 기기에만 저장됨 (서버에는 암호만)');

  // ---- 읽기·새 글 표시·댓글 (다른 직원) ----
  const b = await user('b@test.com', '이시험', false);
  await b.click('#cats button:has-text("익명게시판")'); await b.waitForSelector('.bd-post:has-text("익명으로 쓴 첫 글")');
  log((await b.locator('.bd-post:has-text("익명으로 쓴 첫 글") .bd-new').count()) === 1, '다른 직원 화면: 익명 글에 "새 글" 표시');
  await b.click('.bd-post:has-text("익명으로 쓴 첫 글") .bd-text'); await b.waitForSelector('#dlgPost[open]');
  log((await b.locator('#pBody .bd-meta b').innerText()) === '익명' && (await b.locator('#pBody [data-a]').count()) === 0, '글 보기: 쓴 사람은 "익명", 남의 익명 글에는 수정·삭제 버튼 없음');
  await sleep(500);
  const mr = (await get('board/myreads/' + b.me.uid)) || {};
  log(!(aid in mr), '익명 글은 서버에 "누가 언제 읽었나"를 남기지 않음');
  await b.fill('#fCmt input', '익명 댓글입니다'); await b.click('#fCmt button'); await b.waitForSelector('.bd-cmts li[data-cid]');
  const cm = Object.entries((await get('board/comments/' + aid)) || {}), [bcid, bc] = cm[0] || [];
  log(cm.length === 1 && !('uid' in bc) && !('name' in bc) && !JSON.stringify(bc).includes('이시험') && bc.at % 60000 === 0 && /^[0-9a-f]{64}$/.test(bc.dh) && !bcid.startsWith('-'), '익명 댓글에도 쓴 사람 정보가 없고 시각은 분 단위, 번호는 무작위');
  log((await b.locator('.bd-cmts li .who b').innerText()) === '익명' && (await b.locator('.bd-cmts li [data-a=cdel]').count()) === 1, '댓글: "익명", 쓴 기기(이 직원)에는 삭제 버튼');
  for (let i = 0; i < 40 && (await get('board/posts/' + aid + '/commentCount')) !== 1; i++) await sleep(100); // 댓글 수는 댓글이 보인 뒤에 따로 저장된다
  log((await get('board/posts/' + aid + '/commentCount')) === 1, '댓글 수 1');
  await b.screenshot({ path: SH + '/an2-post.png' });
  await b.click('#dlgPost [data-close]');
  await b.reload().catch(() => {}); await b.waitForSelector('.bd-post'); await b.click('#cats button:has-text("익명게시판")');
  log((await b.locator('.bd-post:has-text("익명으로 쓴 첫 글") .bd-new').count()) === 0, '읽은 글은 새로고침해도 "새 글" 표시가 없음 (이 기기에만 기억)');

  // ---- 지우기 ----
  await a.click('.bd-post:has-text("익명으로 쓴 첫 글") .bd-text'); await a.waitForSelector('#dlgPost[open]');
  log((await a.locator('.bd-cmts li [data-a=cdel]').count()) === 1, '관리자는 모든 익명 댓글을 지울 수 있음 (누가 썼는지는 모름)');
  await a.click('#dlgPost [data-close]');
  await b.click('.bd-post:has-text("익명으로 쓴 첫 글") .bd-text'); await b.waitForSelector('#dlgPost[open] [data-a=cdel]');
  await b.click('#pBody [data-a=cdel]'); await b.waitForFunction(() => !document.querySelector('.bd-cmts li[data-cid]'));
  await sleep(400);
  log((await get('board/comments/' + aid)) === null && (await get('board/posts/' + aid + '/commentCount')) === 0, '쓴 사람(이 기기)이 자기 익명 댓글을 직접 지움 (댓글 수도 줄어듦)');
  await b.click('#dlgPost [data-close]');
  // b 가 쓴 익명 글
  await b.click('#write'); await b.waitForSelector('#dlgWrite[open]'); await b.click('#wCats label:has-text("익명게시판")'); await b.evaluate(() => { const t = document.querySelector('#fWrite [name=title]'); if (t && !t.classList.contains('hidden') && !t.value) t.value = '시험 제목'; }); await b.fill('#fWrite textarea', '두 번째 익명 글'); await b.click('#wSave');
  await b.waitForSelector('.bd-post:has-text("두 번째 익명 글")');
  const [bid] = (await posts()).find(([, v]) => v.text === '두 번째 익명 글');
  // ---- 고치기: 쓴 사람(이 기기)만 ----
  const bBefore = await get('board/posts/' + bid);
  await b.click('.bd-post:has-text("두 번째 익명 글") .bd-text'); await b.waitForSelector('#dlgPost[open]');
  log((await b.locator('#pBody [data-a]').allInnerTexts()).join('|') === '수정|삭제 (내가 쓴 글)', '쓴 기기에서는 "수정"과 "삭제 (내가 쓴 글)" 버튼');
  await b.click('#pBody [data-a=edit]'); await b.waitForSelector('#dlgWrite[open]');
  log((await b.locator('#wCats label').allInnerTexts()).join() === '익명게시판' && (await b.inputValue('#fWrite textarea')) === '두 번째 익명 글' && await b.locator('#wPhotos').isHidden(), '수정 창: 익명게시판 그대로(다른 게시판으로 못 옮김), 내용이 채워져 있고 사진 칸 없음');
  await b.evaluate(() => { const t = document.querySelector('#fWrite [name=title]'); if (t && !t.classList.contains('hidden') && !t.value) t.value = '시험 제목'; }); await b.fill('#fWrite textarea', '두 번째 익명 글 (고침)'); await b.click('#wSave'); await b.waitForFunction(() => !document.querySelector('#dlgWrite').open);
  await b.waitForSelector('.bd-post:has-text("(고침)")'); await sleep(300);
  const bAfter = await get('board/posts/' + bid);
  log(bAfter.text === '두 번째 익명 글 (고침)' && bAfter.edited === true && !('editedAt' in bAfter) && bAfter.at === bBefore.at && bAfter.dh === bBefore.dh && !('uid' in bAfter) && !('name' in bAfter), '고치면 내용만 바뀜 (고친 시각·쓴 사람 정보는 저장 안 함, "수정됨" 표시만)');
  log(/수정됨/.test(await b.locator('.bd-post:has-text("(고침)") .bd-meta').innerText()), '글 카드에 "수정됨" 표시');
  await b.screenshot({ path: SH + '/an4-edited.png' });
  await a.reload().catch(() => {}); await a.waitForSelector('.bd-post'); await a.click('#cats button:has-text("익명게시판")');
  await a.click('.bd-post:has-text("두 번째 익명 글") .bd-text'); await a.waitForSelector('#dlgPost[open]');
  log((await a.locator('#pBody [data-a=del]').innerText()) === '삭제' && (await a.locator('#pBody [data-a=edit]').count()) === 0, '관리자는 남의 익명 글을 삭제만 할 수 있음 (수정 버튼 없음, "내가 쓴 글" 아님)');
  await a.click('#pBody [data-a=del]'); await a.waitForFunction(() => !document.querySelector('#dlgPost').open);
  const del = await get('board/posts/' + bid + '/deleted');
  log(del && del.name === '김테스트' && !('uid' in ((await get('board/posts/' + bid)) || {})), '관리자 삭제는 휴지통으로 (삭제한 사람은 관리자, 쓴 사람은 여전히 모름)');
  await a.goto(B + 'band.html#trash'); await a.waitForSelector('.bd-trashed:has-text("두 번째 익명 글")');
  log(/익명/.test(await a.locator('.bd-trashed:has-text("두 번째 익명 글") .bd-meta').innerText()) && (await a.locator('.bd-trashed:has-text("두 번째 익명 글") [data-tr=restore]').count()) === 1, '휴지통: 쓴 사람 자리에 "익명", 관리자는 되돌리기 가능');
  await a.click('.bd-trashed:has-text("두 번째 익명 글") [data-tr=restore]'); await a.waitForFunction(() => !document.querySelector('.bd-trashed'));
  await a.goto(B + 'band.html'); await a.waitForSelector('.bd-post'); await a.click('#cats button:has-text("익명게시판")');
  // 쓴 사람이 자기 글 직접 삭제 (a 가 쓴 첫 글)
  await a.click('.bd-post:has-text("익명으로 쓴 첫 글") .bd-text'); await a.waitForSelector('#dlgPost[open]');
  log(/내가 쓴 글/.test(await a.locator('#pBody [data-a=del]').innerText()), '쓴 기기에서는 "삭제 (내가 쓴 글)" 버튼');
  await a.click('#pBody [data-a=del]'); await a.waitForFunction(() => !document.querySelector('#dlgPost').open); await sleep(500);
  log((await get('board/posts/' + aid)) === null, '쓴 사람이 직접 삭제하면 글이 바로 지워짐');
  // 기기 기록을 지우면 못 지움
  await b.evaluate(() => localStorage.removeItem('bd_anon')); await b.reload().catch(() => {}); await b.waitForSelector('.bd-post'); await b.click('#cats button:has-text("익명게시판")');
  await b.click('.bd-post:has-text("두 번째 익명 글") .bd-text'); await b.waitForSelector('#dlgPost[open]');
  log((await b.locator('#pBody [data-a]').count()) === 0, '브라우저 기록을 지우면(열쇠를 잃으면) 내 글이라도 지울 수 없음 (관리자에게 부탁)');
  await b.click('#dlgPost [data-close]');

  // ---- 공지글은 그대로 이름이 보임 ----
  await a.click('#write'); await a.waitForSelector('#dlgWrite[open]'); await a.click('#wCats label:has-text("공지글")'); await a.evaluate(() => { const t = document.querySelector('#fWrite [name=title]'); if (t && !t.classList.contains('hidden') && !t.value) t.value = '시험 제목'; }); await a.fill('#fWrite textarea', '공지입니다'); await a.click('#wSave');
  await a.waitForSelector('.bd-post:has-text("공지입니다")');
  const nt = (await posts()).find(([, v]) => v.text === '공지입니다');
  log(nt && nt[1].uid === a.me.uid && nt[1].name === '김테스트' && nt[1].cat === 'notice', '공지글은 예전처럼 쓴 사람 이름이 저장·표시됨');
  await a.click('#cats button:has-text("전체")'); await a.waitForTimeout(400);
  log((await a.locator('.bd-post:has-text("두 번째 익명 글") .bd-meta b').innerText()) === '익명', '"전체"에서도 익명 글은 이름이 "익명"');
  await a.screenshot({ path: SH + '/an3-list.png' });

  console.log('\n페이지 오류:', errs.length ? errs.join('\n') : '없음');
  console.log(fails ? `실패 ${fails}개` : '모두 통과');
  await br.close(); process.exit(fails || errs.length ? 1 : 0);
})().catch((e) => { console.error('시험 중단:', e.message); process.exit(1); });
