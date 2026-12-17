// TO DO LIST(구글 할 일) 화면 시험: 글자를 누르면 바로 고치고 저장되는지 (가짜 구글 할 일 서버 사용).
// 실행: 에뮬레이터(auth,database) + 로컬 서버(public, 8080)를 켠 뒤 node tools/test/emu-seed.mjs && node tools/test/e2e-todo.cjs <스크린샷 폴더>
const { chromium } = require('playwright');
const SH = process.argv[2], B = 'http://127.0.0.1:8080/', DB = 'http://127.0.0.1:9000/', NS = '?ns=spacebase-schedule-default-rtdb';
let fails = 0; const log = (ok, m) => { if (!ok) fails++; console.log((ok ? '✓ ' : '✗ ') + m); };
const put = (p, v) => fetch(DB + p + '.json' + NS, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify(v) });
(async () => {
  const br = await chromium.launch(); const errs = [], patches = [];
  const c = await br.newContext({ viewport: { width: 1400, height: 900 } });
  await c.addInitScript(() => { try { localStorage.setItem('sb_emu', '1'); localStorage.setItem('sb_auth', 'google'); localStorage.setItem('sb_install_later', String(Date.now())); localStorage.setItem('sb_google:김테스트', JSON.stringify({ blob: 'x', email: 'a@test.com', name: '김테스트' })); } catch {} });
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
  const J = (o, st = 200) => ({ status: st, headers: { ...cors, 'Content-Type': 'application/json' }, body: JSON.stringify(o) });
  const DUE = new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10) + 'T00:00:00.000Z';
  const tasks = [{ id: 't1', title: '스베 웹사이트 앱버전 수정', status: 'needsAction', due: DUE }, { id: 't2', title: '클로드 : CAD → SKP', status: 'needsAction', due: DUE }];
  await c.route(/workers\.dev\/google\/token/, (r) => r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: cors }) : r.fulfill(J({ access_token: 'tok', expires_in: 3600 })));
  await c.route(/workers\.dev\/(ics|gcal)/, (r) => r.fulfill({ status: 503, headers: cors, body: 'test' }));
  await c.route(/googleapis\.com\/calendar\//, (r) => r.fulfill(J({ items: [] })));
  await c.route(/tasks\.googleapis\.com\//, (r) => {
    const rq = r.request(), u = rq.url();
    if (rq.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    if (/\/users\/@me\/lists/.test(u)) return r.fulfill(J({ items: [{ id: 'L1', title: '내 할 일' }] }));
    const m = u.match(/\/tasks\/([^/?]+)$/);
    if (m && rq.method() === 'PATCH') { const b = JSON.parse(rq.postData() || '{}'); patches.push({ id: m[1], ...b }); const t = tasks.find((x) => x.id === m[1]); if (t && b.title) t.title = b.title; if (t && b.status) t.status = b.status; return r.fulfill(J(t || {})); }
    if (/\/lists\/L1\/tasks\?/.test(u)) return r.fulfill(J({ items: tasks }));
    return r.fulfill(J({}));
  });
  const p = await c.newPage(); p.on('pageerror', (e) => errs.push(e.message)); p.on('dialog', (d) => d.accept());
  await p.goto(B + 'band.html'); await p.waitForSelector('#sbG');
  const uid = await p.evaluate(() => firebase.auth().signInWithCredential(firebase.auth.GoogleAuthProvider.credential(JSON.stringify({ sub: 'a@test.com', email: 'a@test.com', email_verified: true }))).then((r) => r.user.uid));
  await put('ws/members/' + uid, { name: '김테스트', email: 'a@test.com', joinedAt: 1 });
  await p.waitForTimeout(1200); await p.goto(B + 'calendar.html');
  await p.waitForSelector('#todoCard li[data-tid]', { timeout: 20000 });
  const t0 = await p.locator('#todoCard .tti').evaluateAll((a) => a.map((x) => x.value));
  log(t0.length === 2 && t0[0] === '스베 웹사이트 앱버전 수정', '할 일 글자가 그대로 보임: ' + t0.join(' / '));
  // AI 비서 브리핑용 내 할 일 복사본(todos/<uid>): 제목·날짜·완료만 서버에 저장되고, 열쇠 같은 건 없음
  await p.waitForTimeout(1500);
  const cp = await (await fetch(DB + 'todos/' + uid + '.json' + NS, { headers: { Authorization: 'Bearer owner' } })).json();
  const its = cp && cp.items ? Object.values(cp.items) : [];
  log(its.length === 2 && its[0].t === '스베 웹사이트 앱버전 수정' && its[0].d === DUE.slice(0, 10) && its[0].x === false && typeof cp.at === 'number', '내 할 일 복사본이 서버에 저장됨 (제목·날짜·완료만): ' + JSON.stringify(its[0]));
  log(!/tok|blob|access_token|a@test/.test(JSON.stringify(cp)), '복사본에 구글 열쇠·이메일은 없음');
  const ta = p.locator('#todoCard .tti').nth(0);
  await ta.hover(); const hv = await ta.evaluate((e) => getComputedStyle(e).backgroundColor);
  log(hv !== 'rgba(0, 0, 0, 0)', '글자에 마우스를 올리면 고칠 수 있는 칸처럼 바뀜 (배경 ' + hv + ')');
  await ta.click(); await ta.fill('스베 웹사이트 앱버전 수정 (완료 예정)'); await p.keyboard.press('Enter'); await p.waitForTimeout(500);
  log(patches.length === 1 && patches[0].id === 't1' && patches[0].title === '스베 웹사이트 앱버전 수정 (완료 예정)', 'Enter 를 누르면 그 할 일 글자만 구글에 저장됨');
  const ta2 = p.locator('#todoCard .tti').nth(1);
  await ta2.click(); await ta2.fill('클로드 : CAD → SKP 확인'); await p.locator('#todoCard h2').click(); await p.waitForTimeout(500);
  log(patches.length === 2 && patches[1].id === 't2' && patches[1].title === '클로드 : CAD → SKP 확인', '다른 곳을 누르면 저장됨');
  await ta.click(); await ta.fill('이건 취소할 글'); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  log(patches.length === 2 && (await ta.inputValue()) === '스베 웹사이트 앱버전 수정 (완료 예정)', 'Esc 를 누르면 고친 내용을 취소하고 저장 안 함');
  await ta.click(); await ta.fill('   '); await p.keyboard.press('Enter'); await p.waitForTimeout(300);
  log(patches.length === 2 && (await ta.inputValue()).includes('완료 예정'), '글자를 모두 지우면 저장하지 않고 원래대로');
  await p.locator('#todoCard li').nth(0).hover(); log(await p.locator('#todoCard li').nth(0).locator('.del').isVisible(), '삭제(✕)는 그대로 있음');
  await p.locator('#todoCard li').nth(0).locator('input[type=checkbox]').check().catch(() => {}); await p.waitForTimeout(300);
  log(patches.some((x) => x.status === 'completed'), '완료 체크도 그대로 됨');
  await p.waitForTimeout(2500);
  const cp2 = await (await fetch(DB + 'todos/' + uid + '.json' + NS, { headers: { Authorization: 'Bearer owner' } })).json();
  log(Object.values(cp2.items || {}).some((i) => i.x === true), '완료 체크하면 복사본도 완료로 바뀜');
  await p.screenshot({ path: SH + '/todo1.png', clip: { x: 900, y: 0, width: 500, height: 520 } });
  log(errs.length === 0, '페이지 오류: ' + (errs.join(' | ') || '없음'));
  await br.close(); console.log(fails ? `\n실패 ${fails}개` : '\n모두 통과'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('시험 중단:', e.message); process.exit(1); });
