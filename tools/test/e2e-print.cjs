// 인쇄 시험 (연습용 Firebase): 구성원이 많아도, 메모 항목이 많아도 A4 가로 한 장에 들어가는지 PDF 쪽수로 확인.
// 실행: 에뮬레이터(auth,database) + 로컬 서버(public, 8080)를 켠 뒤 node tools/test/emu-seed.mjs && node tools/test/e2e-print.cjs <스크린샷 폴더>
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const SH = process.argv[2], B = 'http://127.0.0.1:8080/', DB = 'http://127.0.0.1:9000/', NS = '?ns=spacebase-schedule-default-rtdb';
let fails = 0; const log = (ok, m) => { if (!ok) fails++; console.log((ok ? '✓ ' : '✗ ') + m); };
const put = (p, v) => fetch(DB + p + '.json' + NS, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify(v) });
const get = async (p) => (await fetch(DB + p + '.json' + NS, { headers: { Authorization: 'Bearer owner' } })).json();
const pages = (f) => +(execFileSync('pdfinfo', [f]).toString().match(/Pages:\s+(\d+)/) || [])[1];
(async () => {
  const br = await chromium.launch(); const errs = [];
  const c = await br.newContext({ viewport: { width: 1500, height: 900 } });
  await c.addInitScript(() => { try { localStorage.setItem('sb_emu', '1'); localStorage.setItem('sb_auth', 'google'); localStorage.setItem('sb_install_later', String(Date.now())); } catch {} });
  const p = await c.newPage(); p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(B + 'band.html'); await p.waitForSelector('#sbG');
  const uid = await p.evaluate(() => firebase.auth().signInWithCredential(firebase.auth.GoogleAuthProvider.credential(JSON.stringify({ sub: 'a@test.com', email: 'a@test.com', email_verified: true }))).then((r) => r.user.uid));
  await put('ws/members/' + uid, { name: '김테스트', email: 'a@test.com', joinedAt: 1 });
  const space = (await get('ws/config/space')), D = 'spaces/' + space + '/data';
  // 구성원 많이 (설계팀 16명, 시공팀 9명), 메모 항목 많이
  const names = ['가', '나', '다', '라', '마', '바', '사', '아', '자', '차', '카', '타', '파', '하', '거', '너'];
  const members = [...names.map((n, i) => ({ id: 'a' + i, name: n + '설계', rank: '대리', teamId: 't1', abbr: n })), ...names.slice(0, 9).map((n, i) => ({ id: 'b' + i, name: n + '시공', rank: '과장', teamId: 't2', abbr: n }))];
  await put(D + '/members', members);
  const items = (pre, n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [pre + i, { t: pre + ' 항목 ' + (i + 1) + ' 내용이 조금 길게 들어갑니다', s: '', e: '', o: i + 1 }]));
  await put(D + '/memo', { left: '', right: '', notice: '', etc: '', itemsFrom: 'v1', etcFrom: 'v1', items: { work: items('w', 9), week: items('k', 12), etc: items('e', 9) } });
  await p.waitForTimeout(1200); await p.goto(B + 'index.html'); await p.waitForFunction(() => /실시간 연결됨/.test(document.body.innerText), null, { timeout: 20000 });
  await p.waitForFunction(() => document.querySelectorAll('#mlWeek .mi').length >= 12, null, { timeout: 10000 }).catch(() => {});
  await p.emulateMedia({ media: 'print' }); await p.evaluate(() => window.__fitPrint && window.__fitPrint()); await p.waitForTimeout(800);
  await p.pdf({ path: SH + '/print-big.pdf', format: 'A4', landscape: true, printBackground: true, preferCSSPageSize: true });
  log(pages(SH + '/print-big.pdf') === 1, '구성원 25명 + 메모 항목 30개여도 A4 가로 한 장: ' + pages(SH + '/print-big.pdf') + '쪽');
  await p.evaluate(() => window.__unfitPrint && window.__unfitPrint()); await p.emulateMedia({ media: 'screen' });
  // 인쇄 미리보기 창이 좁아도(720px 이하) 주간업무 리스트가 화면처럼 3개씩 가로로 이어지고 한 장에 들어가는지
  await p.setViewportSize({ width: 640, height: 800 }); await p.waitForTimeout(300);
  await p.emulateMedia({ media: 'print' }); await p.evaluate(() => window.__fitPrint && window.__fitPrint()); await p.waitForTimeout(800);
  const geoN = await p.evaluate(() => { const r = [...document.querySelectorAll('#mlWeek .mi')].map((e) => { const b = e.getBoundingClientRect(); return { t: Math.round(b.top), l: Math.round(b.left) }; }); return r; });
  log(geoN.length >= 4 && geoN[3].t === geoN[0].t && geoN[3].l > geoN[0].l, '좁은 미리보기 창(640px)에서도 주간업무 리스트가 가로로 이어짐');
  await p.pdf({ path: SH + '/print-narrow.pdf', format: 'A4', landscape: true, printBackground: true, preferCSSPageSize: true });
  log(await p.evaluate(() => getComputedStyle(document.body).paddingBottom) === '0px', '좁은 창에서도 인쇄할 때 아래 메뉴 자리(여백 64px)가 없음 (있으면 빈 2쪽이 생김)');
  log(pages(SH + '/print-narrow.pdf') === 1, '좁은 미리보기 창에서도 A4 가로 한 장: ' + pages(SH + '/print-narrow.pdf') + '쪽');
  await p.evaluate(() => window.__unfitPrint && window.__unfitPrint()); await p.emulateMedia({ media: 'screen' });
  // 쪽 밖 아래로 삐져나간 요소(보이지 않는 팝업 등)가 있어도 빈 2쪽이 생기지 않는지
  await p.setViewportSize({ width: 1900, height: 900 }); await p.waitForTimeout(300);
  await p.evaluate(() => { const d = document.createElement('div'); d.id = 'stray'; d.style.cssText = 'position:absolute;top:3000px;left:10px;width:50px;height:50px;visibility:hidden'; document.body.appendChild(d); });
  await p.emulateMedia({ media: 'print' }); await p.evaluate(() => window.__fitPrint && window.__fitPrint()); await p.waitForTimeout(800);
  await p.pdf({ path: SH + '/print-stray.pdf', format: 'A4', landscape: true, printBackground: true, preferCSSPageSize: true });
  log(pages(SH + '/print-stray.pdf') === 1, '쪽 밖으로 삐져나간 요소가 있어도 A4 가로 한 장: ' + pages(SH + '/print-stray.pdf') + '쪽');
  await p.evaluate(() => { document.getElementById('stray').remove(); window.__unfitPrint && window.__unfitPrint(); }); await p.emulateMedia({ media: 'screen' });
  // 프린터마다 아래 여백이 더 클 수 있음 (위 7mm, 아래 15mm 로 뽑아도 한 장)
  await p.setViewportSize({ width: 1500, height: 900 }); await p.waitForTimeout(300);
  await p.emulateMedia({ media: 'print' }); await p.evaluate(() => window.__fitPrint && window.__fitPrint()); await p.waitForTimeout(800);
  await p.pdf({ path: SH + '/print-margin.pdf', format: 'A4', landscape: true, printBackground: true, margin: { top: '7mm', bottom: '15mm', left: '7mm', right: '7mm' } });
  log(pages(SH + '/print-margin.pdf') === 1, '아래 여백 15mm 프린터에서도 A4 가로 한 장: ' + pages(SH + '/print-margin.pdf') + '쪽');
  await p.evaluate(() => window.__unfitPrint && window.__unfitPrint()); await p.emulateMedia({ media: 'screen' });
  log(errs.length === 0, '페이지 오류: ' + (errs.join(' | ') || '없음'));
  await br.close(); console.log(fails ? `\n실패 ${fails}개` : '\n모두 통과'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('시험 중단:', e.message); process.exit(1); });
