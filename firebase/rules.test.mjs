// 규칙 시험 (연습용 Firebase 에뮬레이터): bash tools/test-rules.sh
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { readFileSync } from 'fs';
import { createHash } from 'crypto';
const h = (s) => createHash('sha256').update(s).digest('hex');
const env = await initializeTestEnvironment({ projectId: 'demo-sb', database: { rules: readFileSync(process.argv[2], 'utf8'), host: '127.0.0.1', port: 9000 } });
const SPACE = h('spacebase:testcode'), AK = h('spacebase-admin:admin-password-123');
await env.withSecurityRulesDisabled(async (c) => {
  await c.database().ref().set({ ws: { config: { space: SPACE }, adminKeys: { [AK]: true } }, spaces: { [SPACE]: { data: { title: 'T' } } } });
});
const db = (uid, email) => (uid ? env.authenticatedContext(uid, { email }) : env.unauthenticatedContext()).database();
let n = 0, bad = 0;
const ok = async (name, p) => { n++; try { await assertSucceeds(p); } catch (e) { bad++; console.log('✗ 돼야 하는데 막힘:', name, e.message); } };
const no = async (name, p) => { n++; try { await assertFails(p); } catch (e) { bad++; console.log('✗ 막혀야 하는데 됨:', name); } };
const A = db('a', 'a@x.com'), B = db('b', 'b@x.com'), C = db('c', 'c@x.com'), X = db('x', 'x@x.com'), anon = db(null);

await no('비회원 config 읽기', X.ref('ws/config').once('value'));
await no('로그인 안 함 config 읽기', anon.ref('ws/config').once('value'));
await no('adminKeys 읽기', X.ref('ws/adminKeys').once('value'));
await no('틀린 관리자 비번으로 관리자 되기', A.ref('ws').update({ 'adminTry/a': h('spacebase-admin:wrong'), 'admins/a': true, 'members/a': { name: '관리', email: 'a@x.com' } }));
await no('비번 없이 회원 되기', X.ref('ws/members/x').set({ name: '아무개', email: 'x@x.com' }));
await ok('맞는 관리자 비번으로 관리자+회원 되기', A.ref('ws').update({ 'adminTry/a': AK, 'admins/a': true, 'members/a': { name: '관리', email: 'a@x.com' }, 'pending/a': null }));
await ok('회원 config 읽기', A.ref('ws/config/space').once('value'));
await ok('회원 명단 읽기', A.ref('ws/members').once('value'));
// 가입 신청
await ok('비회원 가입 신청', B.ref('ws/pending/b').set({ email: 'b@x.com', gname: 'B', at: 1 }));
await no('남의 가입 신청 쓰기', B.ref('ws/pending/c').set({ email: 'c@x.com' }));
await no('비회원 신청 목록 읽기', B.ref('ws/pending').once('value'));
await ok('관리자 신청 목록 읽기', A.ref('ws/pending').once('value'));
await no('비회원 스스로 회원 되기', B.ref('ws/members/b').set({ name: 'B', email: 'b@x.com' }));
await ok('관리자 승인', A.ref('ws').update({ 'members/b': { name: '비', email: 'b@x.com' }, 'pending/b': null }));
await ok('승인 후 config 읽기', B.ref('ws/config/space').once('value'));
await no('일반 회원이 이름 바꾸기', B.ref('ws/members/b/name').set('바뀜'));
await no('일반 회원이 남 내보내기', B.ref('ws/members/a').remove());
await no('일반 회원이 관리자 되기(비번 없이)', B.ref('ws/admins/b').set(true));
await no('일반 회원이 초대 만들기', B.ref('ws/invites/aaaaaaaaaaaaaaaaaaaaaaaa').set({ name: 'z', expires: Date.now() + 1e6 }));
await no('일반 회원이 초대 목록 보기', B.ref('ws/invites').once('value'));
await ok('기존 회원이 관리자 비번으로 관리자 되기', B.ref('ws').update({ 'adminTry/b': AK, 'admins/b': true }));
await ok('관리자가 관리자 해제', A.ref('ws/admins/b').remove());
// 초대 링크
const code = 'Abcdefghijklmnopqrstuvwx';
await ok('관리자 초대 만들기', A.ref('ws/invites/' + code).set({ name: '씨', expires: Date.now() + 7 * 864e5, by: '관리' }));
await no('초대 이름과 다른 이름으로 가입', C.ref('ws').update({ ['members/c']: { name: '가짜', email: 'c@x.com', invite: code }, [`invites/${code}/usedBy`]: 'c' }));
await no('usedBy 없이 가입', C.ref('ws/members/c').set({ name: '씨', email: 'c@x.com', invite: code }));
await ok('초대 링크로 가입', C.ref('ws').update({ ['members/c']: { name: '씨', email: 'c@x.com', invite: code }, [`invites/${code}/usedBy`]: 'c', 'pending/c': null }));
await no('같은 초대 링크 다시 쓰기', X.ref('ws').update({ ['members/x']: { name: '씨', email: 'x@x.com', invite: code }, [`invites/${code}/usedBy`]: 'x' }));
const old = 'Zbcdefghijklmnopqrstuvwx';
await ok('관리자 만료된 초대 만들기(시험용)', A.ref('ws/invites/' + old).set({ name: '엑스', expires: Date.now() - 1000 }));
await no('만료된 초대로 가입', X.ref('ws').update({ ['members/x']: { name: '엑스', email: 'x@x.com', invite: old }, [`invites/${old}/usedBy`]: 'x' }));
await no('초대 코드 짧으면 안 됨', A.ref('ws/invites/short').set({ name: 'z', expires: 1 }));

// ---------- Band 게시판 ----------
await ok('관리자가 B 다시 승인(게시판 시험용)', A.ref('ws/members/b').once('value'));
const P = 'post1';
await no('비회원 게시판 읽기', X.ref('board').once('value'));
await no('로그인 안 함 게시판 읽기', anon.ref('board').once('value'));
await ok('회원 게시판 읽기', B.ref('board').once('value'));
await ok('회원 글쓰기', B.ref('board/posts/' + P).set({ cat: 'notice', title: '제목', text: '안녕하세요', uid: 'b', name: '비', at: 1000 }));
await no('남의 이름으로 글쓰기', B.ref('board/posts/p2').set({ cat: 'notice', title: '제목', text: 'x', uid: 'b', name: '관리', at: 1 }));
await no('남인 척 글쓰기(uid)', B.ref('board/posts/p3').set({ cat: 'notice', title: '제목', text: 'x', uid: 'a', name: '관리', at: 1 }));
await no('없는 게시판 종류', B.ref('board/posts/p4').set({ cat: 'xxx', text: 'x', uid: 'b', name: '비', at: 1 }));
await no('빈 글', B.ref('board/posts/p5').set({ cat: 'notice', title: '제목', text: '', uid: 'b', name: '비', at: 1 }));
await no('비회원 글쓰기', X.ref('board/posts/p6').set({ cat: 'notice', title: '제목', text: 'x', uid: 'x', name: 'x', at: 1 }));
await ok('쓴 사람 글 고치기', B.ref('board/posts/' + P + '/text').set('고친 글'));
await ok('관리자 남의 글 고치기', A.ref('board/posts/' + P + '/text').set('관리자가 고침'));
await ok('쓴 사람 글 지우기 표시(휴지통)', B.ref('board/posts/' + P + '/deleted').set({ by: 'b', at: 2 }));
await no('글쓴이 바꾸기', B.ref('board/posts/' + P + '/name').set('관리'));
await no('글 아예 지우기(휴지통 없이)', B.ref('board/posts/' + P).remove());
await ok('관리자 남의 글 지우기 표시', A.ref('board/posts/' + P + '/deleted').set({ by: 'a', at: 3 }));
await ok('회원 댓글', A.ref('board/comments/' + P + '/c1').set({ uid: 'a', name: '관리', text: '확인했어요', at: 5 }));
await ok('댓글 수 늘리기(다른 회원)', A.ref('board/posts/' + P + '/commentCount').set(1));
await no('없는 글에 댓글', A.ref('board/comments/nopost/c1').set({ uid: 'a', name: '관리', text: 'x', at: 5 }));
await no('남의 이름으로 댓글', A.ref('board/comments/' + P + '/c2').set({ uid: 'a', name: '비', text: 'x', at: 5 }));
await no('남의 댓글 고치기', B.ref('board/comments/' + P + '/c1/text').set('바꿈'));
await no('남의 댓글 지우기(일반 회원)', B.ref('board/comments/' + P + '/c1').remove());
await ok('쓴 사람 댓글 지우기', A.ref('board/comments/' + P + '/c1').remove());

// ---------- 현장 방 + A/S 처리 상태 ----------
await ok('프로젝트(현장) 글쓰기', B.ref('board/posts/proj1').set({ cat: 'project', siteName: '테스트현장', text: '새 프로젝트', uid: 'b', name: '비', at: 10 }));
await no('현장 이름 없는 프로젝트', B.ref('board/posts/proj2').set({ cat: 'project', text: 'x', uid: 'b', name: '비', at: 10 }));
await ok('현장 고른 A/S 글', B.ref('board/posts/as1').set({ cat: 'as', site: 'proj1', siteName: '테스트현장', text: '실리콘 들뜸', uid: 'b', name: '비', at: 11, asState: { status: 'new', by: '비', at: 11 } }));
await no('현장 이름 없이 현장만', B.ref('board/posts/as2').set({ cat: 'as', site: 'proj1', text: 'x', uid: 'b', name: '비', at: 11 }));
await ok('다른 회원이 A/S 상태 바꾸기', A.ref('board/posts/as1/asState').set({ status: 'doing', owner: '관리', by: '관리', at: 12 }));
await no('A/S 상태 남의 이름으로', A.ref('board/posts/as1/asState').set({ status: 'done', by: '비', at: 13 }));
await no('없는 A/S 상태', A.ref('board/posts/as1/asState').set({ status: 'xxx', by: '관리', at: 13 }));
await no('A/S 가 아닌 글에 상태', A.ref('board/posts/proj1/asState').set({ status: 'new', by: '관리', at: 13 }));
await no('비회원 A/S 상태 바꾸기', X.ref('board/posts/as1/asState').set({ status: 'done', by: 'x', at: 13 }));
await ok('쓴 사람이 현장 끝남 표시', B.ref('board/posts/proj1/closed').set(true));

// ---------- 자동 양식 ----------
await ok('사진 있는 글', B.ref('board/posts/ph1').set({ cat: 'photo', siteName: '테스트현장', text: '오늘 사진', photos: [{ id: 'abcdefghij1', w: 1920, h: 1080, s: 400000 }, { id: 'abcdefghij2' }], uid: 'b', name: '비', at: 30 }));
await no('사진 번호가 너무 짧음', B.ref('board/posts/ph2').set({ cat: 'photo', text: 'x', photos: [{ id: 'abc' }], uid: 'b', name: '비', at: 30 }));
await no('사진 번호가 글자가 아님', B.ref('board/posts/ph3').set({ cat: 'photo', text: 'x', photos: [{ id: 12345678901 }], uid: 'b', name: '비', at: 30 }));
await no('사진 41장', B.ref('board/posts/ph4').set({ cat: 'photo', text: 'x', photos: Array.from({ length: 41 }, (_, i) => ({ id: 'abcdefghij' + i })), uid: 'b', name: '비', at: 30 }));
await no('사진 크기가 숫자가 아님', B.ref('board/posts/ph5').set({ cat: 'photo', text: 'x', photos: [{ id: 'abcdefghij1', w: 'big' }], uid: 'b', name: '비', at: 30 }));
await no('driveAuth(열쇠 칸)는 회원도 못 읽음', B.ref('driveAuth').once('value'));
await no('driveAuth 는 관리자도 못 씀', A.ref('driveAuth').set({ rt: 'x' }));
await ok('글 없이 사진만 (글 칸 비움)', B.ref('board/posts/ph6').set({ cat: 'photo', siteName: '테스트현장', text: '', photos: [{ id: 'abcdefghij1' }], uid: 'b', name: '비', at: 31 }));
await no('글도 사진도 없음', B.ref('board/posts/ph7').set({ cat: 'photo', text: '', uid: 'b', name: '비', at: 31 }));
await ok('반응용 관리자 글', A.ref('board/posts/ph8').set({ cat: 'notice', title: '제목', text: '공지', uid: 'a', name: '관리', at: 39 }));
await ok('이모티콘 반응 (내 칸)', B.ref('board/posts/ph8/react/b').set({ e: '😍', n: '비', at: 40 }));
await ok('반응 바꾸기', B.ref('board/posts/ph8/react/b').set({ e: '👍', n: '비', at: 41 }));
await no('남의 칸에 반응 쓰기 (글쓴이 아닌 회원)', B.ref('board/posts/ph8/react/a').set({ e: '😍', n: '관리', at: 40 }));
await no('반응 이모티콘이 너무 김', B.ref('board/posts/ph8/react/b').set({ e: 'x'.repeat(9), n: '비', at: 42 }));
await no('반응에 남의 이름', B.ref('board/posts/ph8/react/b').set({ e: '😍', n: '관리', at: 42 }));
await no('반응 이모티콘이 비어 있음', B.ref('board/posts/ph8/react/b').set({ e: '', n: '비', at: 42 }));
await no('비회원 반응', X.ref('board/posts/ph8/react/x').set({ e: '😍', n: 'x', at: 42 }));
await ok('내 반응 지우기', B.ref('board/posts/ph8/react/b').remove());
const DH = 'ab'.repeat(32), T5 = Math.floor(Date.now() / 300000) * 300000, T1 = Math.floor(Date.now() / 60000) * 60000;
await ok('익명 글 (작성자 정보 없음)', B.ref('board/posts/an1').set({ cat: 'anon', title: '제목', text: '익명 글', at: T5, dh: DH, commentCount: 0 }));
await no('익명 글에 uid 가 있음', B.ref('board/posts/an2').set({ cat: 'anon', title: '제목', text: 'x', uid: 'b', at: T5, dh: DH }));
await no('익명 글에 이름이 있음', B.ref('board/posts/an3').set({ cat: 'anon', title: '제목', text: 'x', name: '비', at: T5, dh: DH }));
await no('익명 글에 삭제 열쇠(dh)가 없음', B.ref('board/posts/an4').set({ cat: 'anon', title: '제목', text: 'x', at: T5 }));
await no('익명 글 dh 모양이 틀림', B.ref('board/posts/an5').set({ cat: 'anon', title: '제목', text: 'x', at: T5, dh: 'zz' }));
await no('익명 글 시각이 5분 단위가 아님', B.ref('board/posts/an6').set({ cat: 'anon', title: '제목', text: 'x', at: T5 + 1234, dh: DH }));
await no('익명 글 시각이 너무 옛날', B.ref('board/posts/an7').set({ cat: 'anon', title: '제목', text: 'x', at: T5 - 3 * 3600e3 + (3600e3 % 300000), dh: DH }));
await no('익명 글에 사진', B.ref('board/posts/an8').set({ cat: 'anon', title: '제목', text: 'x', at: T5, dh: DH, photos: [{ id: 'abcdefghij1' }] }));
await no('비회원 익명 글', X.ref('board/posts/an9').set({ cat: 'anon', title: '제목', text: 'x', at: T5, dh: DH }));
await no('일반 회원은 익명 글을 못 고침 (쓴 사람 본인도 서버가 모르므로)', B.ref('board/posts/an1/text').set('바꿈'));
await no('공지글에 제목이 없음', B.ref('board/posts/ti1').set({ cat: 'notice', text: 'x', uid: 'b', name: '비', at: 2000 }));
await no('익명 글에 제목이 없음', B.ref('board/posts/ti2').set({ cat: 'anon', text: 'x', at: T5, dh: DH }));
await no('제목이 51자', B.ref('board/posts/ti3').set({ cat: 'notice', title: 'ㄱ'.repeat(51), text: 'x', uid: 'b', name: '비', at: 2000 }));
await no('빈 제목', B.ref('board/posts/ti4').set({ cat: 'notice', title: '', text: 'x', uid: 'b', name: '비', at: 2000 }));
await no('사진 글에 제목', B.ref('board/posts/ti5').set({ cat: 'photo', title: '제목', text: 'x', uid: 'b', name: '비', at: 2000 }));
await ok('제목 50자는 됨', B.ref('board/posts/ti6').set({ cat: 'notice', title: 'ㄱ'.repeat(50), text: 'x', uid: 'b', name: '비', at: 2000 }));
await ok('사진 글은 제목 없이 계속 됨', B.ref('board/posts/ti7').set({ cat: 'photo', text: 'x', uid: 'b', name: '비', at: 2000 }));
// 업데이트 요청 게시판: 제목 필수, 처리 상태는 관리자만 바꿈
await ok('업데이트 요청 글 (제목+내용, 처음 상태 접수)', B.ref('board/posts/rq1').set({ cat: 'request', title: '인쇄가 잘려요', text: '자세한 내용', uid: 'b', name: '비', at: 3000, asState: { status: 'new', by: '비', at: 3000 } }));
await no('업데이트 요청에 제목이 없음', B.ref('board/posts/rq2').set({ cat: 'request', text: 'x', uid: 'b', name: '비', at: 3000 }));
await no('남의 이름으로 업데이트 요청', B.ref('board/posts/rq3').set({ cat: 'request', title: '가', text: 'x', uid: 'a', name: '관리', at: 3000 }));
await ok('관리자가 요청 처리 상태를 "처리 중"으로', A.ref('board/posts/rq1/asState').set({ status: 'doing', by: '관리', at: 3100 }));
await no('일반 회원(다른 사람)은 요청 상태를 못 바꿈', C.ref('board/posts/rq1/asState').set({ status: 'done', by: '씨', at: 3200 }));
await no('익명 글을 일반 글로 바꿔 작성자 넣기', B.ref('board/posts/an1').update({ cat: 'notice', uid: 'b', name: '비' }));
await ok('익명 글 댓글 (작성자 정보 없음)', B.ref('board/comments/an1/ac1').set({ text: '익명 댓글', at: T1, n: 1, dh: DH }));
await no('익명 글에 이름 있는 댓글', B.ref('board/comments/an1/ac2').set({ uid: 'b', name: '비', text: 'x', at: T1 }));
await no('익명 댓글에 uid', B.ref('board/comments/an1/ac3').set({ uid: 'b', text: 'x', at: T1, dh: DH }));
await no('일반 글에 익명 댓글', B.ref('board/comments/ph1/ac4').set({ text: 'x', at: T1, dh: DH }));
await no('익명 댓글 시각이 1분 단위가 아님', B.ref('board/comments/an1/ac5').set({ text: 'x', at: T1 + 7, dh: DH }));
await no('일반 회원은 남의 익명 댓글을 못 지움 (본인 확인 방법이 없으므로 서버 중계로만)', B.ref('board/comments/an1/ac1').remove());
await ok('관리자는 익명 댓글 삭제', A.ref('board/comments/an1/ac1').remove());
await no('관리자도 익명 글 내용은 못 고침 (쓴 사람만 고칠 수 있음)', A.ref('board/posts/an1/text').set('관리자가 바꿈'));
await ok('관리자는 익명 글 삭제 표시 (작성자는 모름)', A.ref('board/posts/an1/deleted').set({ by: 'a', name: '관리', at: 1 }));
await no('일반 회원은 익명 글을 못 지움', B.ref('board/posts/an1').remove());
await ok('양식 있는 프로젝트', B.ref('board/posts/proj3').set({ cat: 'project', siteName: '테스트 오피스', text: '1. 발주처명 _ 테스트', form: { client: '테스트', type: '오피스', phone: '010-0000-0000' }, uid: 'b', name: '비', at: 20 }));
await ok('현장 직접 입력 A/S (현장 방 없이 이름만)', B.ref('board/posts/as3').set({ cat: 'as', siteName: '직접쓴현장', text: '요청', uid: 'b', name: '비', at: 21, asState: { status: 'new', owner: '김가나 책임, 이다라 팀장', by: '비', at: 21 } }));
await no('현장 이름 너무 김', B.ref('board/posts/as4').set({ cat: 'as', siteName: 'x'.repeat(41), text: '요청', uid: 'b', name: '비', at: 21 }));
await no('양식 칸이 글자가 아님', B.ref('board/posts/proj4').set({ cat: 'project', siteName: 'x', text: 'x', form: { client: 5 }, uid: 'b', name: '비', at: 20 }));
await no('양식 칸 너무 김', B.ref('board/posts/proj5').set({ cat: 'project', siteName: 'x', text: 'x', form: { etc: 'x'.repeat(2001) }, uid: 'b', name: '비', at: 20 }));

// ---------- 읽음 확인 + 휴지통 ----------
await ok('글 읽음 기록 (나)', B.ref('board').update({ 'reads/proj1/b': 30, 'myreads/b/proj1': 30 }));
await no('남 대신 읽음 기록', B.ref('board/reads/proj1/a').set(30));
await no('남의 내 기록 쓰기', B.ref('board/myreads/a/proj1').set(30));
await no('비회원 읽음 기록', X.ref('board/reads/proj1/x').set(30));
await ok('회원은 읽은 사람 목록 봄', A.ref('board/reads/proj1').once('value'));
await ok('휴지통으로 (삭제 표시)', B.ref('board/posts/proj3/deleted').set({ by: 'b', name: '비', at: 40 }));
await ok('쓴 사람이 되돌리기', B.ref('board/posts/proj3/deleted').remove());
await ok('다시 휴지통으로', B.ref('board/posts/proj3/deleted').set({ by: 'b', name: '비', at: 41 }));
await no('일반 회원 완전 삭제', B.ref('board/posts/proj3').remove());
await no('관리자도 휴지통에 없는 글은 완전 삭제 못 함', A.ref('board/posts/proj1').remove());
await ok('관리자 완전 삭제 (글·댓글·읽음 기록 함께)', A.ref('board').update({ 'posts/proj3': null, 'comments/proj3': null, 'reads/proj3': null }));
await ok('A/S 글에 댓글', A.ref('board/comments/as1/c9').set({ uid: 'a', name: '관리', text: '확인', at: 50 }));
await no('휴지통에 없는 글의 댓글 통째 삭제', A.ref('board/comments/as1').remove());

// ---------- 새 글 알림 구독 ----------
const SUB = { endpoint: 'https://push.example.com/abc', p256dh: 'BPk', auth: 'x1', at: 1 };
await ok('내 기기 알림 켜기', B.ref('push/subs/b/dev1').set(SUB));
await no('남의 기기 알림 등록', B.ref('push/subs/a/dev1').set(SUB));
await no('https 아닌 주소', B.ref('push/subs/b/dev2').set({ ...SUB, endpoint: 'http://x' }));
await no('남의 알림 구독 보기', A.ref('push/subs/b').once('value'));
await no('전체 구독 목록 보기', A.ref('push/subs').once('value'));
await no('알림 보낸 기록 쓰기', A.ref('push/sent/x').set(1));
await ok('내 기기 알림 끄기', B.ref('push/subs/b/dev1').remove());

// ---------- Site: 공정표 + 출근 ----------
await no('비회원 공정표 읽기', X.ref('site').once('value'));
await ok('회원 공정표 읽기', B.ref('site').once('value'));
await ok('공정 추가', B.ref('site/p1/tasks/t1').set({ name: '목공', order: 1, start: '2026-12-01', end: '2026-12-05', by: '비', at: 1 }));
await ok('칸 눌러 하루 빼기·더하기', B.ref('site/p1/tasks/t1').update({ 'minus/2026-12-03': true, 'plus/2026-12-07': true }));
await ok('완료 체크', B.ref('site/p1/tasks/t1/done').set(true));
await ok('공종 칸', B.ref('site/p1/tasks/t1/cat').set('목공사'));
await no('공종 너무 김', B.ref('site/p1/tasks/t1/cat').set('x'.repeat(21)));
await no('공종이 글자가 아님', B.ref('site/p1/tasks/t1/cat').set(5));
await no('공정 이름 없음', B.ref('site/p1/tasks/t2').set({ order: 2 }));
await no('날짜 형식 틀림', B.ref('site/p1/tasks/t2').set({ name: '전기', order: 2, start: '12/01' }));
await no('남의 이름으로 기록', B.ref('site/p1/tasks/t1/by').set('관리'));
await no('모르는 칸', B.ref('site/p1/tasks/t1/hack').set('x'));
await no('비회원 공정 추가', X.ref('site/p1/tasks/t3').set({ name: 'x', order: 1 }));
await ok('공정 삭제', B.ref('site/p1/tasks/t1').remove());
await ok('출근 (나, 하루 한 번)', B.ref('site/p1/attend/2026-12-01/b').set({ name: '비', at: 1 }));
await no('같은 날 출근 다시', B.ref('site/p1/attend/2026-12-01/b').set({ name: '비', at: 2 }));
await no('남 대신 출근', B.ref('site/p1/attend/2026-12-01/a').set({ name: '관리', at: 1 }));
await no('남의 이름으로 출근', B.ref('site/p1/attend/2026-12-02/b').set({ name: '관리', at: 1 }));
await no('일반 회원 출근 기록 지우기', B.ref('site/p1/attend/2026-12-01/b').remove());
await ok('관리자는 출근 기록 지우기', A.ref('site/p1/attend/2026-12-01/b').remove());
await ok('Band 출근 게시판 글', B.ref('board/posts/att1').set({ cat: 'attend', text: '비 출근 · 08:12', siteName: '테스트현장', uid: 'b', name: '비', at: 60 }));
// 내보내기
await ok('관리자가 내보내기', A.ref('ws/members/c').remove());
await no('내보낸 사람 config 읽기', C.ref('ws/config').once('value'));
await no('내보낸 사람 명단 읽기', C.ref('ws/members').once('value'));
// 기존 스케줄 (데스크톱 앱용 길, 전환 전까지 열려 있음)
await ok('기존 스케줄 길 (로그인 없이) — 전환 전까지 유지', anon.ref('spaces/' + SPACE + '/data').once('value'));
console.log(`\n시험 ${n}개 중 ${n - bad}개 통과`);
await env.cleanup();
process.exit(bad ? 1 : 0);
