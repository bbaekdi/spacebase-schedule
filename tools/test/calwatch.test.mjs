// 사이트 밖에서 등록한 일정 알림(worker/calwatch.js) 시험: 연습용 Firebase + 가짜 휴대폰 알림 서버.
// 실행: (에뮬레이터 켠 뒤, 저장소 맨 위에서) node tools/test/calwatch.test.mjs
import { webcrypto as C, createHash } from 'crypto';
import { execFileSync } from 'child_process';
import { watchCalendar } from '../../worker/calwatch.js';
const DB = 'http://127.0.0.1:9000', NS = '?ns=spacebase-schedule-default-rtdb';
const put = (p, v) => fetch(DB + '/' + p + '.json' + NS, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify(v) });
const get = async (p) => (await fetch(DB + '/' + p + '.json' + NS, { headers: { Authorization: 'Bearer owner' } })).json();
let fails = 0; const log = (ok, m) => { if (!ok) fails++; console.log((ok ? '✓ ' : '✗ ') + m); };
const fakeSA = JSON.stringify({ private_key: 'test-only-not-real' });
const vEnv = { ...process.env, FIREBASE_SERVICE_ACCOUNT: fakeSA };
const env = { TEST_DB: DB, SB_CODE: 'test-code', FIREBASE_SERVICE_ACCOUNT: fakeSA, VAPID_PUBLIC: execFileSync('node', ['tools/vapid.mjs', 'public'], { env: vEnv }).toString(), VAPID_PRIVATE: execFileSync('node', ['tools/vapid.mjs', 'private'], { env: vEnv }).toString() };
const got = []; const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opt) => { const s = String(url); if (s.startsWith('https://push.test/')) { got.push(s); return new Response('', { status: 201 }); } return realFetch(url, opt); };
const ua = await C.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
const p256dh = Buffer.from(await C.subtle.exportKey('raw', ua.publicKey)).toString('base64url');
const auth = Buffer.from(C.getRandomValues(new Uint8Array(16))).toString('base64url');
const sub = (ep) => ({ endpoint: ep, p256dh, auth, at: 1 });
const SP = 'spaces/' + createHash('sha256').update('spacebase:test-code').digest('hex');
const now = Date.now(), ago = (s) => new Date(now - s * 1000).toISOString();
const ev = (title, updated, extra = {}) => ({ title, start: '2026-12-20T01:00:00.000Z', end: '2026-12-20T02:00:00.000Z', allDay: false, by: '백승민', updatedAt: updated, ...extra });

await put('', null);
await put('ws/members', { uidA: { name: '백승민', email: 'a' }, uidB: { name: '이시험', email: 'b' } });
await put('push/subs', { uidA: { d1: sub('https://push.test/a') }, uidB: { d2: sub('https://push.test/b') } });
await put(SP + '/calendar/items', {
  desk1: ev('데스크톱에서 등록', ago(300)),
  web1: ev('사이트에서 등록(이미 알림 감)', ago(300)),
  fresh1: ev('방금 등록', ago(10)),
  old1: ev('옛날 일정', ago(3 * 3600)),
  'site-s1-20261220': ev('공정표 일정', ago(300)),
  'ai-req-000001': ev('AI 일정', ago(300)),
  bad1: { title: '날짜 없음', updatedAt: ago(300) },
});
await put('push/sent/cal-web1', now - 200000);

const n1 = await watchCalendar(env, now);
log(n1 === 2 && got.length === 2, '데스크톱에서 등록한 일정 1개 → 알림 켠 회원 2명에게 (보낸 사람 본인 포함)');
log(!!(await get('push/sent/cal-desk1')) && !!(await get('push/calseen/desk1')), '알림을 보냈다는 표시와 "처음 봤다"는 표시가 남음');
log(!!(await get('push/calseen/old1')) && !(await get('push/sent/cal-old1')), '처음 도는 때 20분 넘은 옛 일정은 예전 일정으로 표시만 하고 알림은 안 보냄');
log(!(await get('push/calseen/fresh1')) && !(await get('push/sent/cal-fresh1')), '방금(20초 안) 등록한 일정은 다음 차례로 미룸');
log(!(await get('push/sent/cal-site-s1-20261220')) && !(await get('push/sent/cal-ai-req-000001')) && !(await get('push/sent/cal-bad1')), '공정표(site-)·AI 비서(ai-)·날짜 없는 일정은 알림 안 보냄');
log((await get('push/sent/cal-web1')) === now - 200000, '이미 알림이 간 일정은 건드리지 않음');
const st = await get('push/calwatch');
log(st.scanned === 7 && st.fresh >= 1 && st.sent === 2 && st.err === '' && st.at === now, '마지막 실행 상태(건수)가 남음');
const n2 = await watchCalendar(env, now + 5000);
log(n2 === 0 && got.length === 2, '1분 뒤 다시 돌아도 같은 일정은 두 번 안 보냄');
const n3 = await watchCalendar(env, now + 60000);
log(n3 === 2 && !!(await get('push/sent/cal-fresh1')), '20초 지난 "방금 등록" 일정은 다음 차례에 알림이 감');
// PC 시계가 틀려도 (일정에 적힌 시각이 한 시간 전/한 시간 뒤) 서버가 처음 봤을 때 알림이 감
await put(SP + '/calendar/items/skewA', ev('시계 느림', ago(3600)));
await put(SP + '/calendar/items/skewB', ev('시계 빠름', new Date(now + 3600e3).toISOString()));
const g0 = got.length; await watchCalendar(env, now + 120000);
log(got.length === g0 + 4 && !!(await get('push/sent/cal-skewA')) && !!(await get('push/sent/cal-skewB')), 'PC 시계가 틀려도 처음 본 일정이면 알림이 감');
await put('push/prefs/uidB', { kinds: { cal: false } });
await put(SP + '/calendar/items/desk2', ev('세 번째', ago(300)));
const g = got.length; await watchCalendar(env, now + 240000);
log(got.length === g + 1, '새 일정 알림을 끈 회원에게는 안 감');
console.log(fails ? fails + '개 실패' : '모두 통과'); process.exit(fails ? 1 : 0);
