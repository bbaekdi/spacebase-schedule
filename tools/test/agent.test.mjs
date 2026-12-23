// 외부 AI 비서 길(worker/agent.js) 시험: 연습용 Firebase 에서. 실행: (에뮬레이터 켠 뒤, 저장소 맨 위에서) node tools/test/agent.test.mjs
// 확인: 열쇠 없음/틀림/읽기·쓰기 구분, 읽기(모든 종류, 쓴 사람 값은 안 나옴), A/S·프로젝트·공지 등록, 알림, 두 번 등록 막기, AI 글만 수정, 삭제 없음.
import { webcrypto as C, createHash } from 'crypto';
import { execFileSync } from 'child_process';
import { agent } from '../../worker/agent.js';
const DB = 'http://127.0.0.1:9000', NS = '?ns=spacebase-schedule-default-rtdb';
const put = (p, v) => fetch(DB + '/' + p + '.json' + NS, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify(v) });
const get = async (p) => (await fetch(DB + '/' + p + '.json' + NS, { headers: { Authorization: 'Bearer owner' } })).json();
let fails = 0; const log = (ok, m) => { if (!ok) fails++; console.log((ok ? '✓ ' : '✗ ') + m); };
const fakeSA = JSON.stringify({ private_key: 'test-only-not-real' });
const vEnv = { ...process.env, FIREBASE_SERVICE_ACCOUNT: fakeSA };
const VAPID_PUBLIC = execFileSync('node', ['tools/vapid.mjs', 'public'], { env: vEnv }).toString();
const VAPID_PRIVATE = execFileSync('node', ['tools/vapid.mjs', 'private'], { env: vEnv }).toString();
const env = { TEST_DB: DB, SB_CODE: 'test-code', AGENT_READ_KEY: 'read-key-1', AGENT_WRITE_KEY: 'write-key-1', FIREBASE_SERVICE_ACCOUNT: fakeSA, VAPID_PUBLIC, VAPID_PRIVATE };
const reply = (b, st = 200) => new Response(b, { status: st });
const call = async (method, path, { key, body, headers } = {}) => {
  const h = { ...(key ? { Authorization: 'Bearer ' + key } : {}), ...headers };
  const r = await agent(new Request('https://x' + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined }), env, new URL('https://x' + path), reply);
  return { st: r.status, t: await r.text() };
};
// 가짜 휴대폰 알림 서버
const got = []; const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opt) => { const s = String(url); if (s.startsWith('https://push.test/ok')) { got.push(s); return new Response('', { status: 201 }); } return realFetch(url, opt); };
const ua = await C.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
const uaPub = Buffer.from(await C.subtle.exportKey('raw', ua.publicKey)).toString('base64url');
const authSecret = Buffer.from(C.getRandomValues(new Uint8Array(16))).toString('base64url');

await put('', null);
await put('ws/members', { uidB: { name: '이시험', email: 'b' }, uidC: { name: '박끔', email: 'c' } });
await put('push/subs', { uidB: { d1: { endpoint: 'https://push.test/ok1', p256dh: uaPub, auth: authSecret } }, uidC: { d2: { endpoint: 'https://push.test/ok2', p256dh: uaPub, auth: authSecret } } });
await put('push/prefs/uidC', { kinds: { notice: false } });
const now = Date.now();
await put('board/posts', {
  p1: { cat: 'as', siteName: '테스트현장', text: '요청내용 :\n문 손잡이 010-1234-5678', name: '김테스트', uid: 'uidA', at: now, form: { req: '문 손잡이', phone: '010-1234-5678' } },
  p2: { cat: 'anon', text: '익명글', dh: 'a'.repeat(64), at: now - 1000 },
  p3: { cat: 'notice', title: '지운 글', text: 'x', name: '김테스트', uid: 'uidA', at: now - 2000, deleted: { at: 1 } },
  p4: { cat: 'attend', text: '출근', name: '김테스트', uid: 'uidA', at: now - 3000 },
  p5: { cat: 'request', title: '요청', text: '고쳐 주세요', name: '김테스트', uid: 'uidA', at: now - 4000 },
});
const day = new Date().toISOString().slice(0, 10);
const SP = 'spaces/' + createHash('sha256').update('spacebase:test-code').digest('hex');
await put(SP + '/calendar/items', { h1: { title: '사람 일정', start: day + 'T01:00:00.000Z', end: day + 'T02:00:00.000Z', by: '김테스트', assignee: '영' } });
await put(SP + '/band/events', [{ title: '밴드 일정', start: day + 'T03:00:00.000Z', end: day + 'T04:00:00.000Z' }]);
await put('site/s1/tasks', { t1: { start: '2000-01-01', end: '2000-01-02', name: 'a' }, t2: { start: '2999-01-01', end: '2999-01-02', name: 'b' } });
await put('spaces/' + createHash('sha256').update('spacebase:test-code').digest('hex') + '/data/projects', [{ id: 's1', name: '테스트현장', period: '1.1-2.2', build: '영' }]);

log((await call('GET', '/agent/export.json')).st === 401, '열쇠 없으면 읽기 막힘');
log((await call('GET', '/agent/export.json', { key: 'bad' })).st === 401, '틀린 열쇠 막힘');
log((await call('GET', '/agent/export.json?key=read-key-1')).st === 401, '주소에 붙인 열쇠는 안 받음 (헤더만)');
const rd = await call('GET', '/agent/export.json', { key: 'read-key-1' }); const j = JSON.parse(rd.t);
log(rd.st === 200 && j.posts.length === 5, '읽기 열쇠로 읽기: 모든 종류 5개 (A/S·익명·지운 글·출근·업데이트 요청)');
log(j.posts.some((p) => p.cat === 'anon') && j.posts.find((p) => p.id === 'p3').deleted === true, '익명 글·지운 글도 나옴 (지운 글은 deleted 표시)');
log(!rd.t.includes('uidA') && !rd.t.includes('aaaaaaaa'), '쓴 사람을 가리키는 값(uid, dh)은 안 나옴');
log(rd.t.includes('010-1234-5678'), '전화번호도 그대로 나옴');
log(j.sites.length === 1 && j.sites[0].progress === 50 && j.sites[0].name === '테스트현장', '현장 공정률 50% + 현장 이름');
log(JSON.parse((await call('GET', '/agent/export.json?cat=as&limit=10', { key: 'read-key-1' })).t).posts.length === 1, 'cat=as 로 A/S 만 골라 읽기');
log((await call('GET', '/agent/export.json', { key: 'write-key-1' })).st === 200, '쓰기 열쇠로도 읽기는 됨');
log((await call('GET', '/agent/export.json', { headers: { 'X-Agent-Key': 'read-key-1' } })).st === 200, 'X-Agent-Key 헤더도 됨');

const as = { cat: 'as', requestId: 'req-as-0001', siteName: '테스트현장', form: { kind: '하자보수', plan: '2026-12-20', recv: '2026-12-15', contact: '홍길동 팀장', phone: '010-9999-8888', req: '문이 안 닫힘' } };
log((await call('POST', '/agent/posts', { key: 'read-key-1', body: as })).st === 401, '읽기 열쇠로는 등록 불가');
const c1 = await call('POST', '/agent/posts', { key: 'write-key-1', body: as });
log(c1.st === 201 && JSON.parse(c1.t).id === 'ai-req-as-0001', 'A/S 등록');
const sv = await get('board/posts/ai-req-as-0001');
log(sv && sv.cat === 'as' && sv.name === 'AI 비서' && sv.uid === 'ai-assistant' && sv.siteName === '테스트현장' && sv.asState.status === 'new' && sv.form.req === '문이 안 닫힘', 'DB 에 AI 비서·A/S 상태 new 로 저장');
log(sv.text.startsWith('1.발주처명 : 테스트현장\n2.A/S 형태 : 하자보수\n3.A/S 예정일 : 12월 20일\n4.접수일 : 12월 15일\n5.발주처 담당자 : 홍길동 팀장 010-9999-8888\n요청내용 :\n문이 안 닫힘'), '글 본문이 사람이 쓰는 A/S 양식 모양');
log(JSON.parse(c1.t).notified === 2, '알림 켠 회원 2명에게 알림 감 (uidB, uidC)');
const c2 = await call('POST', '/agent/posts', { key: 'write-key-1', body: as });
log(JSON.parse(c2.t).created === false && Object.keys(await get('board/posts')).filter((k) => k.startsWith('ai-')).length === 1, '같은 requestId 두 번 → 1개');
log((await call('POST', '/agent/posts', { key: 'write-key-1', body: { ...as, requestId: 'req-as-0002', form: { kind: 'x' } } })).st === 400, 'A/S 요청내용 없으면 거절');
log((await call('POST', '/agent/posts', { key: 'write-key-1', body: { ...as, requestId: 'req-as-0003', form: { req: 'x', plan: '내일' } } })).st === 400, '날짜 형식이 틀리면 거절');

const pr = { cat: 'project', requestId: 'req-pr-0001', siteName: '새현장', form: { type: '오피스', address: '서울 어딘가', area: '100', start: '2027-01-10', end: '2027-03-31', contact: '김 팀장', phone: '010-1111-2222', etc: '예산 미정' } };
const c3 = await call('POST', '/agent/posts', { key: 'write-key-1', body: pr });
const pv = await get('board/posts/ai-req-pr-0001');
log(c3.st === 201 && pv.siteName === '새현장' && pv.form.client === '새현장' && pv.form.area === '100.0 PY' && pv.form.period === '27년 01월 10일~27년 03월 31일' && !pv.asState, '프로젝트 등록 (발주처명 기본값=현장 이름, 평수 PY, 공사기간 글자)');
log(pv.text.startsWith('1. 발주처명 _ 새현장\n2. 형태 _ 오피스'), '프로젝트 본문이 사람이 쓰는 양식 모양');
log((await call('POST', '/agent/posts', { key: 'write-key-1', body: { cat: 'project', requestId: 'req-pr-0002', form: {} } })).st === 400, '프로젝트 현장 이름 없으면 거절');
log((await call('POST', '/agent/posts', { key: 'write-key-1', body: { ...pr, requestId: 'req-pr-0003', form: { start: '2027-05-01', end: '2027-04-01' } } })).st === 400, '준공일이 시작일보다 빠르면 거절');

const nt = { cat: 'notice', requestId: 'req-nt-0001', title: '휴무 안내', text: '내일은 쉽니다.' };
const before = got.length;
const c4 = await call('POST', '/agent/posts', { key: 'write-key-1', body: nt });
const nv = await get('board/posts/ai-req-nt-0001');
log(c4.st === 201 && nv.title === '휴무 안내' && nv.text === '내일은 쉽니다.' && !nv.form, '공지 등록 (제목·내용)');
log(JSON.parse(c4.t).notified === 1 && got.length === before + 1, '공지 알림은 공지를 끈 회원(uidC)에게 안 감');
log((await call('POST', '/agent/posts', { key: 'write-key-1', body: { cat: 'notice', requestId: 'req-nt-0002', title: '', text: 'x' } })).st === 400, '공지 제목 없으면 거절');
log((await call('POST', '/agent/posts', { key: 'write-key-1', body: { cat: 'anon', requestId: 'req-an-0001', text: 'x' } })).st === 400, '익명·업데이트 요청 같은 다른 종류는 거절');
log((await call('POST', '/agent/posts', { key: 'write-key-1', body: { cat: 'notice', requestId: 'req-nt-0003', title: 'x'.repeat(80), text: 'y'.repeat(6000) } })).st === 201 && (await get('board/posts/ai-req-nt-0003')).title.length === 50, '너무 긴 제목은 50자로 자름');

log((await call('PUT', '/agent/posts/ai-req-as-0001', { key: 'write-key-1', body: { form: { req: '문이 안 닫히고 소리가 남' } } })).st === 200, 'AI 글 수정');
const ev = await get('board/posts/ai-req-as-0001');
log(ev.form.req === '문이 안 닫히고 소리가 남' && ev.form.phone === '010-9999-8888' && ev.siteName === '테스트현장' && ev.text.includes('소리가 남') && ev.editedAt, '고친 칸만 바뀌고 나머지·본문 같이 갱신');
log((await call('PUT', '/agent/posts/p1', { key: 'write-key-1', body: { form: { req: 'x' } } })).st === 404, '사람 글은 수정 경로가 없음');
await put('board/posts/ai-human1', { cat: 'notice', title: '사람', text: 't', name: '김테스트', uid: 'uidA', at: now });
log((await call('PUT', '/agent/posts/ai-human1', { key: 'write-key-1', body: { text: 'x' } })).st === 403, '이름이 ai- 로 시작해도 uid 가 AI 가 아니면 수정 거절');
log((await call('DELETE', '/agent/posts/ai-req-as-0001', { key: 'write-key-1' })).st !== 200 && (await get('board/posts/ai-req-as-0001')), '삭제 길 없음');
log((await get('board/posts/p1')).text.includes('문 손잡이') && (await get('board/posts/p3')).deleted, '기존 글 그대로');

// ---- 캘린더 일정 ----
log(j.events.length === 2 && j.events.some((e) => e.assignee === '영' && e.source === 'web') && j.events.some((e) => e.source === 'band'), '읽기에 캘린더 일정 2개 (사람 일정 + 밴드 일정), 담당자 포함');
// 사이트 할 일 복사본 읽기 (본인 브라우저가 올려 둔 todos/<uid>, 회원 이름으로 찾음)
await put('todos/uidB', { at: now, items: [{ t: '시험 할 일', d: day, x: false }, { t: '끝낸 일', d: day, x: true }] });
{
  const tr = await call('GET', '/agent/todos?name=' + encodeURIComponent('이시험'), { key: 'read-key-1' }); const tj = JSON.parse(tr.t);
  log(tr.st === 200 && tj.todos.length === 2 && tj.todos[0].title === '시험 할 일' && tj.todos.some((x) => x.done), '이름으로 그 회원의 할 일 복사본을 읽음');
  log(!/uid|uidB/.test(tr.t), '응답에 회원 식별 값(uid)은 안 나옴');
  log(JSON.parse((await call('GET', '/agent/todos?name=' + encodeURIComponent('박끔'), { key: 'read-key-1' })).t).todos.length === 0, '복사본이 없으면 빈 목록 + 안내');
  log((await call('GET', '/agent/todos?name=' + encodeURIComponent('없는사람'), { key: 'read-key-1' })).st === 404, '없는 이름은 404');
  log((await call('GET', '/agent/todos', { key: 'read-key-1' })).st === 400, '이름 없이 부르면 400');
  log((await call('GET', '/agent/todos?name=' + encodeURIComponent('이시험'))).st === 401, '열쇠 없으면 막힘');
  for (const n of ['이 시험', '이시험 팀장', '이시험님']) log((await call('GET', '/agent/todos?name=' + encodeURIComponent(n), { key: 'read-key-1' })).st === 200, `띄어쓰기·직함이 달라도 찾음: ${n}`);
  await put('ws/members/uidD', { name: '이시험', email: 'd' });
  log((await call('GET', '/agent/todos?name=' + encodeURIComponent('이시험'), { key: 'read-key-1' })).st === 409, '같은 이름 회원이 둘이면 구분 못 해 409');
  await put('ws/members/uidD', null);
}
const ics = await call('GET', '/agent/calendar.ics', { key: 'read-key-1' });
log(ics.st === 200 && ics.t.includes('BEGIN:VEVENT') && ics.t.includes('담당: 영'), 'iCal 로도 나옴 (담당자 포함)');
log((await call('GET', '/agent/calendar.ics')).st === 401, 'iCal 도 열쇠 없으면 막힘');
const cev = { title: 'AI 등록 일정', start: day + 'T10:00:00+09:00', end: day + 'T11:00:00+09:00', assignee: '윤', requestId: 'req-ev-0001' };
log((await call('POST', '/agent/events', { key: 'read-key-1', body: cev })).st === 401, '읽기 열쇠로는 일정 등록 불가');
const e1 = await call('POST', '/agent/events', { key: 'write-key-1', body: cev });
const es = await get(SP + '/calendar/items/ai-req-ev-0001');
log(e1.st === 201 && es && es.by === 'AI 비서' && es.assignee === '윤' && es.title === 'AI 등록 일정' && es.source === undefined, '일정 등록: AI 비서·담당자로 회사 캘린더에 저장');
log(JSON.parse((await call('POST', '/agent/events', { key: 'write-key-1', body: cev })).t).created === false && Object.keys(await get(SP + '/calendar/items')).length === 2, '같은 requestId 두 번 → 1개');
log((await call('POST', '/agent/events', { key: 'write-key-1', body: { ...cev, requestId: 'req-ev-0002', title: '' } })).st === 400, '일정 제목 없으면 거절');
log((await call('POST', '/agent/events', { key: 'write-key-1', body: { ...cev, requestId: 'req-ev-0003', start: 'abc' } })).st === 400, '일정 날짜 틀리면 거절');
log((await call('PUT', '/agent/events/ai-req-ev-0001', { key: 'write-key-1', body: { assignee: '영, 윤' } })).st === 200 && (await get(SP + '/calendar/items/ai-req-ev-0001')).title === 'AI 등록 일정', 'AI 일정 수정 (담당자만 바꿔도 나머지 유지)');
await put(SP + '/calendar/items/ai-human1', { title: '사람이 ai- 로 시작', start: day + 'T01:00:00.000Z', end: day + 'T02:00:00.000Z', by: '김테스트' });
log((await call('PUT', '/agent/events/ai-human1', { key: 'write-key-1', body: { title: 'x' } })).st === 403, '사람이 만든 일정은 수정 거절 (이름이 ai- 로 시작해도)');
log((await call('DELETE', '/agent/events/ai-req-ev-0001', { key: 'write-key-1' })).st !== 200 && (await get(SP + '/calendar/items/ai-req-ev-0001')), '일정 삭제 길 없음');
log((await get(SP + '/calendar/items/h1')).title === '사람 일정', '기존 일정 그대로');
env.AGENT_READ_KEY = ''; env.AGENT_WRITE_KEY = '';
log((await call('GET', '/agent/export.json', { key: '' })).st === 401, '열쇠 설정이 없으면 닫힘');
console.log(fails ? fails + '개 실패' : '모두 통과'); process.exit(fails ? 1 : 0);
