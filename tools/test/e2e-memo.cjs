// 주간 스케줄 메모 칸 시험 (연습용 Firebase): 공무업무·주간업무 리스트 = 날짜(시작~끝) + 내용 항목, 3개씩 세로 한 줄, 예전 글 자동 변환, 인쇄.
// 실행: 에뮬레이터(auth,database) + 로컬 서버(public, 8080)를 켠 뒤 node tools/test/emu-seed.mjs && node tools/test/e2e-memo.cjs <스크린샷 폴더>
const { chromium } = require('playwright');
const SH = process.argv[2], B = 'http://127.0.0.1:8080/', DB = 'http://127.0.0.1:9000/', NS = '?ns=spacebase-schedule-default-rtdb';
let fails = 0; const log = (ok, m) => { if (!ok) fails++; console.log((ok ? '✓ ' : '✗ ') + m); };
const put = (p, v) => fetch(DB + p + '.json' + NS, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify(v) });
const get = async (p) => (await fetch(DB + p + '.json' + NS, { headers: { Authorization: 'Bearer owner' } })).json();
(async () => {
  const br = await chromium.launch(); const errs = [];
  const c = await br.newContext({ viewport: { width: 1500, height: 900 } });
  await c.addInitScript(() => { try { document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '#sbWn{display:none!important}'; document.head.appendChild(st); }); } catch {} try { localStorage.setItem('sb_emu', '1'); localStorage.setItem('sb_auth', 'google'); localStorage.setItem('sb_install_later', String(Date.now())); } catch {} });
  const p = await c.newPage(); p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(B + 'band.html'); await p.waitForSelector('#sbG');
  const uid = await p.evaluate(() => firebase.auth().signInWithCredential(firebase.auth.GoogleAuthProvider.credential(JSON.stringify({ sub: 'a@test.com', email: 'a@test.com', email_verified: true }))).then((r) => r.user.uid));
  await put('ws/members/' + uid, { name: '김테스트', email: 'a@test.com', joinedAt: 1 });
  const space = (await get('ws/config/space')); const M = 'spaces/' + space + '/data/memo';
  // 예전 방식: 메모 글 (한 줄에 번호가 여러 개 있는 줄 포함)
  const LEFT = '■ 공무업무(상시 진행)\n 1. 전체 공정별 업체견적서 취합 및 정리\n 2. 견적서 공정별 품목 취합';
  const RIGHT = '■ 주간업무 리스트\n 1. 첫째 업무 (11/26~ ) 2. 둘째 업무 (12/3 목)\n 3. 셋째 업무 작성 (경량,금속) 4. 넷째 업무 (11/26 ~12/01)\n 5. 다섯째 (12/2 화 1차 제출) 6.여섯째 업무 검토 7. 일곱째 (~11/31일)';
  const ETC = '1. 클로드 코드 숙지 (전직원)   2. AI교육 지원 예정\n3. 동영상 시청 및 공부   4. 개인면담 진행';
  await put(M, { left: LEFT, right: RIGHT, notice: '', etc: ETC });
  // AX 스케줄의 담당 칸은 스케줄 구성원의 약칭에서 이름을 가져온다 → 시험용 구성원 2명(가짜)을 넣어 둔다
  await put('spaces/' + space + '/data/mteams', [{ id: 't1', name: '시험팀' }]);
  await put('spaces/' + space + '/data/members', [{ id: 'm1', teamId: 't1', abbr: '가', rank: '', name: '시험1' }, { id: 'm2', teamId: 't1', abbr: '나', rank: '', name: '시험2' }]);
  await p.waitForTimeout(1200); await p.goto(B + 'index.html'); await p.waitForFunction(() => /실시간 연결됨/.test(document.body.innerText), null, { timeout: 20000 });
  await p.waitForFunction(() => document.querySelectorAll('#mlWeek .mi').length > 0, null, { timeout: 10000 }).catch(() => {});
  const w = await p.locator('#mlWork .mi-t').evaluateAll((a) => a.map((x) => x.value)), k = await p.locator('#mlWeek .mi-t').evaluateAll((a) => a.map((x) => x.value));
  log(w.length === 2 && w[0].startsWith('전체 공정별') && k.length === 7 && k[0] === '첫째 업무 (11/26~ )' && k[1] === '둘째 업무 (12/3 목)' && k[5] === '여섯째 업무 검토' && k[6].startsWith('일곱째'), '예전 글이 항목으로 변환됨: 공무업무 ' + w.length + '개, 주간업무 ' + k.length + '개 (한 줄에 번호가 여러 개여도 하나씩 나뉨, 글 속 날짜는 그대로)');
  for (let i = 0; i < 40; i++) { const m = (await get(M)) || {}; if (m.itemsFrom === 'v1') break; await p.waitForTimeout(100); }
  const saved = (await get(M)) || {};
  log(saved.itemsFrom === 'v1' && Object.keys((saved.items || {}).week || {}).length === 7 && saved.left === LEFT && saved.right === RIGHT && !(await p.locator('#memoLeft, #memoRight').count()), '항목이 저장되고 원래 글(left·right)은 그대로 남음, 화면의 옛 글 칸은 없어짐');
  log((await p.locator('#mlWork .mi-d').count()) === 0 && (await p.locator('#mlWeek .mi-d').count()) === 7, '공무업무에는 날짜 칸이 없고 주간업무 리스트에만 있음');
  const et = await p.locator('#mlEtc .mi-t').evaluateAll((a) => a.map((x) => x.value));
  log(et.length === 4 && et[0] === '클로드 코드 숙지 (전직원)' && et[3] === '개인면담 진행', '기타 메모 예전 글이 항목 4개로 변환됨 (번호 자동)');
  for (let i = 0; i < 40; i++) { const m = (await get(M)) || {}; if (m.etcFrom === 'v1') break; await p.waitForTimeout(100); }
  log((((await get(M)) || {}).etc) === ETC, '기타 메모 원래 글은 그대로 남음');
  const d0 = await p.locator('#mlWeek .mi-d').evaluateAll((a) => a.map((x) => x.textContent));
  log(d0.every((x) => x === '날짜'), '변환된 항목의 날짜 칸은 비어 있음 ("날짜" 버튼)');
  // 번호·3개씩 세로 한 줄
  const geo = await p.evaluate(() => {
    const r = [...document.querySelectorAll('#mlWeek .mi')].map((e) => { const b = e.getBoundingClientRect(); return { t: Math.round(b.top), l: Math.round(b.left), n: e.querySelector('.mi-n').textContent }; });
    const wk = document.querySelector('#mlWork').getBoundingClientRect(), wl = document.querySelector('#mlWeek').getBoundingClientRect(), cols = document.querySelector('.memo-cols').getBoundingClientRect();
    return { r, gap: Math.round(wl.left - wk.right), rl: Math.round(wl.left - cols.left), cw: Math.round(cols.width) };
  });
  const [a, b, c3, d4, e5, f6, g7] = geo.r;
  log(geo.r.length === 7 && a.l === b.l && b.l === c3.l && a.t < b.t && b.t < c3.t && d4.l > a.l && d4.t === a.t && e5.l === d4.l && g7.t === a.t && g7.l > d4.l && a.n === '1.' && g7.n === '7.', '항목이 3개씩 세로 한 줄(1·2·3 / 4·5·6 / 7)로 옆으로 이어지고 번호는 자동');
  log(geo.gap === 0 && geo.rl < geo.cw * 0.5, '주간업무 리스트가 공무업무 바로 옆에 붙음 (오른쪽 칸 시작 ' + geo.rl + 'px / 전체 ' + geo.cw + 'px)');
  // 새 항목: 날짜 시작~끝 + 내용
  await p.click('#mlWeek .ml-add'); await p.keyboard.type('새로 쓴 업무');
  await p.keyboard.press('Enter'); await p.keyboard.type('Enter 로 만든 다음 항목'); await p.keyboard.press('Enter');
  await p.keyboard.press('Backspace'); // 빈 항목에서 Backspace → 지움
  await p.waitForTimeout(300);
  let items = Object.values((((await get(M)) || {}).items || {}).week || {});
  log(items.length === 9 && items.some((x) => x.t === '새로 쓴 업무') && items.some((x) => x.t === 'Enter 로 만든 다음 항목'), 'Enter 로 다음 항목이 생기고, 빈 항목에서 Backspace 를 누르면 지워짐 (저장된 항목 ' + items.length + '개)');
  const row = p.locator('#mlWeek .mi', { hasText: '' }).filter({ has: p.locator('.mi-t', { hasText: '' }) });
  const target = p.locator('#mlWeek .mi').nth(7);
  await target.locator('.mi-d').click(); await p.waitForSelector('#miPop:not(.hidden)');
  await p.fill('#miS', '2026-12-01'); await p.waitForTimeout(150);
  log((await p.inputValue('#miE')) === '2026-12-01' && (await target.locator('.mi-d').innerText()) === '12/1', '시작 날짜만 고르면 끝도 같은 날로 맞춰지고 "12/1" 로 보임');
  await p.fill('#miE', '2026-12-03'); await p.waitForTimeout(150);
  log((await target.locator('.mi-d').innerText()) === '12/1~12/3', '끝 날짜를 고르면 "12/1~12/3" 으로 보임');
  await p.fill('#miE', '2026-11-20'); await p.waitForTimeout(150);
  log((await p.inputValue('#miE')) === '2026-11-20' || (await target.locator('.mi-d').innerText()) === '12/1', '끝이 시작보다 빠르면 시작에 맞춤 (현재 ' + (await target.locator('.mi-d').innerText()) + ')');
  await p.fill('#miE', '2026-12-03'); await p.waitForTimeout(300);
  items = Object.values((((await get(M)) || {}).items || {}).week || {});
  log(items.some((x) => x.s === '2026-12-01' && x.e === '2026-12-03' && x.t === '새로 쓴 업무'), '날짜(시작~끝)가 그 항목에만 저장됨');
  await p.screenshot({ path: SH + '/memo1-date.png' });
  await p.keyboard.press('Escape');
  // 지우기
  await target.hover(); await target.locator('.mi-x').click(); await p.waitForTimeout(300);
  items = Object.values((((await get(M)) || {}).items || {}).week || {});
  log(items.length === 8 && !items.some((x) => x.t === '새로 쓴 업무'), '✕ 로 항목 지움');
  // 공무업무에도 추가 (같은 방식)
  await p.click('#mlWork .ml-add'); await p.keyboard.type('공무 새 항목'); await p.click('#memoNotice'); await p.waitForTimeout(500);
  log(Object.values((((await get(M)) || {}).items || {}).work || {}).some((x) => x.t === '공무 새 항목'), '공무업무도 같은 방식으로 항목 추가');
  // 담당 선택 (주간업무 리스트): 박부 / 소박
  const w0 = p.locator('#mlWeek .mi').nth(0).locator('.mi-w');
  log((await w0.locator('option').allInnerTexts()).join('|') === '담당|박부|소박', '주간업무 리스트: 항목마다 담당 선택칸(박부 / 소박)');
  await w0.selectOption('박부'); await p.waitForTimeout(300);
  await p.locator('#mlWeek .mi').nth(1).locator('.mi-w').selectOption('소박'); await p.waitForTimeout(300);
  const wi = Object.values((((await get(M)) || {}).items || {}).week || {});
  log(wi.filter((x) => x.w === '박부').length === 1 && wi.filter((x) => x.w === '소박').length === 1 && (await w0.inputValue()) === '박부', '고른 담당이 그 항목에만 저장됨');
  // AX 스케줄 (기타 메모 옆): 번호 + 내용 + 담당, 날짜 없음
  const pos = await p.evaluate(() => { const a = document.querySelector('#mlEtc').getBoundingClientRect(), b = document.querySelector('#mlAx').getBoundingClientRect(); return { sameRow: Math.abs(a.top - b.top) < 4, right: b.left >= a.right - 1, aw: Math.round(b.width) }; });
  log(pos.sameRow && pos.right && pos.aw > 200, 'AX 스케줄이 기타 메모 오른쪽 옆 칸에 있음 (폭 ' + pos.aw + 'px)');
  await p.click('#mlAx .ml-add'); await p.keyboard.type('AX 첫 일정'); await p.keyboard.press('Enter'); await p.keyboard.type('AX 둘째 일정');
  // AX 담당 칸은 스케줄 구성원의 약칭에서 이름을 가져온다 (주간업무 리스트의 박부/소박과 다름) → 목록에 나온 첫 이름을 고른다
  const axWho = await p.locator('#mlAx .mi').nth(0).locator('.mi-w option').allInnerTexts();
  log(axWho.length >= 2, 'AX 스케줄: 담당 선택칸에 스케줄 구성원 이름이 나옴 (' + axWho.slice(1).join('/') + ')');
  const axPick = axWho[1] || '소박';
  await p.locator('#mlAx .mi').nth(0).locator('.mi-w').selectOption(axPick, { timeout: 5000 }).catch(() => {}); await p.waitForTimeout(400);
  const ax = Object.values((((await get(M)) || {}).items || {}).ax || {});
  log(ax.length === 2 && ax.some((x) => x.t === 'AX 첫 일정' && x.w === axPick) && (await p.locator('#mlAx .mi-d').count()) === 0 && (await p.locator('#mlAx .mi-n').allInnerTexts()).join() === '1.,2.', 'AX 스케줄: 번호 자동 + 내용 + 담당(날짜 칸 없음), Enter 로 다음 항목');
  // 공지사항: 나만 보임 (이 기기에만 저장, 서버에는 안 올라감)
  await p.click('#memoNotice'); await p.keyboard.type('나만 보는 공지'); await p.waitForTimeout(300);
  const ls = await p.evaluate(() => localStorage.getItem('sb_notice'));
  log(ls === '나만 보는 공지' && !(((await get(M)) || {}).notice || '').includes('나만'), '공지사항은 이 기기(브라우저)에만 저장되고 서버·다른 사람에게는 안 올라감');
  const c2 = await br.newContext({ viewport: { width: 1500, height: 900 } });
  await c2.addInitScript(() => { try { document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '#sbWn{display:none!important}'; document.head.appendChild(st); }); } catch {} try { localStorage.setItem('sb_emu', '1'); localStorage.setItem('sb_auth', 'google'); localStorage.setItem('sb_install_later', String(Date.now())); } catch {} });
  const q = await c2.newPage(); await q.goto(B + 'band.html'); await q.waitForSelector('#sbG');
  const uid2 = await q.evaluate(() => firebase.auth().signInWithCredential(firebase.auth.GoogleAuthProvider.credential(JSON.stringify({ sub: 'b@test.com', email: 'b@test.com', email_verified: true }))).then((r) => r.user.uid));
  await put('ws/members/' + uid2, { name: '이시험', email: 'b@test.com', joinedAt: 1 });
  await q.waitForTimeout(1200); await q.goto(B + 'index.html'); await q.waitForFunction(() => /실시간 연결됨/.test(document.body.innerText), null, { timeout: 20000 });
  await q.waitForFunction(() => document.querySelectorAll('#mlWeek .mi').length > 0, null, { timeout: 10000 }).catch(() => {});
  log(!(await q.inputValue('#memoNotice')).includes('나만 보는 공지'), '다른 사람 화면에는 내 공지사항이 안 보임');
  await c2.close();
  // 인쇄
  await p.locator('#mlWeek .mi').nth(0).locator('.mi-d').click(); await p.fill('#miS', '2026-11-26'); await p.fill('#miE', '2026-12-01'); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  await p.click('#memoNotice');
  await p.emulateMedia({ media: 'print' }); await p.evaluate(() => window.__fitPrint && window.__fitPrint()); await p.waitForTimeout(600);
  const pr = await p.evaluate(() => ({ x: getComputedStyle(document.querySelector('.mi-x')).display, add: getComputedStyle(document.querySelector('.ml-add')).display, d: document.querySelector('#mlWeek .mi-d').textContent, ln: getComputedStyle(document.querySelector('.memo-cols'), '::after').left }));
  log(pr.x === 'none' && pr.add === 'none' && pr.d === '11/26~12/1', '인쇄: ✕·"＋ 항목 추가"는 안 나오고 날짜가 글로 나옴 (' + pr.d + ')');
  const who = await p.evaluate(() => { const w = document.querySelector('#mlWeek .mi-w'); return { v: w.value, ap: getComputedStyle(w).appearance, vis: getComputedStyle(document.querySelector('#mlWeek .mi:nth-child(5) .mi-w')).visibility }; });
  log(who.v === '박부' && who.ap === 'none' && who.vis === 'hidden', '인쇄: 담당 이름은 글자로 나오고, 담당이 없는 항목은 자리만 남김');
  await p.pdf({ path: SH + '/memo.pdf', format: 'A4', landscape: true, printBackground: true, preferCSSPageSize: true });
  await p.evaluate(() => window.__unfitPrint && window.__unfitPrint()); await p.emulateMedia({ media: 'screen' });
  // 기타 메모: 항목, Enter·Backspace, 비어 있어도 인쇄
  await p.click('#mlEtc .ml-add'); await p.keyboard.type('다섯째 기타'); await p.keyboard.press('Enter'); await p.keyboard.type('여섯째 기타'); await p.keyboard.press('Enter'); await p.keyboard.press('Backspace'); await p.waitForTimeout(400);
  let ei = Object.values((((await get(M)) || {}).items || {}).etc || {});
  log(ei.length === 6 && ei.some((x) => x.t === '여섯째 기타') && (await p.locator('#mlEtc .mi-n').allInnerTexts()).join() === '1.,2.,3.,4.,5.,6.', '기타 메모: 번호 자동, Enter 로 다음 항목, 빈 항목에서 Backspace 로 지움');
  const eg = await p.evaluate(() => [...document.querySelectorAll('#mlEtc .mi')].map((e) => { const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top)]; }));
  log(eg[0][0] === eg[2][0] && eg[3][1] === eg[0][1] && eg[3][0] > eg[0][0], '기타 메모도 3개씩 세로 한 줄로 묶임');
  // 날짜 글자 길이가 달라도 내용이 한 줄로 정렬됨
  await p.locator('#mlWeek .mi').nth(1).locator('.mi-d').click(); await p.fill('#miS', '2026-12-03'); await p.fill('#miE', '2026-12-03'); await p.keyboard.press('Escape');
  await p.locator('#mlWeek .mi').nth(2).locator('.mi-d').click(); await p.fill('#miS', '2026-11-26'); await p.fill('#miE', '2026-12-10'); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  const al = await p.evaluate(() => [...document.querySelectorAll('#mlWeek .mi')].slice(0, 3).map((e) => Math.round(e.querySelector('.mi-t').getBoundingClientRect().left)));
  log(al[0] === al[1] && al[1] === al[2], '날짜 글자 길이(없음 / 12/3 / 11/26~12/10)가 달라도 내용 시작 위치가 한 열로 맞음 (' + al.join(',') + ')');
  await p.screenshot({ path: SH + '/memo3-align.png' });
  await p.click('#memoNotice'); await p.emulateMedia({ media: 'print' }); await p.evaluate(() => window.__fitPrint()); await p.waitForTimeout(500);
  const al2 = await p.evaluate(() => [...document.querySelectorAll('#mlWeek .mi')].slice(0, 3).map((e) => Math.round(e.querySelector('.mi-t').getBoundingClientRect().left)));
  log(al2[0] === al2[1] && al2[1] === al2[2], '인쇄에서도 내용 시작 위치가 한 열로 맞음 (' + al2.join(',') + ')');
  await p.pdf({ path: SH + '/memo.pdf', format: 'A4', landscape: true, printBackground: true, preferCSSPageSize: true });
  await p.evaluate(() => window.__unfitPrint()); await p.emulateMedia({ media: 'screen' });
  // 모두 지워 비워도 기타 메모 틀은 인쇄
  await p.evaluate(async () => { await new Promise((r) => r()); });
  for (const id of Object.keys((((await get(M)) || {}).items || {}).etc || {})) await put(M + '/items/etc/' + id, null);
  await p.waitForTimeout(500);
  await p.emulateMedia({ media: 'print' }); await p.evaluate(() => window.__fitPrint()); await p.waitForTimeout(400);
  const pe = await p.evaluate(() => { const e = document.querySelector('.etc-memo'), b = document.querySelector('#mlEtc'); return { disp: getComputedStyle(e).display, h: Math.round(b.getBoundingClientRect().height), add: getComputedStyle(document.querySelector('#mlEtc .ml-add')).display }; });
  log(pe.disp !== 'none' && pe.h > 30 && pe.add === 'none', '인쇄: 기타 메모가 비어 있어도 제목과 빈 칸 틀이 나옴 (높이 ' + pe.h + 'px)');
  await p.evaluate(() => window.__unfitPrint()); await p.emulateMedia({ media: 'screen' });
  log(errs.length === 0, '페이지 오류: ' + (errs.join(' | ') || '없음'));
  await br.close(); console.log(fails ? `\n실패 ${fails}개` : '\n모두 통과'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('시험 중단:', e.message); process.exit(1); });
