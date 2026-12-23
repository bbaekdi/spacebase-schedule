// 아이폰·안드로이드 흉내 점검 (연습용 Firebase, 가짜 할 일 서버): 폰 점검표 중 컴퓨터로 볼 수 있는 것.
// 아이폰은 WebKit(사파리 엔진)이 깔려 있으면 그것으로, 없으면 Chromium 으로 돈다. 진짜 폰·진짜 알림은 못 본다.
// 실행: 에뮬레이터 + 로컬 서버(public, 8080)를 켠 뒤 node tools/test/emu-seed.mjs && node tools/test/e2e-phone.cjs <스크린샷 폴더>
const { chromium, webkit, devices } = require('playwright');
const SH = process.argv[2], B = 'http://127.0.0.1:8080/', DB = 'http://127.0.0.1:9000/', NS = '?ns=spacebase-schedule-default-rtdb';
let fails = 0; const log = (ok, m) => { if (!ok) fails++; console.log((ok ? '✓ ' : '✗ ') + m); };
const put = (p, v) => fetch(DB + p + '.json' + NS, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify(v) });
const SPACE = require('crypto').createHash('sha256').update('spacebase:testcode').digest('hex');
const today = new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10);
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
const J = (o) => ({ status: 200, headers: { ...cors, 'Content-Type': 'application/json' }, body: JSON.stringify(o) });

async function run(label, device, engine) {
  let br, name = 'Chromium';
  if (engine === webkit) { try { br = await webkit.launch(); name = 'WebKit'; } catch (e) { if (process.env.CI) log(false, `${label}: 사파리 엔진(WebKit)을 켜지 못함 — ${e.message.split('\n')[0]}`); } }
  br = br || await chromium.launch();
  console.log(`\n== ${label} (${name}) ==`);
  const ok = (v, m) => log(v, `${label}: ${m}`), errs = [];
  const c = await br.newContext({ ...devices[device], serviceWorkers: 'block' });
  await c.addInitScript(() => { try { localStorage.setItem('sb_emu', '1'); localStorage.setItem('sb_auth', 'google'); localStorage.setItem('sb_install_later', String(Date.now())); localStorage.setItem('sb_google:김테스트', JSON.stringify({ blob: 'x', email: 'p@test.com', name: '김테스트' })); } catch {}
    addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = '#sbWn{display:none!important}'; document.head.appendChild(s); }); });
  let tasks = [];
  await c.route(/workers\.dev\//, (r) => r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: cors }) : r.fulfill(/google\/token/.test(r.request().url()) ? J({ access_token: 'tok', expires_in: 3600 }) : { status: 503, headers: cors, body: 'test' }));
  await c.route(/googleapis\.com\/calendar\//, (r) => r.fulfill(J({ items: [] })));
  await c.route(/tasks\.googleapis\.com\//, (r) => {
    const q = r.request(), u = q.url(), m = q.method(), id = (u.match(/\/tasks\/([^/?]+)$/) || [])[1];
    if (m === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    if (/\/users\/@me\/lists/.test(u)) return r.fulfill(J({ items: [{ id: 'L1', title: '내 할 일' }] }));
    if (m === 'POST') { tasks.push({ id: 'n1', status: 'needsAction', ...JSON.parse(q.postData()) }); return r.fulfill(J(tasks.at(-1))); }
    if (m === 'PATCH') { Object.assign(tasks.find((t) => t.id === id) || {}, JSON.parse(q.postData())); return r.fulfill(J({})); }
    if (m === 'DELETE') { tasks = tasks.filter((t) => t.id !== id); return r.fulfill(J({})); }
    return r.fulfill(J({ items: tasks }));
  });
  const p = await c.newPage(); p.on('pageerror', (e) => errs.push(p.url().split('/').pop() + ': ' + e.message)); p.on('dialog', (d) => d.accept());
  const go = async (path, sel) => { await p.goto(B + path); await p.waitForSelector(sel, { timeout: 20000 }); await p.waitForTimeout(500); };
  const fits = async (m) => ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), m + ': 화면 밖으로 옆으로 밀리지 않음');
  const step = async (m, fn) => { try { await fn(); } catch (e) { ok(false, m + ' — ' + e.message.split('\n')[0]); await p.screenshot({ path: `${SH}/phone-${label}-fail.png` }).catch(() => {}); } };

  await go('band.html', '#sbG');
  const uid = await p.evaluate(() => firebase.auth().signInWithCredential(firebase.auth.GoogleAuthProvider.credential(JSON.stringify({ sub: 'p@test.com', email: 'p@test.com', email_verified: true }))).then((r) => r.user.uid));
  await put('ws/members/' + uid, { name: '김테스트', email: 'p@test.com', joinedAt: 1 });
  await put(`spaces/${SPACE}/calendar/items/ev1`, { title: '시험 일정', start: today + 'T01:00:00.000Z', end: today + 'T02:00:00.000Z', allDay: false, by: '김테스트', updatedAt: new Date().toISOString() });
  await put('board/posts/P1', { cat: 'project', uid, name: '김테스트', text: '시험 글입니다', siteName: '시험 현장', at: Date.now() - 60000, commentCount: 0 });
  await p.waitForTimeout(1200);

  await step('홈', async () => { await go('portal.html', 'text=시험 일정'); ok(true, '홈이 열리고 오늘 일정이 보임'); await fits('홈'); });
  await step('일정 추가', async () => {
    await go('calendar.html', '#addBtn'); await p.tap('#addBtn'); await p.waitForSelector('#edit[open]');
    const times = await p.locator('#edit select option').allInnerTexts();
    ok(times.includes('09:30'), '일정 추가 창이 열리고 30분 단위 시간을 고를 수 있음'); await fits('일정 추가 창');
    await p.screenshot({ path: `${SH}/phone-${label}-calendar.png` });
  });
  await step('할 일', async () => {
    await go('calendar.html', '#todoCard'); const card = p.locator('#todoCard'), inp = card.locator('input:not([type=checkbox]):not([type=date])').last();
    await inp.scrollIntoViewIfNeeded(); await inp.fill('폰에서 추가'); await inp.press('Enter');
    await card.locator('li[data-tid]').first().waitFor(); ok(tasks.length === 1, 'TO DO LIST 추가');
    await card.locator('li[data-tid] input[type=checkbox]').first().tap(); await p.waitForTimeout(600); ok(tasks[0].status === 'completed', 'TO DO LIST 완료 체크');
    await card.locator('li[data-tid] .del').first().tap(); await p.waitForTimeout(600); ok(tasks.length === 0, 'TO DO LIST 삭제');
  });
  await step('글 알림 주소', async () => { await go('band.html#post=P1', 'dialog[open]'); ok((await p.locator('dialog[open]').innerText()).includes('시험 글입니다'), '글 알림 주소로 열면 그 글이 보임'); await fits('글 보기'); await p.screenshot({ path: `${SH}/phone-${label}-post.png` }); });
  await step('일정 알림 주소', async () => { await go('calendar.html#event=ev1', 'dialog[open]'); ok((await p.locator('dialog[open]').evaluate((d) => d.innerText + [...d.querySelectorAll('input')].map((i) => i.value).join())).includes('시험 일정'), '일정 알림 주소로 열면 그 일정이 보임'); });
  await step('위클리', async () => {
    await go('index.html', '#sheetWrap table');
    const s = await p.evaluate(() => { const el = [...document.querySelectorAll('#sheetWrap, #sheetWrap *')].find((e) => e.scrollWidth > e.clientWidth + 20 && /auto|scroll/.test(getComputedStyle(e).overflowX)); if (!el) return 0; el.scrollLeft = 80; return el.scrollLeft; });
    ok(s > 0, '위클리 스케줄의 날짜 칸이 좌우로 밀림');
    const ver = require('../../package.json').version;
    ok((await p.locator('body').innerText()).includes('v' + ver), '화면에 새 버전(v' + ver + ')이 보임');
    await p.screenshot({ path: `${SH}/phone-${label}-weekly.png` });
  });
  ok(errs.length === 0, '페이지 오류: ' + (errs.join(' | ') || '없음'));
  await br.close();
}
(async () => {
  await run('아이폰', 'iPhone 13', webkit);
  await run('안드로이드', 'Pixel 7', chromium);
  console.log(fails ? `\n실패 ${fails}개` : '\n모두 통과'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('시험 중단:', e.message); process.exit(1); });
