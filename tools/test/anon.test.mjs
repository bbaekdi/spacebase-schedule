// 익명게시판 삭제 중계(worker/anon.js) 시험: 연습용 Firebase. 실행: (에뮬레이터 켠 뒤) node tools/test/anon.test.mjs
// 확인: 삭제 열쇠가 맞을 때만 지워지고, 회원이 아니면 안 되고, 일반 글은 이 길로 못 지우고, 열쇠 암호(dh)로는 쓴 사람을 알 수 없음(글에 uid·이름이 없음).
import { webcrypto as C } from 'crypto';
import { anon } from '../../worker/anon.js';
const DB = 'http://127.0.0.1:9000', NS = '?ns=spacebase-schedule-default-rtdb';
const put = (p, v) => fetch(DB + '/' + p + '.json' + NS, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify(v) });
const get = async (p) => (await fetch(DB + '/' + p + '.json' + NS, { headers: { Authorization: 'Bearer owner' } })).json();
let fails = 0; const log = (ok, m) => { if (!ok) fails++; console.log((ok ? '✓ ' : '✗ ') + m); };
const sha = async (s) => Buffer.from(await C.subtle.digest('SHA-256', new TextEncoder().encode(s))).toString('hex');
const base = { TEST_DB: DB, FIREBASE_SERVICE_ACCOUNT: JSON.stringify({ private_key: 'test-only' }) };
const call = (uid, body, path = '/anon/delete', method = 'POST') => { const url = new URL('https://relay.test' + path); return anon(new Request(url, { method, body: method === 'POST' ? JSON.stringify(body) : undefined }), { ...base, TEST_UID: uid }, url, (b, st = 200) => new Response(b, { status: st })); };

const K1 = 'k1'.repeat(10), K2 = 'k2'.repeat(10), KC = 'kc'.repeat(10), now = Date.now();
await put('', null);
await put('ws/members', { uidA: { name: '김테스트' }, uidB: { name: '이시험' } });
await put('board/posts', {
  an1: { cat: 'anon', text: '익명 글 1', at: now, dh: await sha(K1), commentCount: 2 },
  an2: { cat: 'anon', text: '익명 글 2', at: now, dh: await sha(K2), commentCount: 0 },
  nm1: { cat: 'notice', text: '이름 있는 글', uid: 'uidA', name: '김테스트', at: now, dh: await sha(K1) },
});
await put('board/comments/an1', { c1: { text: '익명 댓글', at: now, dh: await sha(KC) }, c2: { text: '다른 댓글', at: now, dh: await sha('zz'.repeat(10)) } });
await put('board/reads/an1', { x: 1 });
const stored = JSON.stringify(await get('board/posts/an1')) + JSON.stringify(await get('board/comments/an1'));
log(!/uid|name/.test(stored) && /dh/.test(stored), '익명 글·댓글 데이터에는 uid·이름이 없고 열쇠 암호(dh)만 있음');

// ---- 고치기 (쓴 기기의 열쇠가 맞을 때만) ----
let r = await call('uidB', { post: 'an2', key: K1, text: '남이 바꿈' }, '/anon/edit');
log(r.status === 403 && (await get('board/posts/an2/text')) === '익명 글 2', '고치기: 열쇠가 다르면 못 고침');
r = await call('uidX', { post: 'an2', key: K2, text: '비회원' }, '/anon/edit');
log(r.status === 403 && (await get('board/posts/an2/text')) === '익명 글 2', '고치기: 회원이 아니면 못 고침');
r = await call('uidB', { post: 'nm1', key: K1, text: '일반 글' }, '/anon/edit');
log(r.status === 404 && (await get('board/posts/nm1/text')) === '이름 있는 글', '고치기: 이름 있는 일반 글은 이 길로 못 고침');
r = await call('uidB', { post: 'an2', key: K2, text: '   ' }, '/anon/edit'); log(r.status === 400, '고치기: 빈 내용은 거절');
r = await call('uidB', { post: 'an2', key: K2, text: 'x'.repeat(5001) }, '/anon/edit'); log(r.status === 400, '고치기: 5000자 넘으면 거절');
const before2 = await get('board/posts/an2');
r = await call('uidB', { post: 'an2', key: K2, text: '내용', title: '   ' }, '/anon/edit'); log(r.status === 400, '고치기: 빈 제목은 거절');
r = await call('uidB', { post: 'an2', key: K2, text: '내용', title: 'x'.repeat(51) }, '/anon/edit'); log(r.status === 400, '고치기: 제목 50자 넘으면 거절');
r = await call('uidB', { post: 'an2', key: K2, text: '  고친 익명 글  ', title: ' 새 제목 ' }, '/anon/edit');
const after2 = await get('board/posts/an2');
log(r.status === 200 && after2.text === '고친 익명 글' && after2.title === '새 제목' && after2.edited === true && after2.at === before2.at && after2.dh === before2.dh && !('editedAt' in after2) && !JSON.stringify(after2).includes('uid'), '고치기: 열쇠가 맞으면 내용만 바뀜 (고친 시각은 저장 안 함, 쓴 사람 정보도 안 생김)');

r = await call('uidB', { kind: 'post', post: 'an1', key: K2 });
log(r.status === 403 && (await get('board/posts/an1')) !== null, '열쇠가 다르면 못 지움 (다른 사람 글)');
r = await call('uidX', { kind: 'post', post: 'an1', key: K1 });
log(r.status === 403 && (await get('board/posts/an1')) !== null, '회원이 아니면 열쇠가 맞아도 못 지움');
r = await call('uidB', { kind: 'post', post: 'nm1', key: K1 });
log(r.status === 404 && (await get('board/posts/nm1')) !== null, '이름 있는 일반 글은 이 길로 못 지움');
r = await call('uidB', { kind: 'comment', post: 'an1', cid: 'c1', key: K1 });
log(r.status === 403 && (await get('board/comments/an1/c1')) !== null, '댓글도 열쇠가 다르면 못 지움');
r = await call('uidB', { kind: 'comment', post: 'an1', cid: 'c1', key: KC });
log(r.status === 200 && (await get('board/comments/an1/c1')) === null && (await get('board/comments/an1/c2')) !== null, '댓글: 열쇠가 맞으면 그 댓글만 지움');
r = await call('uidA', { kind: 'comment', post: 'an1', cid: 'nope', key: KC });
log(r.status === 404, '없는 댓글은 404');
r = await call('uidA', { kind: 'post', post: 'an1', key: K1 });
log(r.status === 200 && (await get('board/posts/an1')) === null && (await get('board/comments/an1')) === null && (await get('board/reads/an1')) === null, '글: 열쇠가 맞으면 글·댓글·읽음 기록까지 모두 지움');
log((await get('board/posts/an2')) !== null, '다른 익명 글은 그대로');
r = await call('uidA', { kind: 'post', post: '../x', key: K1 }); log(r.status === 400, '이상한 글 번호는 막음');
r = await call('uidA', { kind: 'post', post: 'an2', key: 'short' }); log(r.status === 400, '열쇠 모양이 이상하면 막음');
r = await call('uidA', {}, '/anon/delete', 'GET'); log(r.status === 405, 'POST 만 받음');
const env2 = { ...base, TEST_DB: 'https://evil.example' }; const u2 = new URL('https://relay.test/anon/delete');
r = await anon(new Request(u2, { method: 'POST', body: '{}' }), env2, u2, (b, st = 200) => new Response(b, { status: st }));
log(r.status === 401, '실제 중계에서는 로그인 토큰이 없으면 막음');
console.log(fails ? `\n실패 ${fails}개` : '\n모두 통과');
process.exit(fails ? 1 : 0);
