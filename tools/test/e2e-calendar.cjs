// 캘린더 화면 시험 (연습용 Firebase): 일정 추가가 밴드로 넘어가지 않고 사이트에 저장되어 다른 사람에게도 보이는지.
// 실행: 에뮬레이터(auth,database) + 로컬 서버(public, 8080)를 켠 뒤 node tools/test/emu-seed.mjs && node tools/test/e2e-calendar.cjs <스크린샷 폴더>
const { chromium } = require('playwright');
const SH = process.argv[2], B = 'http://127.0.0.1:8080/', DB = 'http://127.0.0.1:9000/', NS = '?ns=spacebase-schedule-default-rtdb';
let fails = 0; const log = (ok, m) => { if (!ok) fails++; console.log((ok ? '✓ ' : '✗ ') + m); };
const put = (p, v) => fetch(DB + p + '.json' + NS, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify(v) });
const get = async (p) => (await fetch(DB + p + '.json' + NS, { headers: { Authorization: 'Bearer owner' } })).json();
(async () => {
  const br = await chromium.launch(); const errs = [], notified = [], opened = [];
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
  async function user(email, name, admin) {
    const c = await br.newContext({ viewport: { width: 1280, height: 860 } });
    await c.addInitScript(() => { try { localStorage.setItem('sb_emu', '1'); localStorage.setItem('sb_auth', 'google'); localStorage.setItem('sbe_ext_later', String(Date.now())); localStorage.setItem('sb_install_later', String(Date.now())); } catch {} });
    await c.route('**/push/notify', (r) => { if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors }); notified.push(JSON.parse(r.request().postData() || '{}')); return r.fulfill({ status: 200, headers: cors, body: '{}' }); });
    await c.route(/workers\.dev\/(ics|gcal|google)/, (r) => r.fulfill({ status: 503, headers: cors, body: 'test' })); // 실제 중계는 시험 환경에서 못 붙음
    c.on('page', (pg) => opened.push(pg.url()));
    const p = await c.newPage(); p.on('pageerror', (e) => errs.push(e.message)); p.on('dialog', (d) => d.accept());
    await p.goto(B + 'calendar.html'); await p.waitForSelector('#sbG');
    const uid = await p.evaluate((email) => firebase.auth().signInWithCredential(firebase.auth.GoogleAuthProvider.credential(JSON.stringify({ sub: email, email, email_verified: true }))).then((r) => r.user.uid), email);
    await put('ws/members/' + uid, { name, email, joinedAt: 1 }); if (admin) await put('ws/admins/' + uid, true);
    await p.reload().catch(() => {}); await p.waitForLoadState(); await p.waitForSelector('#addBtn'); await p.waitForFunction(() => document.querySelector('#title').textContent.includes('월'), null, { timeout: 20000 }); return p;
  }
  const a = await user('a@test.com', '김테스트', true);
  const nOpen0 = opened.length;
  // 밴드가 연결돼 있어도 일정 추가는 사이트 안에서
  await put('spaces/x', null);
  log((await a.textContent('#addBtn')).trim() === '＋ 일정 추가', '"일정 추가" 버튼 글자는 항상 "＋ 일정 추가" (밴드 문구 없음)');
  log((await a.locator('#bandHint, #toBandRow, #bandDlg').count()) === 0, '밴드 안내·"밴드에도 등록하기" 칸·밴드 창이 없음');
  await a.click('#addBtn'); await a.waitForSelector('#edit[open]');
  log(opened.length === nOpen0, '새 창(밴드)이 열리지 않음');
  await a.waitForTimeout(150); // 창은 열리고 30ms 뒤 제목 칸으로 커서를 옮긴다. 그 전에 입력하면 다른 칸 글자가 제목에 들어간다
  await a.fill('#editForm [name=title]', '월간 회의'); await a.fill('#editForm [name=assignee]', '영, 윤'); await a.fill('#editForm [name=location]', '회의실');
  await a.screenshot({ path: SH + '/c1-add.png' }); await a.click('#editSave');
  await a.waitForFunction(() => !document.querySelector('#edit').open);
  for (let i = 0; i < 40 && !notified.length; i++) await a.waitForTimeout(100); // 창은 저장이 끝나기 전에 닫히므로 저장될 때까지 기다림
  const spaces = (await get('spaces')) || {}; const items = Object.values(Object.values(spaces).map((s) => (s.calendar || {}).items || {}).reduce((o, x) => ({ ...o, ...x }), {}));
  log(items.length === 1 && items[0].title === '월간 회의' && items[0].location === '회의실' && items[0].assignee === '영, 윤', '일정이 사이트(공유 저장소)에 저장됨');
  await a.waitForSelector('.chip:has-text("월간 회의")', { timeout: 10000 }).catch(() => {});
  log((await a.locator('.chip', { hasText: '월간 회의' }).count()) >= 1, '캘린더에 바로 보임');
  log(notified.length === 1 && notified[0].cal && notified[0].cal.title === '월간 회의' && notified[0].cal.id && notified[0].cal.when, '새 일정 알림 요청이 감 (제목·날짜·번호)');
  await a.screenshot({ path: SH + '/c2-month.png' });
  await a.locator('.chip', { hasText: '월간 회의' }).first().click(); await a.waitForSelector('#evBody');
  log(((await a.textContent('#evBody')) || '').includes('담당자: 영, 윤'), '일정 상세에 "담당자: 영, 윤" 이 보임');
  await a.screenshot({ path: SH + '/c2-detail.png' }); await a.click('#evFoot button:last-child');
  // 시간은 한 시간 단위 선택
  await a.click('#addBtn'); await a.waitForSelector('#edit[open]');
  log(!(await a.isChecked('#editForm [name=allDay]')) && await a.locator('#editForm [name=st]').isVisible(), '새 일정은 "종일"이 꺼져 있고 시간 칸이 처음부터 보임');
  const opts = await a.locator('#editForm [name=st] option').evaluateAll((o) => o.map((x) => x.value));
  log(opts.length === 48 && opts[0] === '00:00' && opts[1] === '00:30' && opts[19] === '09:30' && opts[47] === '23:30' && opts.every((v) => /^\d\d:(00|30)$/.test(v)), '시작 시간: 00:00~23:30 30분 단위 48개 중에서 고름');
  { const labels = await a.locator('#editForm [name=st] option').allTextContents(); log(labels.length === 48 && labels[19] === '09:30' && labels.every((t) => /^\d\d:(00|30)$/.test(t)), '시간 목록 글자는 09:30 처럼 24시간 숫자만 (오전/오후·괄호 없음)'); }
  log((await a.inputValue('#editForm [name=st]')) === '09:00' && (await a.inputValue('#editForm [name=et]')) === '10:00', '기본값은 09:00 ~ 10:00');
  await a.fill('#editForm [name=title]', '오후 미팅'); await a.selectOption('#editForm [name=st]', '14:00'); await a.selectOption('#editForm [name=et]', '16:00');
  await a.screenshot({ path: SH + '/c3-time.png' });
  await a.selectOption('#editForm [name=st]', '14:30'); await a.selectOption('#editForm [name=et]', '14:00'); await a.click('#editSave');
  log(((await a.textContent('#editErr')) || '').includes('빨라요'), '14:30 시작 · 14:00 끝은 30분 단위여도 안내가 나옴'); await a.selectOption('#editForm [name=st]', '14:00');
  await a.selectOption('#editForm [name=et]', '13:00'); await a.click('#editSave');
  log(((await a.textContent('#editErr')) || '').includes('빨라요') && await a.evaluate(() => document.querySelector('#edit').open), '끝나는 시간이 시작보다 빠르면 저장 안 되고 안내');
  await a.selectOption('#editForm [name=et]', '16:00'); await a.click('#editSave'); await a.waitForFunction(() => !document.querySelector('#edit').open);
  for (let i = 0; i < 40 && notified.length < 2; i++) await a.waitForTimeout(100);
  { const it = Object.values((await get('spaces')) || {}).flatMap((x) => Object.values((x.calendar || {}).items || {})).find((x) => x.title === '오후 미팅'); log(it && new Date(it.start).getTime() === Date.parse(it.start.slice(0, 0) + (new Date(it.start).toISOString().slice(0, 10)) + 'T05:00:00Z') && new Date(it.end) - new Date(it.start) === 2 * 3600e3 && !it.allDay, '시간 일정으로 14:00~16:00 저장됨'); }
  // 다른 회원도 봄 + 고칠 수 있음
  const b = await user('b@test.com', '이시험', false);
  await b.waitForSelector('.chip:has-text("월간 회의")', { timeout: 10000 }).catch(() => {});
  log((await b.locator('.chip', { hasText: '월간 회의' }).count()) >= 1, '다른 회원 화면에도 보임');
  await b.locator('.chip', { hasText: '월간 회의' }).first().click(); await b.waitForSelector('#selList li');
  // 수정
  const edit = b.locator('[data-edit], button:has-text("수정")').first();
  if (await edit.count()) { await edit.click(); await b.waitForSelector('#edit[open]'); await b.fill('#editForm [name=title]', '월간 회의 (수정)'); await b.click('#editSave'); await b.waitForFunction(() => !document.querySelector('#edit').open); await b.waitForSelector('.chip:has-text("월간 회의 (수정)")', { timeout: 10000 }).catch(() => {}); log((await b.locator('.chip', { hasText: '월간 회의 (수정)' }).count()) >= 1, '다른 회원도 일정을 고칠 수 있음'); }
  const nBefore = notified.length; await b.waitForTimeout(300);
  log(notified.length === nBefore, '고치기만 하면 알림은 안 감');
  log(errs.length === 0, '페이지 오류: ' + (errs.join(' | ') || '없음'));
  await br.close(); console.log(fails ? `\n실패 ${fails}개` : '\n모두 통과'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('시험 중단:', e.message); process.exit(1); });
