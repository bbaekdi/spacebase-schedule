// 외부 AI 비서 길(worker/agent.js) 시험: 연습용 Firebase 에서. 실행: (에뮬레이터 켠 뒤, 저장소 맨 위에서) node tools/test/agent.test.mjs
import { createHash } from 'crypto';
import { agent } from '../../worker/agent.js';
const DB = 'http://127.0.0.1:9000', NS = '?ns=spacebase-schedule-default-rtdb';
const put = (p, v) => fetch(DB + '/' + p + '.json' + NS, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify(v) });
const get = async (p) => (await fetch(DB + '/' + p + '.json' + NS, { headers: { Authorization: 'Bearer owner' } })).json();
let fails = 0; const log = (ok, m) => { if (!ok) fails++; console.log((ok ? '✓ ' : '✗ ') + m); };
const env = { TEST_DB: DB, SB_CODE: 'test-code', AGENT_READ_KEY: 'read-key-1', AGENT_WRITE_KEY: 'write-key-1', FIREBASE_SERVICE_ACCOUNT: '{}' };
const sp = 'spaces/' + createHash('sha256').update('spacebase:test-code').digest('hex');
const reply = (b, st = 200) => new Response(b, { status: st });
const call = async (method, path, { key, body, q = '' } = {}) => {
  const r = await agent(new Request('https://x' + path + q, { method, headers: key ? { Authorization: 'Bearer ' + key } : {}, body: body ? JSON.stringify(body) : undefined }), env, new URL('https://x' + path + q), reply);
  return { st: r.status, t: await r.text() };
};
const day = new Date().toISOString().slice(0, 10);
await put('', null);
await put(sp + '/calendar/items', { h1: { title: '사람 일정', start: day + 'T01:00:00.000Z', end: day + 'T02:00:00.000Z', by: '김테스트', assignee: '영' } });
await put(sp + '/band/events', [{ title: '밴드 일정', start: day + 'T03:00:00.000Z', end: day + 'T04:00:00.000Z' }]);
await put('board/posts', {
  p1: { cat: 'as', siteName: '테스트현장', text: '연락처 010-1234-5678 문 손잡이', name: '김테스트', uid: 'a', at: Date.now() },
  p2: { cat: 'anon', text: '익명글', dh: 'x', at: Date.now() },
  p3: { cat: 'notice', title: '지운 글', text: 'x', name: 'a', uid: 'a', at: Date.now(), deleted: { at: 1 } },
});
await put('site/s1/tasks', { t1: { start: '2000-01-01', end: '2000-01-02', name: 'a' }, t2: { start: '2999-01-01', end: '2999-01-02', name: 'b' } });
await put(sp + '/data/projects', [{ id: 's1', name: '테스트현장', period: '1.1-2.2', build: '영' }]);

log((await call('GET', '/agent/export.json')).st === 401, '열쇠 없으면 읽기 막힘');
log((await call('GET', '/agent/export.json', { key: 'bad' })).st === 401, '틀린 열쇠 막힘');
const rd = await call('GET', '/agent/export.json', { key: 'read-key-1' }); const j = JSON.parse(rd.t);
log(rd.st === 200 && j.events.length === 2, '읽기 열쇠로 읽기: 일정 2개 (사람 + 밴드)');
log(j.events.some((e) => e.assignee === '영'), '담당자가 같이 나옴');
log(j.bandPosts.length === 1 && !rd.t.includes('익명글') && !rd.t.includes('지운 글'), '익명·지운 글 제외');
log(!rd.t.includes('010-1234-5678') && rd.t.includes('[전화번호]'), '전화번호 가림');
log(j.sites.length === 1 && j.sites[0].progress === 50 && j.sites[0].name === '테스트현장', '공정률 50% + 현장 이름');
log((await call('GET', '/agent/export.json', { q: '?key=read-key-1' })).st === 200, '읽기는 주소 열쇠도 됨');
const ics = await call('GET', '/agent/calendar.ics', { key: 'read-key-1' });
log(ics.st === 200 && ics.t.includes('BEGIN:VEVENT') && ics.t.includes('담당: 영'), 'iCal 나옴');
const ev = { title: 'AI 등록 일정', start: day + 'T10:00:00+09:00', end: day + 'T11:00:00+09:00', assignee: '윤', requestId: 'req-000001' };
log((await call('POST', '/agent/events', { key: 'read-key-1', body: ev })).st === 401, '읽기 열쇠로는 등록 불가');
log((await call('POST', '/agent/events', { q: '?key=write-key-1', body: ev })).st === 401, '쓰기는 주소 열쇠 불가(헤더만)');
const c1 = await call('POST', '/agent/events', { key: 'write-key-1', body: ev });
log(c1.st === 201 && JSON.parse(c1.t).id === 'ai-req-000001', '쓰기 열쇠로 등록');
const saved = await get(sp + '/calendar/items/ai-req-000001');
log(saved && saved.by === 'AI 비서' && saved.assignee === '윤' && saved.title === 'AI 등록 일정', 'DB 에 AI 비서·담당자로 저장');
const c2 = await call('POST', '/agent/events', { key: 'write-key-1', body: ev });
log(JSON.parse(c2.t).created === false && Object.keys(await get(sp + '/calendar/items')).length === 2, '같은 requestId 두 번 → 1개');
log((await call('POST', '/agent/events', { key: 'write-key-1', body: { ...ev, requestId: 'req-000002', title: '' } })).st === 400, '제목 없으면 거절');
log((await call('POST', '/agent/events', { key: 'write-key-1', body: { ...ev, requestId: 'req-000003', start: 'abc' } })).st === 400, '잘못된 날짜 거절');
log((await call('PUT', '/agent/events/ai-req-000001', { key: 'write-key-1', body: { assignee: '영' } })).st === 200 && (await get(sp + '/calendar/items/ai-req-000001')).assignee === '영', 'AI 일정 수정(담당자만 바꿔도 나머지 유지)');
log((await call('PUT', '/agent/events/h1', { key: 'write-key-1', body: { title: 'x' } })).st === 404, '사람 일정은 수정 경로가 없음');
await put(sp + '/calendar/items/ai-human1', { title: '사람이 ai- 로 시작', start: day + 'T01:00:00.000Z', end: day + 'T02:00:00.000Z', by: '김테스트' });
log((await call('PUT', '/agent/events/ai-human1', { key: 'write-key-1', body: { title: 'x' } })).st === 403, 'by 가 AI 비서가 아니면 수정 거절');
log((await call('DELETE', '/agent/events/ai-req-000001', { key: 'write-key-1' })).st !== 200, '삭제 길 없음');
log((await get(sp + '/calendar/items/h1')).title === '사람 일정', '기존 일정 그대로');
env.AGENT_READ_KEY = ''; env.AGENT_WRITE_KEY = '';
log((await call('GET', '/agent/export.json', { key: '' })).st === 401, '열쇠 설정이 없으면 닫힘');
console.log(fails ? fails + '개 실패' : '모두 통과'); process.exit(fails ? 1 : 0);
