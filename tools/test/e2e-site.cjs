// Site(현장 공정표·일정 등록) 화면 시험 (연습용 Firebase, 가짜 데이터). 실행 방법은 e2e-auth.cjs 와 같음:
// 에뮬레이터 + 로컬 서버를 켠 뒤 node tools/test/emu-seed.mjs && node tools/test/e2e-site.cjs <스크린샷 폴더>
const { chromium, devices } = require('playwright');
const crypto = require('crypto');
const { buildXlsx } = require('./xlsx-fixture.cjs');
const SH = process.argv[2], B = 'http://127.0.0.1:8080/', DB = 'http://127.0.0.1:9000/', NS = '?ns=spacebase-schedule-default-rtdb';
const SPACE = crypto.createHash('sha256').update('spacebase:testcode').digest('hex');
let fails = 0; const log = (ok, m) => { if (!ok) fails++; console.log((ok ? '✓ ' : '✗ ') + m); };
const put = (path, v) => fetch(DB + path + '.json' + NS, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify(v) });
const get = async (path) => (await fetch(DB + path + '.json' + NS, { headers: { Authorization: 'Bearer owner' } })).json();
const kst = (d) => d.toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });
const plus = (n) => kst(new Date(Date.now() + n * 864e5));
const dot = (s) => s.replace(/-/g, '.');
const S_add = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
(async () => {
  const TODAY = plus(0);
  await put(`spaces/${SPACE}/data/groups`, [{ id: 'g1', name: 'PROJECT' }, { id: 'g2', name: '수주 전' }]);
  await put(`spaces/${SPACE}/data/mteams`, [{ id: 't1', name: '설계팀' }, { id: 't2', name: '시공팀' }, { id: 't3', name: '공무팀' }, { id: 't4', name: '관리부' }]);
  await put(`spaces/${SPACE}/data/members`, [{ id: 'm1', name: '김테스트', rank: '대리', teamId: 't1', abbr: '김' }, { id: 'm2', name: '이시험', rank: '사원', teamId: 't1', abbr: '이' },
    { id: 'm3', name: '정시공', rank: '사원', teamId: 't2', abbr: '정' }, { id: 'm4', name: '최공무', rank: '사원', teamId: 't3', abbr: '최' }, { id: 'm5', name: '한관리', rank: '사원', teamId: 't4', abbr: '한' }]);
  await put(`spaces/${SPACE}/data/projects`, [
    { id: 'p1', groupId: 'g1', name: '테스트 오피스', period: `${dot(plus(-10))}-${dot(plus(40))}`, build: '김', design: '이' },
    { id: 'p2', groupId: 'g1', name: '지난 현장', period: `${dot(plus(-90))}-${dot(plus(-30))}`, build: '김' },
    { id: 'p3', groupId: 'g1', name: '기간 미정 현장', period: '미정', build: '이' },
    { id: 'p4', groupId: 'g2', name: '수주 전 현장', period: `${dot(plus(-5))}-${dot(plus(5))}`, build: '김' },
  ]);
  const br = await chromium.launch(); const errs = [];
  async function user(email, name, admin, opt = {}) {
    const c = await br.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 1, ...opt });
    await c.addInitScript(() => { try { document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '#sbWn{display:none!important}'; document.head.appendChild(st); }); } catch {} try { localStorage.setItem('sb_emu', '1'); localStorage.setItem('sb_auth', 'google'); localStorage.setItem('sbe_ext_later', String(Date.now())); localStorage.setItem('sb_install_later', String(Date.now())); } catch {} });
    const p = await c.newPage(); p.on('pageerror', (e) => errs.push(e.message)); p.on('dialog', (d) => (d.type() === 'prompt' ? d.accept(globalThis.PROMPT || '') : d.accept()));
    await p.goto(B + 'site.html'); await p.waitForSelector('#sbG');
    const uid = await p.evaluate((email) => firebase.auth().signInWithCredential(firebase.auth.GoogleAuthProvider.credential(JSON.stringify({ sub: email, email, email_verified: true }))).then((r) => r.user.uid), email);
    await put('ws/members/' + uid, { name, email, joinedAt: 1 }); if (admin) await put('ws/admins/' + uid, true);
    await p.reload().catch(() => {}); await p.waitForLoadState(); return { p, uid };
  }
  const { p: a, uid: aUid } = await user('a@test.com', '김테스트', false);
  await a.waitForSelector('.st-head h1');
  log((await a.locator('.tabs a', { hasText: 'Site' }).count()) === 1, '상단 메뉴에 Site');
  const side = await a.locator('#side').innerText();
  log(/진행 현장\s*테스트 오피스/.test(side) && /기간 미정 현장/.test(side) && /지난 현장 \(1\)/.test(side) && !/수주 전 현장/.test(side), '현장 목록: 진행 / 기간 미정 / 지난 현장 (PROJECT 구분만)');
  log((await a.locator('.st-head h1').innerText()) === '테스트 오피스', '진행 현장이 먼저 열림');
  log(/소장: 김테스트 대리/.test(await a.locator('.st-head').innerText()), '소장 = 주간 스케줄 시공 담당(약칭 김 → 김테스트 대리)');
  // 공정표 한 장 (왼쪽엔 현장 목록만)
  log((await a.locator('#side .st-tp').count()) === 0 && (await a.locator('.gt').count()) === 1, '공정표 (왼쪽엔 현장 목록만)');
  const row = (n) => `tr:has(input.nmc[value="${n}"])`, cell = (id, d) => `tr[data-t="${id}"] td.d[data-day="${d}"]`;
  // 엑셀 올리기: 착공일 기준 날짜 (착공 = 10일 전)
  await a.setInputFiles('[data-xlsxfile]', { name: '공정표.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: buildXlsx(plus(-10)) });
  await a.waitForFunction(() => document.querySelectorAll('tr[data-t]').length === 37);
  log(true, '엑셀 올리기 → 공정 37개');
  const cut = await a.locator('td.cat input.catc').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.value));
  log(cut.length === 0, `공종 칸 글자가 잘리지 않음 ${cut.length ? '(잘림: ' + cut.join(', ') + ')' : ''}`);
  log((await a.locator('td.cat[rowspan="4"]:has(input.catc[value="목공사"])').count()) === 1 && (await a.locator('td.cat:has(input.catc[value="보양,철거공사"])').count()) === 1, '공종 칸이 세로로 합쳐짐 (목공사 4줄)');
  const mokId = await a.getAttribute(row('벽체 MDF 마감판넬 작업'), 'data-t');
  const m0 = await get(`site/p1/tasks/${mokId}`);
  log(m0.cat === '목공사' && m0.start === plus(-1) && m0.end === plus(3), `엑셀 날짜: 벽체 MDF = 착공 10~14일째 (${m0.start}~${m0.end})`);
  const wsId = await a.getAttribute(row('위생 설비 공사'), 'data-t'), ws0 = await get(`site/p1/tasks/${wsId}`);
  log(ws0.start === plus(-3) && ws0.end === plus(3) && !!ws0.plus[plus(20)] && !!ws0.plus[plus(21)] && (await a.locator(`tr[data-t="${wsId}"] td.d.on`).count()) === 9, '떨어진 두 기간도 회색 칸 (위생 설비 8~14일 + 31~32일, 9칸)');
  log((await a.locator('thead th.mo').count()) >= 2 && (await a.locator('thead th.dn.td').innerText()) === String(+TODAY.slice(8)) && (await a.locator('thead th.dp.jg').innerText()) === '준공', '머리: 월·일·요일·기간 / 오늘 칸 / 준공 칸');
  log((await a.locator('thead th.dw.red').count()) >= 1 && (await a.locator('thead th.dw.blue').count()) >= 1, '일요일 빨강·토요일 파랑');
  log((await a.locator(`${cell(mokId, TODAY)}`).evaluate((el) => getComputedStyle(el).backgroundColor)).replace(/\s/g, '') !== 'rgb(255,255,255)', '하는 날은 회색 칸');
  log(/오늘 공정[\s\S]*벽체 MDF/.test(await a.locator('.st-stats').innerText()) && !/진행률 \d+%\s*·/.test(await a.locator('.st-head').innerText()), '오늘 하는 공정은 위 카드에 (머리의 긴 한 줄은 없앰)');
  // 줄 바로 고치기 (모드 없음): ＋ － 는 마우스를 올릴 때만, 이름·공종은 눌러서 바로 수정
  const names = async () => a.locator('tr[data-t]').evaluateAll((trs) => trs.map((t) => (t.querySelector('input.nmc') || t.querySelector('.nmt')).value || t.querySelector('.nmt').textContent));
  const rowsN = () => a.locator('tr[data-t]').count();
  const hv = (id) => a.hover(`tr[data-t="${id}"] input.nmc`);
  const waitRows = (n) => a.waitForFunction((n) => document.querySelectorAll('tr[data-t]').length === n, n);
  log((await a.locator('[data-listedit]').count()) === 0 && !/공정 목록 고치기/.test(await a.locator('.gt-card').innerText()) && (await a.locator('[data-ins]').count()) === 37 && (await a.locator('[data-del]').count()) === 37, '"공정 목록 고치기"는 없고 모든 줄에 ＋ － 가 있음');
  const mdfBo = await a.getAttribute(row('천정 MDF보드 작업'), 'data-t');
  const disp0 = await a.locator(`tr[data-t="${mdfBo}"] .acts`).evaluate((e) => getComputedStyle(e).display);
  await hv(mdfBo);
  const disp1 = await a.locator(`tr[data-t="${mdfBo}"] .acts`).evaluate((e) => getComputedStyle(e).display);
  log(disp0 === 'none' && disp1 === 'flex', '＋ － 는 마우스를 올릴 때만 나옴');
  // 이름 바로 수정 (Enter 로 저장) + Ctrl+Z
  const mi = a.locator(`tr[data-t="${mdfBo}"] input.nmc`); await mi.fill('천정 MDF보드'); await mi.press('Enter');
  await a.waitForFunction(async () => true); await new Promise((r) => setTimeout(r, 600));
  log((await get(`site/p1/tasks/${mdfBo}/name`)) === '천정 MDF보드', '공종 상세 이름을 눌러서 바로 수정 (Enter 로 저장)');
  await a.keyboard.press('Control+z'); await new Promise((r) => setTimeout(r, 700));
  log((await get(`site/p1/tasks/${mdfBo}/name`)) === '천정 MDF보드 작업', 'Ctrl+Z → 이름이 원래대로');
  // ＋ 줄 추가: 이름 칸에 바로 커서, 쓰고 Enter
  await hv(mdfBo); await a.click(`tr[data-t="${mdfBo}"] [data-ins="1"]`);
  await a.waitForFunction(() => document.activeElement && document.activeElement.classList.contains('nmc') && document.activeElement.value === '새 공정');
  let nm = await names();
  log(nm.length === 38 && nm.indexOf('새 공정') === nm.indexOf('천정 MDF보드 작업') + 1, '＋ → 그 줄 바로 아래에 새 줄 (같은 공종), 이름 칸에 바로 커서');
  await a.keyboard.type('필름'); await a.keyboard.press('Enter');
  await a.waitForSelector('tr[data-t] input.nmc[value="필름"]');
  const fId0 = await a.getAttribute(row('필름'), 'data-t');
  log((await get(`site/p1/tasks/${fId0}/cat`)) === '목공사' && (await names()).indexOf('필름') === (await names()).indexOf('천정 MDF보드 작업') + 1, '새 줄 이름을 쓰면 저장 (공종 = 목공사)');
  // 줄을 만들고 이름까지 쓴 뒤 Ctrl+Z 한 번 → 줄 통째로 (공종 상세 포함) 사라짐
  await a.keyboard.press('Control+z'); await waitRows(37);
  log(!(await names()).includes('필름') && !(await names()).includes('새 공정') && (await get(`site/p1/tasks/${fId0}`)) === null, 'Ctrl+Z 한 번 → 새 줄이 이름까지 통째로 사라짐');
  await a.keyboard.press('Control+Shift+z'); await waitRows(38);
  log((await names()).includes('필름') && (await get(`site/p1/tasks/${fId0}/name`)) === '필름', 'Ctrl+Shift+Z → 줄이 이름과 함께 돌아옴');
  // 새 줄에 날짜를 칠한 뒤 Ctrl+Z 한 번 → 칸과 줄(공종 상세)이 같이 사라짐
  await a.locator(`tr[data-t="${fId0}"] td.d[data-day="${TODAY}"]`).scrollIntoViewIfNeeded();
  await a.click(`tr[data-t="${fId0}"] td.d[data-day="${TODAY}"]`); await new Promise((r) => setTimeout(r, 700));
  log((await get(`site/p1/tasks/${fId0}/start`)) === TODAY, '(준비) 새 줄의 칸을 눌러 일정을 넣음');
  await a.keyboard.press('Control+z'); await waitRows(37);
  log(!(await names()).includes('필름') && (await get(`site/p1/tasks/${fId0}`)) === null, '새 줄에 칠한 뒤 Ctrl+Z 한 번 → 칸만이 아니라 줄(공종 상세)까지 같이 사라짐');
  await a.keyboard.press('Control+Shift+z'); await waitRows(38);
  log((await get(`site/p1/tasks/${fId0}/start`)) === TODAY && (await get(`site/p1/tasks/${fId0}/name`)) === '필름', 'Ctrl+Shift+Z → 줄과 칸이 함께 돌아옴');
  await put(`site/p1/tasks/${fId0}/start`, null); await put(`site/p1/tasks/${fId0}/end`, null); await new Promise((r) => setTimeout(r, 700));
  // 삭제 (－): 확인 없이 지우고 Ctrl+Z 로 복구 (공종 상세 포함)
  await hv(fId0); await a.click(`tr[data-t="${fId0}"] [data-del]`); await waitRows(37);
  log(!(await names()).includes('필름') && (await get(`site/p1/tasks/${fId0}`)) === null, '－ → 줄 지우기 (공종 상세 이름까지)');
  await a.keyboard.press('Control+z'); await waitRows(38);
  log((await names()).includes('필름') && (await get(`site/p1/tasks/${fId0}/name`)) === '필름', 'Ctrl+Z → 지운 줄이 이름과 함께 제자리로');
  const fId = fId0;
  // 줄 순서: Alt+↑ / Alt+↓ (엑셀처럼 줄을 선택해 위아래로)
  const order = async () => a.locator('tr[data-t]').evaluateAll((trs) => trs.map((t) => t.dataset.t));
  await a.locator(`tr[data-t="${fId}"] input.nmc`).focus(); await a.keyboard.press('Alt+ArrowUp');
  await a.waitForFunction(([f, m]) => { const t = [...document.querySelectorAll('tr[data-t]')].map((x) => x.dataset.t); return t.indexOf(f) < t.indexOf(m); }, [fId, mdfBo]);
  log(true, 'Alt+↑ → 줄이 한 칸 위로');
  await a.keyboard.press('Alt+ArrowDown'); await new Promise((r) => setTimeout(r, 900));
  const o1 = await order(); log(o1.indexOf(fId) === o1.indexOf(mdfBo) + 1, 'Alt+↓ → 다시 한 칸 아래로');
  // 줄 끌어서 다른 공종 사이로 (⋮⋮): 그 공종이 됨
  const kyung = await a.getAttribute(row('벽체 경량철골틀 설치작업'), 'data-t');
  await hv(fId); const gb = await a.locator(`tr[data-t="${fId}"] .rgrip`).boundingBox(); await a.locator(`tr[data-t="${kyung}"]`).scrollIntoViewIfNeeded();
  const gb2 = await a.locator(`tr[data-t="${fId}"] .rgrip`).boundingBox(), kb = await a.locator(`tr[data-t="${kyung}"]`).boundingBox();
  await a.mouse.move(gb2.x + gb2.width / 2, gb2.y + gb2.height / 2); await a.mouse.down(); await a.mouse.move(kb.x + 200, kb.y + 3, { steps: 8 });
  log((await a.locator('tr.drop-before').count()) === 1, '끄는 동안 놓을 자리에 파란 선');
  await a.mouse.up(); await new Promise((r) => setTimeout(r, 800));
  const o2 = await order();
  log((await get(`site/p1/tasks/${fId}/cat`)) === '경량공사' && o2.indexOf(fId) === o2.indexOf(kyung) - 1, '⋮⋮ 끌기 → 줄이 그 자리로, 공종도 그 공종으로');
  await a.keyboard.press('Control+z'); await new Promise((r) => setTimeout(r, 800));
  log((await get(`site/p1/tasks/${fId}/cat`)) === '목공사', 'Ctrl+Z → 줄 순서·공종 되돌아감');
  // ＋공종: 이 공종 아래에 새 공종, 공종 칸 바로 수정
  await a.locator(`td.cat:has(input.catc[value="사인공사"])`).scrollIntoViewIfNeeded(); await a.hover('td.cat:has(input.catc[value="사인공사"])');
  await a.click('td.cat:has(input.catc[value="사인공사"]) [data-addcat]');
  await a.waitForFunction(() => document.activeElement && document.activeElement.classList.contains('catc') && document.activeElement.value === '새 공종');
  await a.keyboard.type('마감공사'); await a.keyboard.press('Enter'); await new Promise((r) => setTimeout(r, 700));
  const newCatTask = Object.entries((await get('site/p1/tasks')) || {}).find(([, t]) => t.cat === '마감공사');
  log(!!newCatTask && newCatTask[1].name === '새 공정' && (await a.locator('td.cat input.catc[value="마감공사"]').count()) === 1, '＋공종 → 새 공종 줄이 생기고 공종 칸에 바로 쓰기');
  await a.keyboard.press('Control+z'); await waitRows(38);
  log((await a.locator('td.cat input.catc[value="마감공사"]').count()) === 0 && !Object.values((await get('site/p1/tasks')) || {}).some((t) => t.cat === '마감공사'), 'Ctrl+Z 한 번 → 새 공종 줄이 통째로 사라짐');
  // 공종 칸 바로 수정: 그 공종 전체 이름 바뀜
  const cc = a.locator('td.cat input.catc[value="사인공사"]'); await cc.fill('사인·간판공사'); await cc.press('Enter'); await new Promise((r) => setTimeout(r, 700));
  log(Object.values((await get('site/p1/tasks')) || {}).some((t) => t.name === '사인물 설치' && t.cat === '사인·간판공사'), '공종 칸을 눌러 바로 수정 → 그 공종 이름이 바뀜');
  await a.keyboard.press('Control+z'); await new Promise((r) => setTimeout(r, 700));
  log(Object.values((await get('site/p1/tasks')) || {}).some((t) => t.name === '사인물 설치' && t.cat === '사인공사'), 'Ctrl+Z → 공종 이름 원래대로');
  // 일정 넣기: 일정 없는 공정의 빈 칸을 끌어 칠하기 (오늘 → 2일 뒤)
  const pdrag = async (from, to, hold) => { await a.locator(from).scrollIntoViewIfNeeded(); const f = await a.locator(from).boundingBox(), t = await a.locator(to).boundingBox(); await a.mouse.move(f.x + f.width / 2, f.y + f.height / 2); await a.mouse.down(); await a.mouse.move(t.x + t.width / 2, t.y + t.height / 2, { steps: 8 }); if (hold) return hold(); await a.mouse.up(); await new Promise((r) => setTimeout(r, 700)); };
  await pdrag(cell(fId, TODAY), cell(fId, plus(2)));
  const f1 = await get(`site/p1/tasks/${fId}`);
  log(f1.start === TODAY && f1.end === plus(2), '빈 칸 끌어 칠하기 → 오늘~2일 뒤');
  await a.keyboard.press('Control+z'); await new Promise((r) => setTimeout(r, 800));
  log(!(await get(`site/p1/tasks/${fId}/start`)) && (await a.locator(`tr[data-t="${fId}"] td.d.on`).count()) === 0, 'Ctrl+Z → 방금 칠한 일정이 사라짐');
  await a.keyboard.press('Control+y'); await new Promise((r) => setTimeout(r, 800));
  log((await get(`site/p1/tasks/${fId}/start`)) === TODAY && (await get(`site/p1/tasks/${fId}/end`)) === plus(2), 'Ctrl+Y → 다시 칠해짐');
  // 끝 손잡이로 늘리기 (→ 4일 뒤)
  await pdrag(`${cell(fId, plus(2))} .hr`, cell(fId, plus(4)));
  const f2 = await get(`site/p1/tasks/${fId}`);
  log(f2.start === TODAY && f2.end === plus(4), '끝 손잡이 끌어 늘리기 → 오늘~4일 뒤');
  // 회색 칸 끌어 옮기기 (+1일): 끄는 동안 제 모습으로 따라오고 저장은 아직
  await pdrag(cell(fId, TODAY), cell(fId, plus(1)), async () => {
    log((await a.locator(`tr.live[data-t="${fId}"]`).count()) === 1 && (await get(`site/p1/tasks/${fId}/start`)) === TODAY && (await a.locator(`${cell(fId, plus(5))}.on`).count()) === 1, '끄는 동안 회색 칸이 따라 움직임 (놓기 전엔 저장 안 함)');
    await a.screenshot({ path: SH + '/s5-dragging.png' });
    await a.mouse.up(); await new Promise((r) => setTimeout(r, 700));
  });
  const f3 = await get(`site/p1/tasks/${fId}`);
  log(f3.start === plus(1) && f3.end === plus(5), `회색 칸 끌어 옮기기 → 하루 뒤로, 기간은 그대로 (${f3.start}~${f3.end})`);
  await pdrag(cell(fId, plus(1)), cell(fId, TODAY));
  const f4 = await get(`site/p1/tasks/${fId}`);
  log(f4.start === TODAY && f4.end === plus(4), '다시 오늘~4일 뒤로');
  // 일정이 있는 공정에도 다른 날 빈 칸을 끌면 그 구간이 더해짐 (여러 구간)
  await pdrag(cell(mokId, plus(10)), cell(mokId, plus(12)));
  const m1 = await get(`site/p1/tasks/${mokId}`);
  log(m1.start === plus(-1) && m1.end === plus(3) && !!m1.plus && !!m1.plus[plus(10)] && !!m1.plus[plus(11)] && !!m1.plus[plus(12)] && Object.keys(m1.plus).length === 3 && (await a.locator(`${cell(mokId, plus(11))}.on`).count()) === 1, '이미 일정이 있어도 다른 날 빈 칸을 끌면 구간이 더해짐 (두 번째·세 번째 구간)');
  await pdrag(cell(mokId, plus(16)), cell(mokId, plus(17)));
  log(Object.keys((await get(`site/p1/tasks/${mokId}/plus`)) || {}).length === 5, '또 다른 날을 끌어도 계속 더해짐');
  await a.keyboard.press('Control+z'); await new Promise((r) => setTimeout(r, 800));
  await a.keyboard.press('Control+z'); await new Promise((r) => setTimeout(r, 800));
  log(!(await get(`site/p1/tasks/${mokId}/plus`)) && (await get(`site/p1/tasks/${mokId}/start`)) === plus(-1), 'Ctrl+Z 두 번 → 더한 구간이 한 단계씩 사라지고 처음 일정은 그대로');
  // 칸 누르기: 하는 날은 쉬는 날로, 다시 누르면 하는 날 / 기간 밖 빈 칸은 그날 더하기
  await a.click(cell(fId, plus(2))); await new Promise((r) => setTimeout(r, 600));
  log((await get(`site/p1/tasks/${fId}/minus/${plus(2)}`)) === true && (await a.locator(`${cell(fId, plus(2))}.on`).count()) === 0, '칸 누르기: 그날만 쉬는 날');
  await a.click(cell(fId, plus(2))); await new Promise((r) => setTimeout(r, 600));
  log((await get(`site/p1/tasks/${fId}/minus/${plus(2)}`)) === null, '다시 누르면 하는 날');
  await a.click(cell(fId, plus(8))); await new Promise((r) => setTimeout(r, 600));
  log((await get(`site/p1/tasks/${fId}/plus/${plus(8)}`)) === true, '빈 칸 누르기: 그날 더하기');
  await a.click(cell(fId, plus(8))); await new Promise((r) => setTimeout(r, 600));
  // 진행률: 완료 체크하면 올라감
  const pct = async () => +(/(\d+)\s*%/.exec(await a.locator('.st-stat:has-text("진행률") .v').innerText()) || [0, -1])[1];
  const p0 = await pct();
  await a.check(`tr[data-t="${wsId}"] input.chk`); await a.waitForFunction((v) => +(/(\d+)\s*%/.exec([...document.querySelectorAll('.st-stat')].find((x) => /진행률/.test(x.innerText)).querySelector('.v').innerText) || [0, -1])[1] > v, p0);
  log((await a.locator(`tr.done[data-t="${wsId}"]`).count()) === 1, `완료 체크 → 진행률 올라감 (${p0}% → ${await pct()}%)`);
  await a.screenshot({ path: SH + '/s1-site.png' });
  // 일정 지우기: ✕ (공정은 표에 남음)
  await a.hover(`tr[data-t="${fId}"]`); await a.click(`tr[data-t="${fId}"] [data-clear]`);
  await new Promise((r) => setTimeout(r, 600));
  const f5 = await get(`site/p1/tasks/${fId}`);
  log(!f5.start && !f5.end && !f5.plus && !f5.minus && f5.name === '필름' && (await a.locator(`tr[data-t="${fId}"]`).count()) === 1 && (await a.locator(`tr[data-t="${fId}"] td.d.on`).count()) === 0, '이름 옆 ✕ → 일정만 지워지고 공정은 표에 남음');
  // 데이터 안 지움: 이전 방식(공종 없음) 공정도 "기타" 로 보임
  await put('site/p1/tasks/old1', { name: '옛날 공정', order: 99, start: TODAY, end: TODAY });
  await a.waitForSelector('tr:has(input.nmc[value="옛날 공정"])');
  log((await a.locator('td.cat input.catc[value=""]').count()) >= 1, '공종 없는 예전 공정도 "기타" 로 보임 (안 사라짐)');
  await a.hover('tr:has(input.nmc[value="옛날 공정"]) input.nmc'); await a.click('tr:has(input.nmc[value="옛날 공정"]) [data-del]'); await new Promise((r) => setTimeout(r, 600));
  log((await get('site/p1/tasks/old1')) === null, '공정 삭제');
  // 넓게 보임 · 출근 없음
  const gw = await a.locator('.gt-card').boundingBox();
  log(gw.width > 1040, `공정표가 오른쪽으로 넓게 보임 (${Math.round(gw.width)}px)`);
  log((await a.locator('[data-att], #attBtn, tr.att').count()) === 0 && !/출근/.test(await a.locator('#main').innerText()), '출근 버튼·출근 줄 없음');
  // 착공·준공 고치기: 주간 스케줄 공사기간도 같이 바뀜 (그 현장만, 다른 칸은 그대로)
  const projects = async () => Object.values((await get(`spaces/${SPACE}/data/projects`)) || {});
  const before = (await projects()).find((x) => x.id === 'p1');
  await a.click('[data-per]'); await a.fill('.gt-per input[name=st]', plus(-12)); await a.fill('.gt-per input[name=en]', plus(-20)); await a.click('.gt-per button[type=submit]');
  await new Promise((r) => setTimeout(r, 600));
  log((await projects()).find((x) => x.id === 'p1').period === before.period, '준공일이 착공일보다 빠르면 저장 안 함');
  await a.fill('.gt-per input[name=en]', plus(30)); await a.click('.gt-per button[type=submit]');
  await a.waitForFunction((d) => document.querySelector('table.gt td.d[data-day]').dataset.day === d, plus(-12));
  const after = (await projects()).find((x) => x.id === 'p1');
  log(after.period === dot(plus(-12)) + '-' + dot(plus(30)) && after.name === before.name && after.build === before.build && (await projects()).length === 4, `착공·준공 고치기 → 주간 스케줄 공사기간 "${after.period}" (다른 칸·다른 현장은 그대로)`);
  log((await a.locator('table.gt td.d[data-day]').last().getAttribute('data-day')) === plus(30) && (await a.locator('thead th.dp.jg').innerText()) === '준공', '표 날짜 범위가 새 착공~준공으로 바뀜');
  // 일정 등록: 회사 캘린더에 현장 이름으로 오늘 하루(종일) 한 건 (다시 눌러도 한 건)
  await a.click('[data-calreg]'); await a.waitForSelector('.st-calf textarea');
  const pre = await a.inputValue('.st-calf textarea');
  log(pre.split('\n').length >= 1 && /^[^\n]+ - [^\n]+/.test(pre), `일정 등록 글칸이 열리고 오늘 공정으로 미리 채워짐 (${pre.split('\n').length}줄)`);
  if (SH) await a.locator('.st-head').screenshot({ path: SH + '/site-calform.png' });
  await a.fill('.st-calf textarea', '목공사 - 벽체 합판 보강\n전기 배선'); await a.click('.st-calf button[type=submit]');
  await a.waitForSelector('.st-flash'); await new Promise((r) => setTimeout(r, 500));
  const items1 = (await get(`spaces/${SPACE}/calendar/items`)) || {}, ci = items1['site-p1-' + TODAY.replace(/-/g, '')];
  log(!!ci && ci.title === '테스트 오피스' && ci.allDay === true && ci.start === new Date(`${TODAY}T00:00:00+09:00`).toISOString() && ci.end === new Date(`${plus(1)}T00:00:00+09:00`).toISOString() && ci.by === '김테스트' && ci.description === '목공사 - 벽체 합판 보강\n전기 배선', '일정 등록 → 회사 캘린더에 현장 이름으로 오늘 하루(종일) 한 건 + 공정 내용 메모');
  log((await a.locator('.st-calf').count()) === 0, '등록하면 글칸이 닫힘');
  await a.click('[data-calreg]'); await a.fill('.st-calf textarea', '도장공사 - 퍼티'); await a.click('.st-calf button[type=submit]'); await new Promise((r) => setTimeout(r, 700));
  { const its = (await get(`spaces/${SPACE}/calendar/items`)) || {}; log(Object.keys(its).filter((k) => k.startsWith('site-')).length === 1 && its['site-p1-' + TODAY.replace(/-/g, '')].description === '도장공사 - 퍼티' && its['site-p1-' + TODAY.replace(/-/g, '')].start === ci.start, '같은 날 다시 등록 → 같은 일정 한 건, 공정 내용만 바뀜 (중복 없음)'); }
  await a.goto(B + 'calendar.html'); await a.waitForFunction(() => /테스트 오피스/.test(document.body.innerText), null, { timeout: 15000 }).catch(() => {});
  log(/테스트 오피스/.test(await a.locator('body').innerText()), 'Calendar 화면에 현장 일정이 보임');
  await a.goto(B + 'site.html'); await a.waitForSelector('.gt');
  // 큰 날짜 · 수정 버튼
  const fs = await a.locator('.st-per .pd b').first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  const h1s = await a.locator('.st-head h1').evaluate((e) => parseFloat(getComputedStyle(e).fontSize)), bw = (await a.locator('[data-per]').boundingBox()).width;
  log((await a.locator('.st-per .pd b').count()) === 2 && fs >= 16 && fs < h1s && bw < 70 && (await a.locator('.st-per .pd b').first().innerText()).startsWith(plus(-12).slice(2).replace(/-/g, '.')) && (await a.locator('[data-per]').innerText()) === '수정', '착공·준공 날짜가 따로 보임(현장 이름보다 작게) + 작은 "수정" 버튼');
  // 캘린더: 공정표 위, 3주, "공종 며칠" 만
  const sun = (d) => { const x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() - x.getDay()); return kst(new Date(x.getTime() + 9 * 3600e3)); };
  const W0 = await a.getAttribute('.st-wk >> nth=0 >> .st-day >> nth=0', 'data-day');
  const cy = (await a.locator('.st-calcard').boundingBox()).y, ty0 = (await a.locator('.gt-card').boundingBox()).y;
  log(cy < ty0, '공정 캘린더가 공정표 위에 있음');
  log((await a.locator('.st-wk').count()) === 3 && W0 === S_add(sun(TODAY), -7), '캘린더 3주: 지난주 · 이번 주 · 다음 주');
  await a.click('[data-wk="7"]'); const W1 = await a.getAttribute('.st-wk >> nth=0 >> .st-day >> nth=0', 'data-day'); await a.click('[data-wk="0"]');
  log(W1 === S_add(W0, 7), '› 누르면 한 주씩 넘어감');
  // 공휴일 이름: 캘린더 날짜 옆에 작게 / 공정표에는 연한 세로 글씨
  const nh = await a.evaluate((t) => Object.keys(window.SB_HOLIDAYS).sort().find((d) => d > t), TODAY), nhName = await a.evaluate((d) => window.SB_HOLIDAYS[d], nh);
  for (let i = 0; i < 70 && !(await a.locator(`.st-month .st-day[data-day="${nh}"]`).count()); i++) await a.click('[data-wk="7"]');
  const hol = a.locator(`.st-month .st-day[data-day="${nh}"] .hol`);
  log((await hol.innerText()) === nhName && (await hol.evaluate((e) => parseFloat(getComputedStyle(e).fontSize))) <= 11, `캘린더: 공휴일 옆에 이름이 작게 (${nh} ${nhName})`);
  await a.click('[data-wk="0"]');
  const tdays = await a.locator('table.gt tbody tr:first-child td.d[data-day]').evaluateAll((els) => els.map((e) => e.dataset.day));
  const hd = await a.evaluate((days) => days.find((d) => window.SB_HOLIDAYS[d]), tdays);
  if (hd) {
    const hn = await a.evaluate((d) => window.SB_HOLIDAYS[d], hd), hc = a.locator(`table.gt tbody tr:first-child td.d[data-day="${hd}"] .holv`);
    const info = await hc.evaluate((e) => { const c = [...e.children], r = e.getBoundingClientRect(), f = c[0].getBoundingClientRect(), l = c[c.length - 1].getBoundingClientRect(); return { n: c.length, h: r.height, w: r.width, fs: parseFloat(getComputedStyle(c[0]).fontSize), col: getComputedStyle(c[0]).color, span: l.bottom - f.top, ov: getComputedStyle(e.parentElement).overflow }; });
    log(info.n === [...hn].filter((c) => c.trim()).length && info.fs >= 14 && /0\.\d+\)$/.test(info.col) && info.h > 300 && info.w < 40 && info.ov === 'visible' && info.span > info.h * 0.8, `공정표: 공휴일 이름이 연하고 크게, 글자 수대로 세로 칸에 꽉 차게 (${hd} ${hn}, 글씨 ${info.fs}px, 칸 높이의 ${Math.round((info.span / info.h) * 100)}%)`);
    await a.evaluate(() => { document.querySelector('.gt-scroll').scrollTop = 400; });
    await new Promise((r) => setTimeout(r, 300));
    const vis = await a.evaluate((d) => { const sc = document.querySelector('.gt-scroll').getBoundingClientRect(); return [...document.querySelectorAll(`table.gt tbody tr:first-child td.d[data-day="${d}"] .holv > i`)].filter((i) => { const r = i.getBoundingClientRect(); return r.top >= sc.top + 80 && r.bottom <= sc.bottom; }).length; }, hd);
    log(vis >= 1, `표를 아래로 내려도 공휴일 글자가 보임 (보이는 글자 ${vis}개)`);
    await a.evaluate(() => { document.querySelector('.gt-scroll').scrollTop = 0; });
  } else log(true, '공정표: (이 기간에는 공휴일이 없어 건너뜀)');
  await hv(mokId);
  const sizes = await a.evaluate((id) => ['[data-clear]', '[data-ins]', '[data-del]'].map((q) => { const b = document.querySelector(`tr[data-t="${id}"] ${q}`).getBoundingClientRect(); return Math.round(b.width) + 'x' + Math.round(b.height); }), mokId);
  log(new Set(sizes).size === 1 && parseInt(sizes[0]) >= 28, `✕ ＋ － 버튼이 모두 같은 크기·모양 (${sizes.join(' / ')})`);
  const segTexts = await a.locator('.st-seg').allInnerTexts();
  log(segTexts.length > 0 && segTexts.every((t) => /^.+ \d+일$/.test(t.trim())) && !segTexts.some((t) => /벽체|설치|작업/.test(t)), `막대는 "공종 며칠" 만 (${segTexts.slice(0, 3).join(' / ')} …)`);
  log((await a.locator('.st-seg[data-cat="전기공사"]').first().innerText()).trim() === '전기공사 19일', '며칠 = 그 공종 공정이 있는 날 (전기공사 19일)');
  const sty = (sel) => a.locator(sel).first().evaluate((e) => { const c = getComputedStyle(e); return { bg: c.backgroundColor, bs: c.borderTopStyle, bc: c.borderTopColor, fg: c.color }; });
  const now = await sty('.st-wk.now .st-seg'), off = await sty('.st-wk:not(.now) .st-seg');
  log(now.bg !== 'rgb(255, 255, 255)' && now.fg !== 'rgb(255, 255, 255)', '이번 주 막대는 파스텔 색이 채워짐 (진한 글씨)');
  log(off.bs === 'dashed' && off.bg === 'rgb(255, 255, 255)' && off.bc === off.fg && off.bc !== 'rgb(255, 255, 255)', '지난주·다음 주 막대는 속이 비고 같은 색 점선');
  // 표 → 캘린더 연동: 표에서 일정 없는 공정에 날짜를 칠하면 그 공종 막대가 바로 생김
  await a.locator('.gt-card').scrollIntoViewIfNeeded();
  const cover = async (cat, d) => a.evaluate(([cat, d]) => { const c = document.querySelector(`.st-month .st-day[data-day="${d}"]`).getBoundingClientRect(); return [...document.querySelectorAll(`.st-seg[data-cat="${cat}"]`)].some((b) => { const r = b.getBoundingClientRect(); return r.left <= c.left + c.width / 2 && r.right >= c.left + c.width / 2 && r.top >= c.top && r.bottom <= c.bottom + 200 && r.top < c.bottom; }); }, [cat, d]);
  log(!(await cover('목공사', plus(7))), '(준비) 7일 뒤에는 목공사 막대가 없음');
  await pdrag(cell(fId, plus(7)), cell(fId, plus(8)));
  await a.waitForFunction(([cat, d]) => { const c = document.querySelector(`.st-month .st-day[data-day="${d}"]`).getBoundingClientRect(); return [...document.querySelectorAll(`.st-seg[data-cat="${cat}"]`)].some((b) => { const r = b.getBoundingClientRect(); return r.left <= c.left + c.width / 2 && r.right >= c.left + c.width / 2 && r.top < c.bottom && r.bottom > c.top; }); }, ['목공사', plus(7)]);
  log(true, '표에서 칠하면 캘린더 막대가 바로 생김 (연동)');
  // 캘린더 → 표 연동: 막대를 끌면 그 공종의 공정이 모두 같이 옮겨짐
  const elec = ['전열,전등라인 배선 배관', '등기구 설치', '콘센트 외 기구 설치'];
  const ids = []; for (const n of elec) ids.push(await a.getAttribute(row(n), 'data-t'));
  const st0 = []; for (const id of ids) st0.push(await get(`site/p1/tasks/${id}/start`));
  await a.evaluate(() => document.querySelector('.st-calcard').scrollIntoView({ block: 'center' }));
  const bb = await a.locator('.st-wk.now .st-seg[data-cat="전기공사"] >> nth=0').boundingBox(), cc0 = await a.locator(`.st-month .st-day[data-day="${TODAY}"]`).boundingBox(), cc1 = await a.locator(`.st-month .st-day[data-day="${plus(1)}"]`).boundingBox();
  const yy0 = bb.y + bb.height / 2;
  await a.mouse.move(cc0.x + cc0.width / 2, yy0); await a.mouse.down(); await a.mouse.move(cc1.x + cc1.width / 2, cc1.y + (yy0 - cc0.y), { steps: 8 });
  const liveRows = await a.locator('tr.live').count(), liveBars = await a.locator('.st-seg.live').count();
  log(liveRows === 3 && liveBars >= 1 && (await get(`site/p1/tasks/${ids[0]}/start`)) === st0[0], '끄는 동안 막대와 표의 그 공종 공정 3줄이 같이 움직임 (놓기 전엔 저장 안 함)');
  await a.screenshot({ path: SH + '/s5-dragging.png' });
  await a.mouse.up(); await new Promise((r) => setTimeout(r, 800));
  const st1 = []; for (const id of ids) st1.push(await get(`site/p1/tasks/${id}/start`));
  log(st1.every((v, i) => v === S_add(st0[i], 1)), '막대 끌기 → 그 공종의 공정이 모두 하루씩 뒤로 (표에도 반영)');
  log(await a.locator(`${cell(ids[0], st1[0])}.on`).count() === 1 && (await a.locator(`${cell(ids[0], st0[0])}.on`).count()) === 0, '표의 회색 칸도 같이 옮겨짐');
  await a.screenshot({ path: SH + '/s1-site.png' });
  await put(`site/p1/tasks/${fId}/start`, null); await put(`site/p1/tasks/${fId}/end`, null); await new Promise((r) => setTimeout(r, 600)); // 뒤 시험을 위해 필름 일정 지움
  // 다른 직원 (소장 아님)
  const { p: b } = await user('b@test.com', '이시험', false);
  await b.waitForSelector('.st-head h1');
  log((await b.locator('[data-calreg]').count()) === 0 && (await b.locator('[data-per]').count()) === 0 && (await b.locator('.st-seg.drag').count()) === 0 && (await b.locator('[data-xlsx]').count()) === 0 && (await b.locator('.gt-add').count()) === 0 && (await b.locator('.gt.edit').count()) === 0 && (await b.locator('.gt [data-clear]').count()) === 0 && (await b.locator('.gt input.chk').count()) === 0, '소장 아닌 직원: 일정 등록·기간 고치기·추가·끌기 없음 (보기만)');
  log((await b.locator('.gt td.d.on').count()) > 0 && (await b.locator('.st-seg').count()) > 0, '다른 직원도 표·캘린더를 봄');
  await b.goto(B + 'band.html'); await b.waitForTimeout(1500);
  await put('board/posts/old_att', { cat: 'attend', text: '옛 출근 글', siteName: '테스트 오피스', uid: 'x', name: '옛', at: 5, commentCount: 0 });
  await b.reload().catch(() => {}); await b.waitForTimeout(1500);
  log(!/옛 출근 글/.test(await b.locator('#list').innerText()) && (await b.locator('#cats button:has-text("출근")').count()) === 0, 'Band 에 "출근" 게시판 없음 (옛 글은 안 보이고 데이터는 보관)');
  log((await get('board/posts/old_att')) !== null, '옛 출근 글 데이터는 지워지지 않음');
  await b.click('#write');
  await b.click('#dlgWrite [data-close]');
  // 홈에는 "오늘 내 현장" 카드가 없음 (빼 달라는 요청)
  await a.goto(B + 'portal.html'); await a.waitForSelector('.grid'); await a.waitForTimeout(1500);
  log((await a.locator('#mySiteCard, #mySites').count()) === 0 && !/오늘 내 현장/.test(await a.locator('body').innerText()), '홈에 "오늘 내 현장" 카드가 없음');
  await a.screenshot({ path: SH + '/s2-home.png' });
  // 홈 "오늘 공정 등록" 카드: 내가 소장인 현장만, 오늘 등록한 내용이 채워져 있고 다시 등록하면 내용만 바뀜
  await a.waitForSelector('#regCard:not(.hidden)', { timeout: 8000 }).catch(() => {});
  log((await a.locator('#regNote').isVisible()) === false && (await a.locator('#regOpenBtn').isVisible()), '홈: 일정 등록 버튼만 보이고 입력칸은 안 보임');
  await a.click('#regOpenBtn'); await a.waitForSelector('#regDlg[open]');
  const regOpts = await a.locator('#regSite option').allInnerTexts();
  log(await a.locator('#regCard').isVisible() && regOpts.join() === '테스트 오피스', `홈: 소장(김테스트)에게 "오늘 공정 등록" 카드, 내가 소장인 진행 현장만 (${regOpts.join(', ')})`);
  await a.waitForFunction(() => document.getElementById('regNote').value === '도장공사 - 퍼티', null, { timeout: 5000 }).catch(() => {});
  log((await a.inputValue('#regNote')) === '도장공사 - 퍼티' && (await a.locator('#regBtn').innerText()) === '내용 고치기' && /오늘 등록됨/.test(await a.locator('#regSt').innerText()), '홈: 오늘 이미 등록한 내용이 글칸에 보이고 버튼은 "내용 고치기"');
  await a.fill('#regNote', '수장공사 - 바닥 마감\n준공 청소'); await a.click('#regBtn'); await a.waitForTimeout(800);
  log(!(await a.locator('#regDlg[open]').count()) && /✓/.test(await a.locator('#regHomeSt').innerText()), '등록하면 창이 닫히고 홈에 결과 표시');
  { const its = (await get(`spaces/${SPACE}/calendar/items`)) || {}; const it = its['site-p1-' + TODAY.replace(/-/g, '')]; log(Object.keys(its).filter((k) => k.startsWith('site-p1')).length === 1 && it.description === '수장공사 - 바닥 마감\n준공 청소' && it.title === '테스트 오피스', '홈에서 등록 → 같은 일정 한 건, 공정 내용이 바뀜'); }
  await put(`spaces/${SPACE}/calendar/items/site-p1-${TODAY.replace(/-/g, '')}`, null); await a.reload(); await a.waitForSelector('#regCard:not(.hidden)'); await a.click('#regOpenBtn'); await a.waitForSelector('#regDlg[open]');
  await a.waitForFunction(() => document.getElementById('regBtn').textContent === '일정 등록' && document.getElementById('regNote').value.length > 0, null, { timeout: 5000 }).catch(() => {});
  log(/ - /.test(await a.inputValue('#regNote')) && (await a.locator('#regBtn').innerText()) === '일정 등록', '홈: 아직 등록 안 했으면 공정표의 오늘 공정으로 미리 채움');
  if (SH) await a.screenshot({ path: SH + '/home-regdlg.png' });
  await a.fill('#regNote', '목공사 - 벽체 합판 보강'); await a.click('#regBtn'); await a.waitForTimeout(800);
  { const it = ((await get(`spaces/${SPACE}/calendar/items`)) || {})['site-p1-' + TODAY.replace(/-/g, '')]; log(!!it && it.allDay && it.by === '김테스트' && it.description === '목공사 - 벽체 합판 보강' && it.start === new Date(`${TODAY}T00:00:00+09:00`).toISOString(), '홈에서 새로 등록 → 오늘 하루 종일 + 공정 내용'); }
  await a.goto(B + 'calendar.html'); await a.waitForFunction(() => /테스트 오피스/.test(document.body.innerText), null, { timeout: 15000 }).catch(() => {});
  await a.locator('text=테스트 오피스').first().click().catch(() => {}); await a.waitForTimeout(500);
  log(/목공사 - 벽체 합판 보강/.test(await a.locator('body').innerText()), 'Calendar: 현장 일정을 누르면 공정 내용이 보임');
  if (SH) await a.screenshot({ path: SH + '/cal-note.png' });
  await a.keyboard.press('Escape');
  // 관리자 (소장 아님): 일정 등록 버튼 보임
  const { p: c } = await user('c@test.com', '박관리', true);
  await c.waitForSelector('.st-head h1');
  log((await c.locator('[data-calreg]').count()) === 1 && (await c.locator('[data-xlsx]').count()) === 1 && (await c.locator('[data-per]').count()) === 1, '관리자: 일정 등록 · 기간 고치기 · 수정 가능');
  await c.goto(B + 'portal.html'); await c.waitForSelector('#regCard:not(.hidden)', { timeout: 8000 }).catch(() => {});
  { await c.click('#regOpenBtn'); const o = await c.locator('#regSite option').allInnerTexts(); log(await c.locator('#regOpenBtn').isVisible() && o.includes('테스트 오피스') && o.includes('기간 미정 현장') === false && o.length >= 1, `홈: 관리자(소장 아님)도 "오늘 공정 등록" 카드가 보이고 모든 진행 현장을 고름 (${o.join(', ')})`); }
  await c.keyboard.press('Escape');
  const shotGt = async (pg, f) => { await pg.locator('.gt-card').scrollIntoViewIfNeeded(); const bx = await pg.locator('.gt-card').boundingBox(); await pg.screenshot({ path: SH + '/' + f, clip: { x: bx.x, y: bx.y, width: bx.width, height: Math.min(bx.height, 360) } }); };
  // 공무팀·시공팀: 소장이 아니어도 모든 현장 공정표를 고침 / 관리부(다른 팀)는 보기만
  const { p: e1 } = await user('e1@test.com', '정시공', false);
  await e1.waitForSelector('.st-head h1'); await e1.waitForTimeout(400);
  log((await e1.locator('[data-xlsx]').count()) === 1 && (await e1.locator('[data-clearall]').count()) === 1 && (await e1.locator('.st-seg.drag').count()) > 0 && (await e1.locator('[data-ins]').count()) > 0, '시공팀(소장 아님): 엑셀 올리기·전체 삭제·끌기·줄 추가 보임');
  const e1Id = await e1.getAttribute('tr[data-t]', 'data-t'); const e1Nm = e1.locator(`tr[data-t="${e1Id}"] input.nmc`); const e1Old = await e1Nm.inputValue();
  await e1Nm.fill('시공팀 수정'); await e1Nm.press('Enter'); await e1.waitForTimeout(700);
  log((await get(`site/p1/tasks/${e1Id}/name`)) === '시공팀 수정', '시공팀: 공정 이름 수정이 저장됨');
  await put(`site/p1/tasks/${e1Id}/name`, e1Old); await shotGt(e1, 's-team-edit.png'); await e1.close();
  const { p: e2 } = await user('e2@test.com', '최공무', false);
  await e2.waitForSelector('.st-head h1'); await e2.waitForTimeout(400);
  log((await e2.locator('[data-xlsx]').count()) === 1 && (await e2.locator('[data-clearall]').count()) === 1, '공무팀(소장 아님): 엑셀 올리기·전체 삭제 보임');
  await e2.close();
  const { p: e3 } = await user('e3@test.com', '한관리', false);
  await e3.waitForSelector('.st-head h1'); await e3.waitForTimeout(400);
  log((await e3.locator('[data-xlsx]').count()) === 0 && (await e3.locator('[data-clearall]').count()) === 0 && (await e3.locator('[data-ins]').count()) === 0 && (await e3.locator('.st-seg.drag').count()) === 0 && (await e3.locator('[data-print]').count()) === 1, '관리부(다른 팀): 보기·인쇄만');
  await shotGt(e3, 's-team-view.png');
  await e3.goto(B + 'portal.html'); await e3.waitForSelector('.grid'); await e3.waitForTimeout(2000);
  log(!(await e3.locator('#regCard').isVisible()), '홈: 소장 현장이 없는 사람은 "오늘 공정 등록" 카드 안 보임');
  await e3.close();
  // 휴대폰
  const { p: m } = await user('a@test.com', '김테스트', false, { ...devices['iPhone 13'] });
  await m.waitForSelector('.st-head h1'); await m.waitForTimeout(500);
  log(await m.locator('#pick').isVisible(), '휴대폰: 현장 고르기 칸');
  log((await m.locator('.gt-pc').isVisible()) && /PC에서 확인/.test(await m.locator('.gt-pc').innerText()) && !(await m.locator('.gt-scroll').isVisible()), '휴대폰: 공정표는 가려지고 "PC에서 확인" 안내만 보임');
  log(!(await m.locator('.gt-card [data-xlsx], .gt-card [data-print]').first().isVisible().catch(() => false)), '휴대폰: 공정표 카드의 버튼도 숨김');
  log((await m.locator('.st-wk').count()) === 3 && (await m.locator('.st-seg.drag').count()) === 0 && (await m.locator('.st-seg').count()) > 0, '휴대폰: 3주 캘린더는 보기만');
  await m.screenshot({ path: SH + '/s3-mobile.png', fullPage: true });
  await m.goto(B + 'portal.html'); await m.waitForSelector('#regCard:not(.hidden)', { timeout: 8000 }).catch(() => {});
  { const bx = await m.locator('#regCard').boundingBox(); const vw = m.viewportSize().width; log(!!bx && bx.x >= 0 && bx.x + bx.width <= vw + 1 && (await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)), '휴대폰 홈: "오늘 공정 등록" 카드가 화면 폭 안에 들어감 (가로 밀림 없음)'); }
  if (SH) { await m.evaluate(() => scrollTo(0, 0)); await m.screenshot({ path: SH + '/home-mobile.png' }); }
  await m.click('#regOpenBtn'); await m.waitForSelector('#regDlg[open]'); await m.waitForTimeout(600);
  { const bx = await m.locator('#regDlg').boundingBox(); log(!!bx && bx.x >= 0 && bx.x + bx.width <= m.viewportSize().width + 1, '휴대폰: 일정 등록 창이 화면 폭 안에 들어감'); }
  if (SH) await m.screenshot({ path: SH + '/home-regdlg-mobile.png' });
  await m.keyboard.press('Escape');
  await m.goto(B + 'site.html'); await m.waitForSelector('.st-head h1');
  // 현장 공정 전체 삭제 (+ Ctrl+Z 로 한 번에 복구)
  await a.goto(B + 'site.html'); await a.waitForSelector('.gt');
  const nBefore = await a.locator('tr[data-t]').count(), keysBefore = Object.keys((await get('site/p1/tasks')) || {}).length;
  await a.click('[data-clearall]'); await a.waitForFunction(() => document.querySelectorAll('tr[data-t]').length === 0);
  log(nBefore > 10 && (await get('site/p1/tasks')) === null && (await a.locator('[data-clearall]').count()) === 0 && (await a.locator('.gt-card').innerText()).includes('아직 공정이 없어요'), `"전체 삭제" → 이 현장 공정 ${nBefore}개가 모두 지워짐`);
  log(Object.keys((await get('site/p2/tasks')) || {}).length === 0 && (await a.locator('#side').innerText()).includes('테스트 오피스'), '다른 현장 데이터는 그대로');
  await a.keyboard.press('Control+z'); await a.waitForFunction((n) => document.querySelectorAll('tr[data-t]').length === n, nBefore);
  log(Object.keys((await get('site/p1/tasks')) || {}).length === keysBefore && (await a.locator('td.d.on').count()) > 0, 'Ctrl+Z → 전체 삭제가 한 번에 되돌아옴 (이름·날짜 모두)');
  // ---------- 현장 직접 등록 (수주 전) · 옮기기 · 삭제 ----------
  await a.goto(B + 'site.html'); await a.waitForSelector('.st-head h1');
  await a.click('#side [data-newsite]'); await a.waitForSelector('.st-newf');
  await a.fill('.st-newf input[name=name]', '수주전 테스트'); await a.fill('.st-newf input[name=st]', plus(3)); await a.fill('.st-newf input[name=en]', plus(30)); await a.fill('.st-newf input[name=boss]', '이시험');
  await a.screenshot({ path: SH + '/s4-new-form.png' });
  await a.click('.st-newf button[type=submit]');
  await a.waitForFunction(() => /수주전 테스트/.test((document.querySelector('.st-head h1') || {}).textContent || ''));
  const mid = decodeURIComponent(new URL(a.url()).hash.replace('#s=', ''));
  const mi0 = await get(`site/${mid}/info`);
  log(/^m-/.test(mid) && mi0 && mi0.name === '수주전 테스트' && mi0.st === plus(3) && mi0.en === plus(30) && mi0.boss === '이시험' && mi0.uid === aUid, '현장 직접 등록 → site/m-…/info 에 저장 (주간 스케줄은 그대로)');
  const projAfter = await get(`spaces/${SPACE}/data/projects`);
  log(projAfter.length === 4, '주간 스케줄 현장 목록은 바뀌지 않음');
  log(/수주 전 · 직접 등록\s*수주전 테스트/.test(await a.locator('#side').innerText()) && /소장: 이시험 사원/.test(await a.locator('.st-head').innerText()), '왼쪽 목록 "수주 전 · 직접 등록" 묶음 + 소장 이름');
  await a.setInputFiles('[data-xlsxfile]', { name: '공정표.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: buildXlsx(plus(3)) });
  await a.waitForFunction(() => document.querySelectorAll('tr[data-t]').length === 37);
  log(Object.keys((await get(`site/${mid}/tasks`)) || {}).length === 37, '직접 등록 현장도 엑셀 올리기 (공정 37개)');
  log((await a.locator('.gp-in').count()) === 1 && /수주전 테스트/.test(await a.locator('.gp-n').innerText()), '인쇄용 공정표도 같은 모양으로 만들어짐');
  await a.screenshot({ path: SH + '/s5-manual-site.png' });
  // 정보 고치기
  await a.click('[data-per]'); await a.fill('.st-infof input[name=name]', '수주전 테스트2'); await a.click('.st-infof button[type=submit]');
  await a.waitForFunction(() => /수주전 테스트2/.test(document.querySelector('.st-head h1').textContent));
  log((await get(`site/${mid}/info/name`)) === '수주전 테스트2', '현장 정보 고치기 (이름)');
  // 소장(만든 사람 아님): 공정은 고칠 수 있지만 삭제·옮기기 버튼은 없음
  // (b = 이시험, 위에서 로그인한 그 사람)
  await b.goto(B + 'site.html#s=' + encodeURIComponent(mid)); await b.waitForSelector('.st-head h1'); await b.waitForTimeout(400);
  log((await b.locator('[data-delsite]').count()) === 0 && (await b.locator('[data-movesite]').count()) === 0 && (await b.locator('[data-xlsx]').count()) === 1, '소장(만든 사람 아님): 공정표는 고치고, 현장 삭제·옮기기는 안 보임');
  // 이름을 틀리게 쓰면 지우지 않음
  globalThis.PROMPT = '아무거나'; await a.click('[data-delsite]'); await a.waitForTimeout(600);
  log(!!(await get(`site/${mid}/info`)), '현장 삭제: 이름을 틀리게 쓰면 안 지워짐');
  // 수주됨 → 주간 스케줄 현장(기간 미정 현장 p3)으로 옮기기
  await a.click('[data-movesite]'); await a.selectOption('.st-movef select[name=to]', 'p3'); await a.click('.st-movef button[type=submit]');
  await a.waitForFunction(() => /기간 미정 현장/.test((document.querySelector('.st-head h1') || {}).textContent || ''));
  const p3t = Object.keys((await get('site/p3/tasks')) || {}).length;
  log(p3t === 37 && (await get(`site/${mid}`)) === null && !/수주전 테스트/.test(await a.locator('#side').innerText()), `주간 스케줄 현장으로 옮기기 → 공정 ${p3t}개 옮겨지고 직접 등록 현장은 없어짐`);
  // 새로 하나 더 만들어 삭제 (공정도 같이)
  await a.click('#side [data-newsite]'); await a.waitForSelector('.st-newf'); await a.fill('.st-newf input[name=name]', '지울 현장'); await a.click('.st-newf button[type=submit]');
  await a.waitForFunction(() => /지울 현장/.test((document.querySelector('.st-head h1') || {}).textContent || ''));
  const did = decodeURIComponent(new URL(a.url()).hash.replace('#s=', ''));
  await a.click('[data-addfirst]'); await a.waitForFunction(() => document.querySelectorAll('tr[data-t]').length === 1); await a.keyboard.press('Enter'); await a.waitForTimeout(400);
  log(Object.keys((await get(`site/${did}/tasks`)) || {}).length === 1, '기간 없이 등록한 현장에 줄 추가');
  // 기간 없는 현장도 오늘 하루 일정 등록 됨 → 현장 삭제하면 그 일정도 같이 지워짐 (예전 공사기간 한 건 포함, 다른 현장 일정은 그대로)
  const dck = did.replace(/[.#$\[\]\/]/g, '_');
  await put(`spaces/${SPACE}/calendar/items/site-${dck}`, { title: '지울 현장', start: '2026-01-01T00:00:00.000Z', allDay: true });
  await a.click('[data-calreg]'); await a.click('.st-calf button[type=submit]'); await a.waitForTimeout(700);
  log(!!((await get(`spaces/${SPACE}/calendar/items`)) || {})[`site-${dck}-${TODAY.replace(/-/g, '')}`], '기간 없는 현장도 오늘 하루 일정 등록');
  globalThis.PROMPT = '지울 현장'; await a.click('[data-delsite]');
  await a.waitForFunction(() => !/지울 현장/.test(document.querySelector('#side').textContent)); await a.waitForTimeout(700);
  { const ks = Object.keys((await get(`spaces/${SPACE}/calendar/items`)) || {}); log(!ks.some((k) => k.startsWith(`site-${dck}`)) && ks.includes('site-p1-' + TODAY.replace(/-/g, '')), '현장 삭제 → 그 현장 캘린더 일정만 지워짐 (다른 현장 일정은 그대로)'); }
  log((await get(`site/${did}`)) === null && Object.keys((await get('site/p3/tasks')) || {}).length === 37 && Object.keys((await get('site/p1/tasks')) || {}).length > 10, '현장 삭제 → 그 현장과 공정만 지워짐 (다른 현장은 그대로)');
  // 휴대폰에도 등록 버튼
  log(await m.locator('#main [data-newsite]').isVisible(), '휴대폰: "현장 직접 등록" 버튼');
  // ---- Design 메뉴: 설계팀 스케줄 (저장 자리 site/<id>/design) ----
  const siteBefore = JSON.stringify(await get('site/p1/tasks'));
  await a.goto(B + 'design.html#s=p4'); await a.waitForSelector('.st-calcard [data-entry]');
  const ds = await a.locator('#side').innerText();
  log(/^PROJECT \(수주\)\s*테스트 오피스[\s\S]*지난 현장[\s\S]*수주 전\s*수주 전 현장$/.test(ds.trim()) && !/직접 등록|진행 현장|기간 미정$/m.test(ds.replace('기간 미정 현장', '')), 'Design 목록 = 주간 스케줄 그대로 (PROJECT 는 전부, 수주 전 따로, 직접 등록 없음)');
  log(/수주 전 현장/.test(ds) && (await a.locator('#main [data-calreg], #main [data-per], #side [data-newsite], .gt, .st-stats').count()) === 0, 'Design: "수주 전" 현장도 목록에, 캘린더만 (표·통계·시공 버튼 없음)');
  const day = (n) => `.st-month .st-day[data-day="${S_add(TODAY, n)}"]`, dz = async () => Object.values((await get('site/p4/design')) || {});
  const midD = async (sel) => { const r = await a.locator(sel).boundingBox(); return [r.x + r.width / 2, r.y + r.height - 8]; };
  const dragTo = async (from, to) => { await a.mouse.move(...await midD(from)); await a.mouse.down(); await a.mouse.move(...await midD(to), { steps: 8 }); await a.mouse.up(); };
  await a.locator(day(0)).scrollIntoViewIfNeeded();
  await dragTo(day(0), day(2)); await a.waitForSelector('.st-entry[open]');
  log((await a.inputValue('.st-entry [name=st]')) === TODAY && (await a.inputValue('.st-entry [name=en]')) === S_add(TODAY, 2) && (await a.locator('.st-entry option[value]:not([value=""])').count()) === 26 && (await a.locator('.st-wk').count()) === 5, 'Design: 5주 캘린더 · 날짜를 끌면 창 (시작·끝 채워짐, 항목 25개 + 직접 입력)');
  await a.selectOption('.st-entry [name=item]', '수주 전 · 실측 및 미팅'); await a.click('.st-entry [type=submit]'); await a.waitForSelector('.st-seg'); await a.waitForTimeout(400);
  let d = await dz();
  log(d.length === 1 && d[0].cat === '수주 전' && d[0].name === '실측 및 미팅' && d[0].start === TODAY && d[0].end === S_add(TODAY, 2) && (await get('site/p4/tasks')) === null, 'Design: 설계 자리에만 저장');
  await a.screenshot({ path: SH + '/s9-design.png' });
  await a.locator('.st-seg.now').first().click(); await a.waitForSelector('.st-entry[open]');
  log((await a.inputValue('.st-entry [name=item]')) === '수주 전 · 실측 및 미팅' && (await a.inputValue('.st-entry [name=st]')) === TODAY, 'Design: 막대를 누르면 고치기 창');
  await a.fill('.st-entry [name=en]', S_add(TODAY, 1)); await a.click('.st-entry [type=submit]'); await a.waitForTimeout(500);
  log((await dz())[0].end === S_add(TODAY, 1), 'Design: 끝 날짜 고치기');
  await dragTo(`.st-seg.now`, day(2)); await a.waitForTimeout(500);
  d = await dz(); log(d.length === 1 && d[0].start > TODAY && !(await a.locator('.st-entry[open]').count()), 'Design: 막대를 끌면 옮겨짐');
  await a.keyboard.press('Control+z'); await a.waitForTimeout(500);
  log((await dz())[0].start === TODAY, 'Design: Ctrl+Z 로 되돌림');
  await a.locator('.st-seg.now').first().click(); await a.click('.st-entry [data-x=del]'); await a.waitForTimeout(500);
  log((await dz()).length === 0, 'Design: 삭제');
  await a.click('[data-entry]'); await a.selectOption('.st-entry [name=item]', '수주 후 · 평면 수정'); await a.click('.st-entry [type=submit]'); await a.waitForSelector('.st-seg');
  await a.click('[data-entry]'); await a.selectOption('.st-entry [name=item]', '_own'); await a.fill('.st-entry [name=own]', '모형 제작'); await a.click('.st-entry [type=submit]'); await a.waitForTimeout(500);
  log((await dz()).some((t) => t.name === '모형 제작' && t.cat === '수주 후' && t.start === TODAY), 'Design: 직접 입력한 항목이 저장됨');
  const far = S_add(TODAY, 70);
  await a.click('[data-entry]'); await a.selectOption('.st-entry [name=item]', '수주 후 · 준공'); await a.fill('.st-entry [name=st]', far); await a.fill('.st-entry [name=en]', far); await a.click('.st-entry [type=submit]'); await a.waitForTimeout(500);
  await a.click('[data-all]');
  log((await a.locator(`.st-day[data-day="${far}"]`).count()) === 1 && (await a.locator('.st-wk').count()) >= 11 && (await a.locator('[data-wk]').count()) === 0, 'Design 전체 보기: 첫 일정부터 준공까지');
  await a.screenshot({ path: SH + '/s12-design-all.png', fullPage: true });
  const [dl] = await Promise.all([a.waitForEvent('download', { timeout: 30000 }), a.click('[data-flow]').then(async () => { await a.waitForSelector('.sp-ov button'); await a.locator('.sp-ov button', { hasText: '저장' }).click(); })]);
  await dl.saveAs(SH + '/s13-flow.pdf');
  { const f = require('fs').readFileSync(SH + '/s13-flow.pdf'); log(f.subarray(0, 4).toString() === '%PDF' && f.length > 20000, 'Design: 흐름표 PDF 저장'); } // 시험 브라우저는 한글 파일 이름을 안 알려 줌
  await a.locator('.sp-ov button', { hasText: '닫기' }).click(); await a.click('[data-all]');
  log((await a.locator('.st-wk').count()) === 5 && (await a.locator('.st-flow').count()) === 0, 'Design: 5주 보기로 돌아옴');
  await a.click('[data-all]'); await a.locator(`.st-seg[data-d="${far}"]`).click(); await a.click('.st-entry [data-x=del]'); await a.waitForTimeout(500); await a.click('[data-all]');
  await a.locator('.st-seg.now', { hasText: '모형 제작' }).click(); await a.click('.st-entry [data-x=del]'); await a.waitForTimeout(500);
  log(JSON.stringify(await get('site/p1/tasks')) === siteBefore, 'Design 을 써도 시공 공정표는 그대로');
  const { p: z } = await user('z@test.com', '정시공', false);
  await z.goto(B + 'design.html#s=p4'); await z.waitForSelector('.st-seg');
  await z.locator('.st-month .st-day.today').click(); await z.waitForTimeout(300);
  log((await z.locator('[data-entry], .st-entry[open], .st-seg.drag').count()) === 0 && /보기만/.test(await z.locator('.st-calcard').innerText()), 'Design: 설계팀이 아니면 보기만');
  await a.setViewportSize({ width: 390, height: 800 }); await a.reload().catch(() => {}); await a.waitForSelector('.st-head h1'); await a.screenshot({ path: SH + '/s10-design-phone.png' });
  await a.locator('.st-seg').first().click(); await a.waitForSelector('.st-entry[open]');
  log((await a.inputValue('.st-entry [name=item]')) === '수주 후 · 평면 수정' && (await a.locator('.st-entry [data-x=del]').count()) === 1, 'Design 휴대폰: 막대를 누르면 고치기 창');
  await a.screenshot({ path: SH + '/s11-design-entry.png' });
  // 구글 로그인 꺼진 기기
  const P = await br.newContext(); await P.addInitScript(() => { try { document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '#sbWn{display:none!important}'; document.head.appendChild(st); }); } catch {} try { localStorage.setItem('sb_emu', '1'); } catch {} });
  const pp = await P.newPage(); pp.on('pageerror', (e) => errs.push(e.message));
  await pp.goto(B + 'site.html'); await pp.waitForTimeout(1200);
  log((await pp.locator('#wsGate:not(.hidden)').count()) === 0 && /시험 중/.test(await pp.locator('#main').innerText()), '구글 로그인 꺼진 기기: 안내 + 버튼');
  console.log('\n페이지 오류:', errs.length ? errs.join('\n') : '없음');
  console.log(fails ? `실패 ${fails}개` : '모두 통과');
  await br.close(); process.exit(fails || errs.length ? 1 : 0);
})().catch((e) => { console.error('시험 중단:', e.message); process.exit(1); });
