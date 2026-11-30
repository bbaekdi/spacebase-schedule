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
  // 3개씩 세로 한 줄, 옆으로 이어짐 + 공무업무 옆에 바짝
  const OLD2 = R + '\n 5. 다섯째 업무\n 6. 여섯째 업무\n 7. 일곱째 업무';
  await p.click('#memoFlowR'); await p.fill('#memoRight', OLD2); await p.click('#memoNotice'); await p.waitForTimeout(700);
  const geo = await p.evaluate(() => {
    const r = [...document.querySelectorAll('#memoFlowR .it')].map((e) => { const b = e.getBoundingClientRect(); return { t: Math.round(b.top), l: Math.round(b.left), tx: e.textContent }; });
    const cols = document.querySelector('.memo-cols').getBoundingClientRect(), lv = document.querySelector('#memoFlowL').getBoundingClientRect(), rv = document.querySelector('#memoFlowR').getBoundingClientRect();
    return { r, gap: Math.round(rv.left - (lv.left + lv.width)), leftW: Math.round(lv.width), colsW: Math.round(cols.width), rl: Math.round(rv.left - cols.left) };
  });
  const [a, b2, c3, d4, e5, f6, g7] = geo.r;
  log(geo.r.length === 7 && a.l === b2.l && b2.l === c3.l && a.t < b2.t && b2.t < c3.t && d4.l > a.l && d4.t === a.t && e5.l === d4.l && g7.t === a.t && g7.l > d4.l, '항목이 3개씩 세로 한 줄로 묶여 옆으로 이어짐: 1·2·3 / 4·5·6 / 7 (왼쪽 위치 ' + geo.r.map((x) => x.l).join(',') + ')');
  log(/^1\. 첫째/.test(a.tx) && /^7\. 일곱째/.test(g7.tx), '번호는 자동으로 1. 2. 3. … 순서대로 표시');
  log(geo.gap === 0 && geo.rl < geo.colsW * 0.5, '주간업무 리스트가 공무업무 바로 옆에 붙음 (오른쪽 칸 시작 ' + geo.rl + 'px / 전체 ' + geo.colsW + 'px)');
  await p.screenshot({ path: SH + '/memo1-screen.png' });
  const boxTop = await p.evaluate(() => document.querySelector('.memo-cols').getBoundingClientRect().top);
  await p.evaluate((y) => window.scrollTo(0, y - 80), boxTop); await p.screenshot({ path: SH + '/memo2-box.png' });
  // 누르면 줄 단위로 고칠 수 있음, 고치면 저장
  await p.click('#memoFlowR'); await p.waitForTimeout(200);
  log(await p.locator('#memoRight').isVisible() && (await p.inputValue('#memoRight')).includes('다섯째'), '칸을 누르면 줄 단위로 고치는 입력칸으로 바뀜');
  await p.click('#memoNotice'); await p.waitForTimeout(500);
  for (let i = 0; i < 30; i++) { if (((await get('spaces/' + space + '/data/memo/right')) || '').includes('다섯째')) break; await p.waitForTimeout(100); }
  log((((await get('spaces/' + space + '/data/memo/right')) || '').includes('다섯째')), '고친 내용이 저장됨');
  // 공무업무(왼쪽)·기타 메모도 같은 방식 + Enter 로 번호 자동
  await p.click('#memoFlowE').catch(() => {}); await p.click('#memoEtc'); await p.waitForTimeout(100);
  const etc0 = await p.inputValue('#memoEtc');
  log(etc0.trim() === '1.', '비어 있던 기타 메모를 누르면 "1." 부터 시작');
  await p.keyboard.type('첫째 메모'); await p.keyboard.press('Enter'); await p.keyboard.type('둘째 메모'); await p.keyboard.press('Enter'); await p.keyboard.type('셋째 메모'); await p.keyboard.press('Enter'); await p.keyboard.type('넷째 메모');
  log((await p.inputValue('#memoEtc')) === '1. 첫째 메모\n2. 둘째 메모\n3. 셋째 메모\n4. 넷째 메모', 'Enter 를 누르면 다음 번호(2. 3. 4.)가 자동으로 붙음');
  await p.keyboard.press('Enter'); await p.keyboard.press('Enter');
  log(!/\n5\./.test(await p.inputValue('#memoEtc')), '번호만 있는 줄에서 Enter 를 한 번 더 누르면 번호가 사라짐');
  await p.click('#memoNotice'); await p.waitForTimeout(500);
  const eg = await p.evaluate(() => [...document.querySelectorAll('#memoFlowE .it')].map((e) => { const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top)]; }));
  log(eg.length === 4 && eg[0][0] === eg[2][0] && eg[3][1] === eg[0][1] && eg[3][0] > eg[0][0], '기타 메모도 3개씩 세로 한 줄로 묶임');
  const lg = await p.evaluate(() => [...document.querySelectorAll('#memoFlowL .it')].length);
  log(lg === 2 && (await p.evaluate(() => !!document.querySelector('#memoFlowL .hd'))), '공무업무: 제목 줄 + 번호 항목');
  await p.evaluate(() => window.scrollTo(0, 0));
  // 인쇄 모양(글이 있을 때) → PDF, 그 다음 기타 메모를 비우고 인쇄 확인
  await p.emulateMedia({ media: 'print' }); await p.evaluate(() => window.__fitPrint && window.__fitPrint()); await p.waitForTimeout(500);
  await p.pdf({ path: SH + '/memo.pdf', format: 'A4', landscape: true, printBackground: true, preferCSSPageSize: true });
  await p.evaluate(() => { document.querySelector('#memoEtc').value = ''; window.__fitPrint(); }); await p.waitForTimeout(400);
  const pr = await p.evaluate(() => { const e = document.querySelector('.etc-memo'), t = document.querySelector('#memoEtc'); const r = e.getBoundingClientRect(); return { disp: getComputedStyle(e).display, h: Math.round(t.getBoundingClientRect().height), title: !!e.querySelector('.memo-title'), ph: getComputedStyle(t, '::placeholder').color, flow: document.querySelector('#memoRight').classList.contains('flowed') }; });
  log(pr.disp !== 'none' && pr.h > 30 && pr.title, '인쇄: 기타 메모가 비어 있어도 제목과 빈 칸 틀이 나옴 (높이 ' + pr.h + 'px)');
  log(/rgba\(0, 0, 0, 0\)|transparent/.test(pr.ph), '인쇄: 비어 있을 때 안내 글자("자유롭게 적어 주세요…")는 안 나옴');
  log(pr.flow, '인쇄: 주간업무 리스트도 가로로 이어서 나옴');
  await p.evaluate(() => window.__unfitPrint && window.__unfitPrint()); await p.emulateMedia({ media: 'screen' });
  log(errs.length === 0, '페이지 오류: ' + (errs.join(' | ') || '없음'));
  await br.close(); console.log(fails ? `\n실패 ${fails}개` : '\n모두 통과'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('시험 중단:', e.message); process.exit(1); });
