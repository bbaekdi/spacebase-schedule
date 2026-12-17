// 알림 보내기(worker/push.js) 시험: 연습용 Firebase + 가짜 휴대폰 알림 서버.
// 실행: (에뮬레이터 켠 뒤) node tools/test/push.test.mjs
// 확인: 암호화한 알림을 "휴대폰 열쇠"로 풀 수 있는지, 서명이 맞는지, 글쓴이·남의 글·오래된 글·두 번 보내기를 막는지.
import { webcrypto as C, createHmac, createDecipheriv } from 'crypto';
import { execFileSync } from 'child_process';
import { push, wants, withSound } from '../../worker/push.js';
const DB = 'http://127.0.0.1:9000', NS = '?ns=spacebase-schedule-default-rtdb';
const put = (p, v) => fetch(DB + '/' + p + '.json' + NS, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify(v) });
const get = async (p) => (await fetch(DB + '/' + p + '.json' + NS, { headers: { Authorization: 'Bearer owner' } })).json();
const u = (b) => Buffer.from(b).toString('base64url');
let fails = 0; const log = (ok, m) => { if (!ok) fails++; console.log((ok ? '✓ ' : '✗ ') + m); };

// 가짜 휴대폰 (알림 받는 쪽 열쇠)
const ua = await C.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
const uaPub = new Uint8Array(await C.subtle.exportKey('raw', ua.publicKey));
const authSecret = C.getRandomValues(new Uint8Array(16));
// 알림 열쇠 (시험용 가짜 Firebase 열쇠에서)
const fakeSA = JSON.stringify({ private_key: 'test-only-not-real' });
const vEnv = { ...process.env, FIREBASE_SERVICE_ACCOUNT: fakeSA };
const VAPID_PUBLIC = execFileSync('node', ['tools/vapid.mjs', 'public'], { env: vEnv }).toString();
const VAPID_PRIVATE = execFileSync('node', ['tools/vapid.mjs', 'private'], { env: vEnv }).toString();
const env = { TEST_DB: DB, TEST_UID: 'uidA', FIREBASE_SERVICE_ACCOUNT: fakeSA, VAPID_PUBLIC, VAPID_PRIVATE };

// 가짜 휴대폰 알림 서버
const got = []; const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opt) => {
  const s = String(url);
  if (s.startsWith('https://push.test/ok')) { got.push({ url: s, opt }); return new Response('', { status: 201 }); }
  if (s.startsWith('https://push.test/gone')) return new Response('', { status: 410 });
  return realFetch(url, opt);
};
const call = (post) => push(new Request('https://x/push/notify', { method: 'POST', body: JSON.stringify({ post }) }), env, new URL('https://x/push/notify'), (b, st = 200) => new Response(b, { status: st }));

await put('', null);
await put('ws/members', { uidA: { name: '김테스트', email: 'a' }, uidB: { name: '이시험', email: 'b' } });
const now = Date.now();
await put('board/posts', {
  p1: { cat: 'as', siteName: '테스트현장', text: '1.발주처명 : 테스트현장\n요청내용 :\n문 손잡이', uid: 'uidA', name: '김테스트', at: now },
  p2: { cat: 'notice', text: '남의 글', uid: 'uidB', name: '이시험', at: now },
  p3: { cat: 'notice', text: '오래된 글', uid: 'uidA', name: '김테스트', at: now - 3600e3 },
});
const sub = (ep) => ({ endpoint: ep, p256dh: u(uaPub), auth: u(authSecret), at: 1 });
await put('push/subs', { uidB: { d1: sub('https://push.test/ok/1'), d2: sub('https://push.test/gone/2') }, uidA: { me: sub('https://push.test/ok/self') }, uidX: { left: sub('https://push.test/ok/left') } });

let r = await call('p1'); let j = await r.json();
log(r.status === 200 && j.sent === 1 && j.removed === 1, `새 글 알림: 1대 보냄, 없어진 기기 1대 정리 (${JSON.stringify(j)})`);
log(got.length === 1 && got[0].url === 'https://push.test/ok/1', '글쓴이 본인·내보낸 사람에게는 안 보냄');
log((await get('push/subs/uidB/d2')) === null, '없어진 기기(410)는 구독 목록에서 지움');
// 받은 알림 풀어 보기 (RFC 8291)
const body = new Uint8Array(await new Response(got[0].opt.body).arrayBuffer());
const salt = body.slice(0, 16), idlen = body[20], asPub = body.slice(21, 21 + idlen), ct = body.slice(21 + idlen);
const asKey = await C.subtle.importKey('raw', asPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
const ecdh = Buffer.from(await C.subtle.deriveBits({ name: 'ECDH', public: asKey }, ua.privateKey, 256));
const H = (k, d) => createHmac('sha256', k).update(d).digest();
const ikm = H(H(authSecret, ecdh), Buffer.concat([Buffer.from('WebPush: info\0'), uaPub, asPub, Buffer.from([1])])).subarray(0, 32);
const prk = H(salt, ikm);
const cek = H(prk, Buffer.concat([Buffer.from('Content-Encoding: aes128gcm\0'), Buffer.from([1])])).subarray(0, 16);
const nonce = H(prk, Buffer.concat([Buffer.from('Content-Encoding: nonce\0'), Buffer.from([1])])).subarray(0, 12);
const dc = createDecipheriv('aes-128-gcm', cek, nonce); dc.setAuthTag(Buffer.from(ct.slice(-16)));
const plain = Buffer.concat([dc.update(Buffer.from(ct.slice(0, -16))), dc.final()]);
const msg = JSON.parse(plain.subarray(0, plain.length - 1).toString());
log(plain[plain.length - 1] === 2 && msg.title === '김테스트 · A/S' && msg.body === '[테스트현장] 1.발주처명 : 테스트현장' && msg.url === 'band.html#post=p1', '휴대폰에서 알림 내용을 풀 수 있음 (제목·내용·누르면 열 글)');
log(got[0].opt.headers['Content-Encoding'] === 'aes128gcm' && got[0].opt.headers.TTL === '86400', '알림 형식 머리말');
// VAPID 서명 확인
const m = got[0].opt.headers.Authorization.match(/^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/);
const pub = await C.subtle.importKey('raw', Buffer.from(m[4], 'base64url'), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
const okSig = await C.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, Buffer.from(m[3], 'base64url'), Buffer.from(m[1] + '.' + m[2]));
log(okSig && JSON.parse(Buffer.from(m[2], 'base64url')).aud === 'https://push.test', '알림 서버용 서명(VAPID)이 맞음');
r = await call('p1'); j = await r.json();
log(j.already === true && got.length === 1, '같은 글은 두 번 안 보냄');
r = await call('p2'); log(r.status === 403, '남의 글로는 못 보냄');
r = await call('p3'); log(r.status === 409, '오래된 글(10분 지난 글)은 안 보냄');
r = await call('../x'); log(r.status === 400, '이상한 글 번호는 막음');
env.TEST_UID = 'uidZ'; r = await call('p1'); log(r.status === 403, '회원 아니면 못 보냄');
// 익명게시판 글: 쓴 사람 정보가 없으므로 회원이면 누구나 한 번 알림을 보낼 수 있고, 제목은 "익명", 보낸 사람 본인 기기는 뺀다
await put('board/posts/an1', { cat: 'anon', title: '익명 제목', text: '익명으로 쓴 글\n둘째 줄', at: now - 8 * 60e3, dh: 'ab'.repeat(32) });
await put('board/posts/an2', { cat: 'anon', text: '오래된 익명 글', at: now - 40 * 60e3, dh: 'ab'.repeat(32) });
got.length = 0; env.TEST_UID = 'uidA';
r = await call('an1'); j = await r.json();
log(r.status === 200 && got.length === 1 && got[0].url === 'https://push.test/ok/1', '익명 글 알림: 보낸 사람(본인)은 빼고 다른 회원에게 보냄');
{
  const b2 = new Uint8Array(await new Response(got[0].opt.body).arrayBuffer()), salt2 = b2.slice(0, 16), il = b2[20], ap = b2.slice(21, 21 + il), ct2 = b2.slice(21 + il);
  const k2 = await C.subtle.importKey('raw', ap, { name: 'ECDH', namedCurve: 'P-256' }, false, []), e2 = Buffer.from(await C.subtle.deriveBits({ name: 'ECDH', public: k2 }, ua.privateKey, 256));
  const HH = (k, d) => createHmac('sha256', k).update(d).digest(), ik = HH(HH(authSecret, e2), Buffer.concat([Buffer.from('WebPush: info\0'), uaPub, ap, Buffer.from([1])])).subarray(0, 32), pr = HH(salt2, ik);
  const dc2 = createDecipheriv('aes-128-gcm', HH(pr, Buffer.concat([Buffer.from('Content-Encoding: aes128gcm\0'), Buffer.from([1])])).subarray(0, 16), HH(pr, Buffer.concat([Buffer.from('Content-Encoding: nonce\0'), Buffer.from([1])])).subarray(0, 12));
  dc2.setAuthTag(Buffer.from(ct2.slice(-16)));
  const pl = Buffer.concat([dc2.update(Buffer.from(ct2.slice(0, -16))), dc2.final()]), mm = JSON.parse(pl.subarray(0, pl.length - 1).toString());
  log(mm.title === '익명 · 익명게시판' && mm.body === '익명 제목' && !JSON.stringify(mm).includes('김테스트'), '알림 제목은 "익명 · 익명게시판" (이름 없음)');
}
r = await call('an1'); j = await r.json(); log(j.already === true, '익명 글도 두 번은 안 보냄');
r = await call('an2'); log(r.status === 409, '오래된 익명 글(25분 넘음)은 안 보냄');
env.TEST_UID = 'uidZ'; r = await call('an1'); log(r.status === 403, '익명 글도 회원이 아니면 못 보냄');
// 새 일정 알림: 알림을 켜 둔 사람에게만, 같은 일정은 한 번만, 회원만
const callCal = (cal) => push(new Request('https://x/push/notify', { method: 'POST', body: JSON.stringify({ cal }) }), env, new URL('https://x/push/notify'), (b, st = 200) => new Response(b, { status: st }));
env.TEST_UID = 'uidA'; const gotBefore = got.length;
r = await callCal({ id: 'ev1', title: '  월간 회의  ', when: '12/5(금) 14:00' }); j = await r.json();
log(r.status === 200 && j.sent === 1 && got.length === gotBefore + 1, '새 일정 알림: 알림을 켜 둔 사람(uidB)에게만 보냄, 보낸 사람 본인은 뺌');
r = await callCal({ id: 'ev1', title: '월간 회의' }); j = await r.json(); log(j.already === true && got.length === gotBefore + 1, '같은 일정은 두 번 안 보냄');
r = await callCal({ id: 'ev2', title: '   ' }); log(r.status === 400, '제목이 비면 거절');
r = await callCal({ id: '../x', title: '가' }); log(r.status === 400, '이상한 일정 번호는 막음');
env.TEST_UID = 'uidZ'; r = await callCal({ id: 'ev3', title: '가' }); log(r.status === 403, '회원 아니면 새 일정 알림도 못 보냄'); env.TEST_UID = 'uidA';
// 업데이트 요청 글: 알림을 켜 둔 관리자에게만
await put('ws/members/uidC', { name: '관리자', email: 'c' }); await put('ws/admins/uidC', true);
await put('push/subs/uidC', { c1: sub('https://push.test/ok/admin') });
await put('board/posts/rq1', { cat: 'request', title: '인쇄가 잘려요', text: '내용', uid: 'uidA', name: '김테스트', at: Date.now() - 60e3 });
env.TEST_UID = 'uidA'; const g0 = got.length; r = await call('rq1'); j = await r.json();
log(r.status === 200 && j.sent === 1 && got.length === g0 + 1 && got[got.length - 1].url === 'https://push.test/ok/admin', '업데이트 요청 알림: 알림을 켜 둔 관리자(uidC)에게만 감, 일반 회원(uidB)에게는 안 감');
// 개인 알림 설정: 끈 종류·전체 끔·일시 정지·차단 시간(한국 시간)에는 안 보냄
{
  const T = (h, mi) => Date.UTC(2026, 11, 10, h - 9, mi); // 한국 시간 h시 mi분
  log(wants(undefined, 'notice') && wants({}, 'as'), '설정이 없으면 전부 받음');
  log(!wants({ all: false }, 'notice') && !wants({ kinds: { as: false } }, 'as') && wants({ kinds: { as: false } }, 'notice'), '전체 끔·종류별 끔');
  log(!wants({ until: T(12, 0) }, 'as', T(11, 0)) && wants({ until: T(12, 0) }, 'as', T(12, 1)), '일시 정지는 끝나는 시각까지만');
  const q = { quiet: { on: true, from: '22:00', to: '07:00' } };
  log(!wants(q, 'as', T(23, 0)) && !wants(q, 'as', T(6, 59)) && wants(q, 'as', T(7, 0)) && wants(q, 'as', T(13, 0)), '자정을 넘는 차단 시간 (22:00~07:00)');
  log(wants({ quiet: { on: false, from: '22:00', to: '07:00' } }, 'as', T(23, 0)), '차단 시간을 꺼 두면 받음');
  await put('push/subs/uidC', null); await put('ws/admins', null);
  await put('push/prefs', { uidB: { kinds: { notice: false } } });
  await put('board/posts/n1', { cat: 'notice', text: '공지', uid: 'uidA', name: '김테스트', at: Date.now() - 60e3 });
  await put('board/posts/n2', { cat: 'as', text: 'AS', uid: 'uidA', name: '김테스트', at: Date.now() - 60e3 });
  env.TEST_UID = 'uidA'; const g1 = got.length;
  r = await call('n1'); j = await r.json(); log(j.sent === 0 && got.length === g1, '공지 알림을 끈 사람(uidB)에게는 안 보냄');
  r = await call('n2'); j = await r.json(); log(j.sent === 1 && got.length === g1 + 1, '다른 종류(A/S)는 그대로 보냄');
  await put('push/prefs', { uidB: { all: false } });
  await put('board/posts/n3', { cat: 'as', text: 'AS2', uid: 'uidA', name: '김테스트', at: Date.now() - 60e3 });
  r = await call('n3'); j = await r.json(); log(j.sent === 0, '전체 알림을 끈 사람에게는 아무것도 안 보냄');
  await put('push/prefs', { uidB: { kinds: { cal: false } } });
  r = await callCal({ id: 'ev9', title: '꺼짐 시험' }); j = await r.json(); log(j.sent === 0, '새 일정 알림을 끈 사람에게는 안 보냄');
}
// 소리 설정: 조용히 받기(silent) / 진동 끄기(vibrate:false)
{
  const base = JSON.stringify({ title: 't', body: 'b' });
  log(withSound(base, undefined) === base && withSound(base, { vib: true }) === base, '소리 설정이 없으면 알림 그대로');
  log(JSON.parse(withSound(base, { mute: true })).silent === true, '조용히 받기 → silent');
  const v = JSON.parse(withSound(base, { vib: false })); log(v.vibrate === false && !v.silent && v.title === 't', '진동 끄기 → vibrate:false');
}
// 지우기 신호: 같은 계정의 다른 기기에만, 알림 이름(tag)만 담아 보냄
{
  await put('push/subs', { uidA: { phone: sub('https://push.test/ok/phone'), pc: sub('https://push.test/ok/pc') }, uidB: { b1: sub('https://push.test/ok/other') } });
  got.length = 0;
  const cr = (b) => push(new Request('https://x/push/clear', { method: 'POST', body: JSON.stringify(b) }), env, new URL('https://x/push/clear'), (x, st = 200) => new Response(x, { status: st }));
  const rr = await cr({ tags: ['p1', 'cal-x', '../bad'], from: 'https://push.test/ok/phone' });
  log(rr.status === 200 && got.length === 1 && got[0].url === 'https://push.test/ok/pc', '지우기 신호는 같은 계정의 다른 기기(컴퓨터)에만 감 (읽은 폰·남의 계정 제외)');
  log((await cr({ tags: ['../bad'] }).then((x) => x.json())).sent === 0, '이상한 알림 이름은 걸러냄');
}
const env2 = { ...env, TEST_DB: 'https://evil.example' }; delete env2.TEST_UID;
r = await push(new Request('https://x/push/notify', { method: 'POST', body: '{"post":"p1"}' }), env2, new URL('https://x/push/notify'), (b, st = 200) => new Response(b, { status: st }));
log(r.status === 401, '실제 중계에서는 로그인 토큰 없으면 막음 (시험용 설정이 있어도)');
console.log(fails ? `실패 ${fails}개` : '모두 통과');
process.exit(fails ? 1 : 0);
