// 구글 캘린더 일정 수정·삭제·추가 시험 (가짜 구글 서버 사용): 수정 버튼, 저장 위치 선택, 읽기 전용 캘린더는 수정 불가.
// 실행: 에뮬레이터(auth,database) + 로컬 서버(public, 8080)를 켠 뒤 node tools/test/emu-seed.mjs && node tools/test/e2e-gcal.cjs <스크린샷 폴더>
const { chromium } = require('playwright');
const SH = process.argv[2], B = 'http://127.0.0.1:8080/', DB = 'http://127.0.0.1:9000/', NS = '?ns=spacebase-schedule-default-rtdb';
let fails = 0; const log = (ok, m) => { if (!ok) fails++; console.log((ok ? '✓ ' : '✗ ') + m); };
const put = (p, v) => fetch(DB + p + '.json' + NS, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify(v) });
const ymd = (d) => new Date(d.getTime() + 9 * 36e5).toISOString().slice(0, 10);
(async () => {
  const br = await chromium.launch(); const errs = [], calls = [];
  const c = await br.newContext({ viewport: { width: 1400, height: 900 } });
  await c.addInitScript(() => { try { localStorage.setItem('sb_emu', '1'); localStorage.setItem('sb_auth', 'google'); localStorage.setItem('sb_install_later', String(Date.now())); localStorage.setItem('sb_google:김테스트', JSON.stringify({ blob: 'x', email: 'a@test.com', name: '김테스트' })); } catch {} });
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
  const J = (o, st = 200) => ({ status: st, headers: { ...cors, 'Content-Type': 'application/json' }, body: JSON.stringify(o) });
  const day = ymd(new Date());
  await c.route(/workers\.dev\/google\/token/, (r) => r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: cors }) : r.fulfill(J({ access_token: 'tok', expires_in: 3600 })));
  await c.route(/workers\.dev\/(ics|gcal)/, (r) => r.fulfill({ status: 503, headers: cors, body: 'test' }));
  await c.route(/tasks\.googleapis\.com\//, (r) => r.fulfill(J({ items: [] })));
  await c.route(/googleapis\.com\/calendar\//, (r) => {
    const rq = r.request(), u = rq.url(), m = rq.method();
    if (m === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    if (/calendarList/.test(u)) return r.fulfill(J({ items: [{ id: 'primary', summary: '내 캘린더', primary: true, accessRole: 'owner', backgroundColor: '#2f9e5b' }, { id: 'ro', summary: '공휴일', accessRole: 'reader', selected: true, backgroundColor: '#999' }] }));
    if (m !== 'GET') { calls.push({ m, u: decodeURIComponent(u), b: rq.postData() ? JSON.parse(rq.postData()) : null }); return r.fulfill(m === 'DELETE' ? { status: 204, headers: cors } : J({ id: 'new1' })); }
    if (/calendars\/primary\/events/.test(u)) return r.fulfill(J({ items: [{ id: 'ev1', summary: '종무식', start: { dateTime: day + 'T10:00:00+09:00' }, end: { dateTime: day + 'T11:00:00+09:00' }, htmlLink: 'https://calendar.google.com/x' }] }));
    if (/calendars\/ro\/events/.test(u)) return r.fulfill(J({ items: [{ id: 'h1', summary: '공휴일 일정', start: { date: day }, end: { date: day.replace(/\d\d$/, (d) => String(+d + 1).padStart(2, '0')) } }] }));
    return r.fulfill(J({ items: [] }));
  });
  const p = await c.newPage(); p.on('pageerror', (e) => errs.push(e.message)); p.on('dialog', (d) => d.accept());
  await p.goto(B + 'band.html'); await p.waitForSelector('#sbG');
  const uid = await p.evaluate(() => firebase.auth().signInWithCredential(firebase.auth.GoogleAuthProvider.credential(JSON.stringify({ sub: 'a@test.com', email: 'a@test.com', email_verified: true }))).then((r) => r.user.uid));
  await put('ws/members/' + uid, { name: '김테스트', email: 'a@test.com', joinedAt: 1 });
  await p.waitForTimeout(1200); await p.goto(B + 'calendar.html');
  await p.waitForSelector('#selList li[data-id^="g:primary"]', { timeout: 20000 });
  // 1) 수정
  await p.locator('#selList li[data-id^="g:primary"]').click();
  await p.waitForSelector('#evFoot button:has-text("수정")', { timeout: 5000 }).catch(() => {});
  log(await p.locator('#evFoot button:has-text("수정")').count() === 1, '내 구글 일정(고칠 수 있는 캘린더)에 "수정" 버튼이 보임');
  await p.locator('#evFoot button:has-text("수정")').click();
  log((await p.inputValue('#editForm [name=title]')) === '종무식' && (await p.locator('#delBtn').isVisible()), '수정 창에 제목이 채워지고 삭제 버튼이 있음');
  log(!(await p.locator('#destRow').isVisible()), '수정할 때는 "저장할 곳" 선택이 없음');
  await p.fill('#editForm [name=title]', '종무식 (장소 변경)'); await p.selectOption('#editForm [name=et]', '12:00');
  await p.click('#editSave'); await p.waitForTimeout(600);
  const pa = calls.find((x) => x.m === 'PATCH');
  log(pa && /calendars\/primary\/events\/ev1$/.test(pa.u) && pa.b.summary === '종무식 (장소 변경)' && pa.b.end.dateTime.includes('T12:00:00'), '저장하면 그 일정만 구글에 PATCH 됨: ' + (pa ? pa.b.summary + ' ~ ' + pa.b.end.dateTime : '없음'));
  // 2) 삭제
  await p.locator('#selList li[data-id^="g:primary"]').click(); await p.locator('#evFoot button:has-text("수정")').click();
  await p.click('#delBtn'); await p.waitForTimeout(600);
  log(calls.some((x) => x.m === 'DELETE' && /calendars\/primary\/events\/ev1$/.test(x.u)), '삭제하면 구글에서 지워짐');
  // 3) 읽기 전용 캘린더는 수정 버튼 없음
  await p.locator('#selList li[data-id^="g:ro"]').click().catch(() => {});
  await p.waitForTimeout(500);
  log(await p.locator('#evFoot button:has-text("수정")').count() === 0 && await p.locator('#evFoot').isVisible().catch(() => false), '읽기 전용 캘린더 일정에는 수정 버튼이 없음');
  await p.keyboard.press('Escape');
  // 4) 새 일정을 내 구글 캘린더에 추가
  await p.click('#addBtn'); await p.waitForSelector('#destRow:not(.hidden)', { timeout: 5000 });
  const opts = await p.locator('#editForm [name=dest] option').allTextContents();
  log(opts.length === 2 && /회사 공유/.test(opts[0]) && /내 구글 · 내 캘린더/.test(opts[1]), '저장할 곳: 회사 공유(기본) / 내 구글 (읽기 전용 캘린더는 빠짐): ' + opts.join(' | '));
  await p.fill('#editForm [name=title]', '새 구글 일정'); await p.selectOption('#editForm [name=dest]', 'g:primary');
  await p.click('#editSave'); await p.waitForTimeout(600);
  const po = calls.find((x) => x.m === 'POST');
  log(po && /calendars\/primary\/events$/.test(po.u) && po.b.summary === '새 구글 일정' && po.b.start.timeZone === 'Asia/Seoul', '새 일정이 내 구글 캘린더에 추가됨');
  log(errs.length === 0, '페이지 오류: ' + (errs.join(' | ') || '없음'));
  await br.close(); console.log(fails ? `\n실패 ${fails}개` : '\n모두 통과'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('시험 중단:', e.message); process.exit(1); });
