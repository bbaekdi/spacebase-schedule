// 주간 스케줄 메모 칸 시험 (연습용 Firebase): 주간업무 리스트가 오른쪽 칸으로 옮겨지고 가로로 흐르는지, 기타 메모가 비어 있어도 인쇄되는지.
// 실행: 에뮬레이터(auth,database) + 로컬 서버(public, 8080)를 켠 뒤 node tools/test/emu-seed.mjs && node tools/test/e2e-memo.cjs <스크린샷 폴더>
const { chromium } = require('playwright');
const SH = process.argv[2], B = 'http://127.0.0.1:8080/', DB = 'http://127.0.0.1:9000/', NS = '?ns=spacebase-schedule-default-rtdb';
let fails = 0; const log = (ok, m) => { if (!ok) fails++; console.log((ok ? '✓ ' : '✗ ') + m); };
const put = (p, v) => fetch(DB + p + '.json' + NS, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify(v) });
const get = async (p) => (await fetch(DB + p + '.json' + NS, { headers: { Authorization: 'Bearer owner' } })).json();
(async () => {
  const br = await chromium.launch(); const errs = [];
  const c = await br.newContext({ viewport: { width: 1500, height: 900 } });
  await c.addInitScript(() => { try { localStorage.setItem('sb_emu', '1'); localStorage.setItem('sb_auth', 'google'); localStorage.setItem('sb_install_later', String(Date.now())); } catch {} });
  const p = await c.newPage(); p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(B + 'band.html'); await p.waitForSelector('#sbG');
  const uid = await p.evaluate(() => firebase.auth().signInWithCredential(firebase.auth.GoogleAuthProvider.credential(JSON.stringify({ sub: 'a@test.com', email: 'a@test.com', email_verified: true }))).then((r) => r.user.uid));
  await put('ws/members/' + uid, { name: '김테스트', email: 'a@test.com', joinedAt: 1 });
  const space = (await get('ws/config/space'));
  // 예전 방식: 왼쪽 메모 하나에 공무업무와 주간업무 리스트가 함께 있음
  const OLD = '■ 공무업무(상시 진행)\n 1. 전체 공정별 업체견적서 취합 및 정리\n 2. 견적서 공정별 품목 취합\n\n■ 주간업무 리스트\n 1. 첫째 업무 (11/26~ )\n 2. 둘째 업무 (12/3 목)\n 3. 셋째 업무 작성\n 4. 넷째 업무 견적 작성';
  await put('spaces/' + space + '/data/memo', { left: OLD, right: '', notice: '', etc: '' });
  await p.goto(B + 'index.html'); await p.waitForFunction(() => /실시간 연결됨/.test(document.body.innerText), null, { timeout: 20000 });
  await p.waitForFunction(() => document.querySelector('#memoRight').value.includes('주간업무 리스트'), null, { timeout: 10000 }).catch(() => {});
  const L = await p.inputValue('#memoLeft'), R = await p.inputValue('#memoRight');
  log(L.includes('공무업무') && !L.includes('주간업무 리스트') && R.startsWith('■ 주간업무 리스트') && R.includes('4. 넷째'), '예전 글: "주간업무 리스트" 부분이 오른쪽 칸으로 옮겨지고 왼쪽에는 공무업무만 남음');
  for (let i = 0; i < 30; i++) { const m = (await get('spaces/' + space + '/data/memo')) || {}; if ((m.right || '').includes('주간업무') && !(m.left || '').includes('주간업무')) break; await p.waitForTimeout(100); }
  const saved = (await get('spaces/' + space + '/data/memo')) || {};
  log((saved.right || '').includes('둘째 업무') && !(saved.left || '').includes('주간업무') && (saved.left || '').includes('견적서 공정별'), '저장된 데이터도 메모 칸(left·right)만 바뀜');
  // 가로로 흐름
  const geo = await p.evaluate(() => { const its = [...document.querySelectorAll('#memoFlow .it')].map((e) => Math.round(e.getBoundingClientRect().top)); return { n: its.length, tops: its, flow: document.querySelector('.memo-cols').classList.contains('flow') }; });
  log(geo.flow && geo.n === 4 && geo.tops[0] === geo.tops[1], '오른쪽 칸: 1. 2. 3. 4. 항목이 줄마다 내려가지 않고 옆으로 이어짐 (윗줄 높이 ' + geo.tops.join(',') + ')');
  await p.screenshot({ path: SH + '/memo1-screen.png', clip: { x: 0, y: 0, width: 1500, height: 900 } });
  const boxTop = await p.evaluate(() => { const t = document.querySelector('.memo-cols').getBoundingClientRect(); return t.top; });
  await p.evaluate((y) => window.scrollTo(0, y - 80), boxTop); await p.screenshot({ path: SH + '/memo2-box.png' });
  // 누르면 줄 단위로 고칠 수 있음, 고치면 저장
  await p.click('#memoFlow'); await p.waitForTimeout(200);
  log(await p.locator('#memoRight').isVisible() && !(await p.evaluate(() => document.querySelector('.memo-cols').classList.contains('flow'))), '칸을 누르면 줄 단위로 고치는 입력칸으로 바뀜');
  await p.fill('#memoRight', R + '\n 5. 다섯째 업무'); await p.click('#memoNotice'); await p.waitForTimeout(800);
  for (let i = 0; i < 30; i++) { if (((await get('spaces/' + space + '/data/memo/right')) || '').includes('다섯째')) break; await p.waitForTimeout(100); }
  log((((await get('spaces/' + space + '/data/memo/right')) || '').includes('다섯째')) && (await p.locator('#memoFlow .it').count()) === 5, '고친 내용이 저장되고 가로 보기도 바뀜');
  // 기타 메모: 비어 있어도 인쇄
  await p.evaluate(() => { document.querySelector('#memoEtc').value = ''; });
  await p.emulateMedia({ media: 'print' }); await p.evaluate(() => window.__fitPrint && window.__fitPrint()); await p.waitForTimeout(500);
  const pr = await p.evaluate(() => { const e = document.querySelector('.etc-memo'), t = document.querySelector('#memoEtc'); const r = e.getBoundingClientRect(); return { disp: getComputedStyle(e).display, h: Math.round(t.getBoundingClientRect().height), title: !!e.querySelector('.memo-title'), ph: getComputedStyle(t, '::placeholder').color, flow: document.querySelector('.memo-cols').classList.contains('flow') }; });
  log(pr.disp !== 'none' && pr.h > 30 && pr.title, '인쇄: 기타 메모가 비어 있어도 제목과 빈 칸 틀이 나옴 (높이 ' + pr.h + 'px)');
  log(/rgba\(0, 0, 0, 0\)|transparent/.test(pr.ph), '인쇄: 비어 있을 때 안내 글자("자유롭게 적어 주세요…")는 안 나옴');
  log(pr.flow, '인쇄: 주간업무 리스트도 가로로 이어서 나옴');
  const pdf = await p.pdf({ path: SH + '/memo.pdf', format: 'A4', landscape: true, printBackground: true, preferCSSPageSize: true });
  await p.evaluate(() => window.__unfitPrint && window.__unfitPrint()); await p.emulateMedia({ media: 'screen' });
  log(errs.length === 0, '페이지 오류: ' + (errs.join(' | ') || '없음'));
  await br.close(); console.log(fails ? `\n실패 ${fails}개` : '\n모두 통과'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('시험 중단:', e.message); process.exit(1); });
