// 반응 이모티콘 시험: 그림(스티커) 3개가 반응 줄에 보이고, 누르면 저장·표시되고, 다시 누르면 취소되는지.
// 실행: 에뮬레이터(auth,database) + 로컬 서버(public, 8080)를 켠 뒤 node tools/test/emu-seed.mjs && node tools/test/e2e-react.cjs <스크린샷 폴더>
const { chromium } = require('playwright');
const SH = process.argv[2], B = 'http://127.0.0.1:8080/', DB = 'http://127.0.0.1:9000/', NS = '?ns=spacebase-schedule-default-rtdb';
let fails = 0; const log = (ok, m) => { if (!ok) fails++; console.log((ok ? '✓ ' : '✗ ') + m); };
const put = (p, v) => fetch(DB + p + '.json' + NS, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify(v) });
const get = async (p) => (await fetch(DB + p + '.json' + NS, { headers: { Authorization: 'Bearer owner' } })).json();
(async () => {
  const br = await chromium.launch(); const errs = [];
  const c = await br.newContext({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 2 });
  await c.addInitScript(() => { try { localStorage.setItem('sb_emu', '1'); localStorage.setItem('sb_auth', 'google'); localStorage.setItem('sb_install_later', String(Date.now())); } catch {} });
  const p = await c.newPage(); p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(B + 'band.html'); await p.waitForSelector('#sbG');
  const uid = await p.evaluate(() => firebase.auth().signInWithCredential(firebase.auth.GoogleAuthProvider.credential(JSON.stringify({ sub: 'a@test.com', email: 'a@test.com', email_verified: true }))).then((r) => r.user.uid));
  await put('ws/members/' + uid, { name: '김테스트', email: 'a@test.com', joinedAt: 1 });
  await put('board/posts/pr1', { cat: 'notice', title: '반응 시험 글', text: '반응 시험', uid, name: '김테스트', at: Date.now() });
  await p.waitForTimeout(1200); await p.goto(B + 'band.html#post=pr1');
  await p.waitForSelector('.bd-rxbar button', { timeout: 20000 });
  const n = await p.locator('.bd-rxbar button').count();
  log(n === 15 && (await p.locator('.bd-rxbar button img.bd-st').count()) === 3, '반응 줄에 이모티콘 12개 + 그림 3개: ' + n);
  const ok = await p.locator('.bd-rxbar img.bd-st').evaluateAll((a) => a.every((i) => i.complete && i.naturalWidth >= 512));
  log(ok, '그림 3개가 깨지지 않고 512px 크기로 불러와짐');
  await p.screenshot({ path: SH + '/react1.png', clip: { x: 0, y: 0, width: 1200, height: 900 } });
  await p.locator('.bd-rxbar button[data-rxe=":s2:"]').click(); await p.waitForTimeout(700);
  const r = await get('board/posts/pr1/react/' + uid);
  log(r && r.e === ':s2:' && r.n === '김테스트', '그림 반응이 저장됨: ' + JSON.stringify(r));
  log((await p.locator('.bd-rxsum2 img.bd-st').count()) === 1 && (await p.locator('.bd-rxnames img.bd-st').count()) === 1, '반응 합계와 이름 옆에 그림이 보임');
  const bar = p.locator('.bd-rxbox'); await bar.scrollIntoViewIfNeeded(); await bar.screenshot({ path: SH + '/react2.png' });
  await p.locator('.bd-rxbar button[data-rxe=":s2:"]').click(); await p.waitForTimeout(700);
  log((await get('board/posts/pr1/react/' + uid)) === null, '같은 그림을 다시 누르면 취소됨');
  await p.locator('.bd-rxbar button[data-rxe="👍"]').click(); await p.waitForTimeout(500);
  log((await get('board/posts/pr1/react/' + uid)).e === '👍', '기존 이모티콘 반응도 그대로 됨');
  log(errs.length === 0, '페이지 오류: ' + (errs.join(' | ') || '없음'));
  await br.close(); console.log(fails ? `\n실패 ${fails}개` : '\n모두 통과'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('시험 중단:', e.message); process.exit(1); });
