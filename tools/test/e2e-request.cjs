// Band "업데이트 요청" 게시판 화면 시험 (연습용 Firebase). 실행 방법은 e2e-calendar.cjs 와 같음.
const { chromium } = require('playwright');
const SH = process.argv[2], B = 'http://127.0.0.1:8080/', DB = 'http://127.0.0.1:9000/', NS = '?ns=spacebase-schedule-default-rtdb';
let fails = 0; const log = (ok, m) => { if (!ok) fails++; console.log((ok ? '✓ ' : '✗ ') + m); };
const put = (p, v) => fetch(DB + p + '.json' + NS, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify(v) });
const get = async (p) => (await fetch(DB + p + '.json' + NS, { headers: { Authorization: 'Bearer owner' } })).json();
(async () => {
  const br = await chromium.launch(); const errs = [], pushed = [];
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
  async function user(email, name, admin) {
    const c = await br.newContext({ viewport: { width: 1280, height: 860 } });
    await c.addInitScript(() => { try { localStorage.setItem('sb_emu', '1'); localStorage.setItem('sb_auth', 'google'); localStorage.setItem('sbe_ext_later', String(Date.now())); localStorage.setItem('sb_install_later', String(Date.now())); } catch {} });
    await c.route('**/push/notify', (r) => { if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors }); pushed.push(JSON.parse(r.request().postData() || '{}').post); return r.fulfill({ status: 200, headers: cors, body: '{}' }); });
    await c.route('**/drive/status', (r) => r.fulfill({ status: 200, headers: { ...cors, 'Content-Type': 'application/json' }, body: '{"ready":true}' }));
    const p = await c.newPage(); p.on('pageerror', (e) => errs.push(e.message)); p.on('dialog', (d) => d.accept());
    await p.goto(B + 'band.html'); await p.waitForSelector('#sbG');
    const uid = await p.evaluate((email) => firebase.auth().signInWithCredential(firebase.auth.GoogleAuthProvider.credential(JSON.stringify({ sub: email, email, email_verified: true }))).then((r) => r.user.uid), email);
    await put('ws/members/' + uid, { name, email, joinedAt: 1 }); if (admin) await put('ws/admins/' + uid, true);
    await p.reload().catch(() => {}); await p.waitForLoadState(); await p.waitForSelector('#list'); return p;
  }
  const m = await user('m@test.com', '이시험', false);
  const tabs = (await m.locator('#cats button').allInnerTexts()).join('|');
  log(tabs === '전체|현장 사진|A/S|프로젝트|공지글|업데이트 요청|익명게시판', '게시판 탭: ' + tabs);
  await m.click('#write'); await m.waitForSelector('#dlgWrite[open]'); await m.click('#wCats label:has-text("업데이트 요청")');
  log(await m.locator('#fWrite [name=title]').isVisible(), '업데이트 요청: 제목 칸이 보임');
  await m.fill('#fWrite [name=text]', '표가 휴대폰에서 잘려요'); await m.click('#wSave');
  log(((await m.textContent('#wErr')) || '').includes('제목'), '제목을 비우면 "제목을 써 주세요"');
  await m.fill('#fWrite [name=title]', '표가 잘려요'); await m.screenshot({ path: SH + '/r1-write.png' }); await m.click('#wSave');
  await m.waitForSelector('.bd-post:has-text("표가 잘려요")');
  const [id, post] = Object.entries((await get('board/posts')) || {}).find(([, v]) => v.cat === 'request') || [];
  log(post && post.title === '표가 잘려요' && post.name === '이시험' && post.asState && post.asState.status === 'new', '요청 글이 이름과 함께 저장되고 처음 상태는 "접수"');
  for (let i = 0; i < 30 && !pushed.includes(id); i++) await m.waitForTimeout(100);
  log(pushed.includes(id), '알림 요청이 감 (받는 사람은 중계가 관리자로 좁힘)');
  await m.click('.bd-post:has-text("표가 잘려요")'); await m.waitForSelector('#dlgPost[open]');
  log((await m.locator('#pBody .bd-asbtn').count()) === 0, '일반 회원에게는 상태 바꾸는 버튼이 없음');
  await m.click('#dlgPost [data-close]').catch(() => {});
  const a = await user('a@test.com', '김관리', true);
  await a.click('#cats button:has-text("업데이트 요청")'); await a.waitForSelector('.bd-post:has-text("표가 잘려요")');
  log((await a.locator('.bd-post .bd-as.new').count()) === 1, '목록에 "접수" 표시');
  await a.click('.bd-post:has-text("표가 잘려요")'); await a.waitForSelector('#pBody .bd-asbtn');
  log((await a.locator('#pBody .bd-asbtn').count()) === 3 && (await a.locator('#pBody input[name=asOwner]').count()) === 0, '관리자: 접수/처리 중/완료 버튼만 있음 (담당자 칸 없음)');
  await a.click('#pBody .bd-asbtn.doing');
  for (let i = 0; i < 30; i++) { if (((await get('board/posts/' + id + '/asState')) || {}).status === 'doing') break; await a.waitForTimeout(100); }
  log(((await get('board/posts/' + id + '/asState')) || {}).status === 'doing', '관리자가 "처리 중"으로 바꿈');
  await a.screenshot({ path: SH + '/r2-admin.png' });
  await a.click('#dlgPost [data-close]').catch(() => {});
  await m.waitForFunction(() => document.querySelector('.bd-post .bd-as.doing') || true); await m.click('#cats button:has-text("업데이트 요청")');
  await m.waitForSelector('.bd-post .bd-as.doing', { timeout: 10000 }).catch(() => {});
  log((await m.locator('.bd-post .bd-as.doing').count()) === 1, '일반 회원 화면에도 "처리 중" 표시가 바뀜');
  log(errs.length === 0, '페이지 오류: ' + (errs.join(' | ') || '없음'));
  await br.close(); console.log(fails ? `\n실패 ${fails}개` : '\n모두 통과'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('시험 중단:', e.message); process.exit(1); });
