// 익명게시판 글·댓글을 쓴 사람이 직접 지우기 (Cloudflare Worker 중계)
// 익명 글·댓글에는 쓴 사람 번호·이름을 저장하지 않는다. 대신 글을 올릴 때 브라우저가 "삭제 열쇠"(무작위 글자)를 만들어 그 기기에만 보관하고,
// Firebase 에는 열쇠의 암호(SHA-256, dh)만 저장한다. 지울 때 브라우저가 열쇠를 보내면 여기서 암호가 맞는지만 확인하고 지운다.
// 이 중계는 누가 요청했는지(회원인지)만 확인하고 어디에도 기록하지 않는다. 암호(dh)는 누구 것인지 적혀 있지 않아 관리자도 쓴 사람을 알 수 없다.
//   POST /anon/delete {kind: 'post'|'comment', post, cid?, key}
//   POST /anon/edit {post, key, text, title}   글 고치기 (열쇠가 맞을 때만, 글만. 고친 시각은 저장하지 않고 edited: true 만 남김)

import { db, authUid } from './push.js';
import { trashAnon } from './drive.js';

const sha256hex = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const ID = /^[A-Za-z0-9_-]{1,40}$/;

export async function anon(req, env, url, reply) {
  const edit = url.pathname === '/anon/edit';
  if (url.pathname !== '/anon/delete' && !edit) return reply('not found', 404);
  if (req.method !== 'POST') return reply('POST only', 405);
  if (!env.FIREBASE_SERVICE_ACCOUNT) return reply('설정이 아직 없습니다.', 503);
  let uid;
  try { uid = await authUid(req, env); } catch { return reply('로그인이 필요합니다.', 401); }
  if (!(await db(env, 'ws/members/' + uid))) return reply('회원이 아닙니다.', 403);
  let b;
  try { b = await req.json(); } catch { return reply('bad request', 400); }
  const post = String(b.post || ''), cid = String(b.cid || ''), key = String(b.key || '');
  if (edit) b.kind = 'post';
  if (!ID.test(post) || !/^[A-Za-z0-9]{16,64}$/.test(key) || (b.kind === 'comment' && !ID.test(cid)) || !['post', 'comment'].includes(b.kind)) return reply('bad request', 400);
  const text = edit ? String(b.text == null ? '' : b.text).trim() : '';
  if (edit && (!text || text.length > 5000)) return reply('내용을 1~5000자로 써 주세요.', 400);
  const title = edit && b.title != null ? String(b.title).trim() : null;
  if (title !== null && (!title || title.length > 50)) return reply('제목을 1~50자로 써 주세요.', 400);
  const pv = await db(env, 'board/posts/' + post);
  if (!pv || pv.cat !== 'anon') return reply('찾을 수 없어요.', 404);
  const ok = (j) => reply(JSON.stringify(j), 200, 'application/json');
  if (edit) {
    if (pv.deleted) return reply('지운 글이에요.', 404);
    if (!pv.dh || (await sha256hex(key)) !== pv.dh) return reply('이 기기에서 쓴 글이 아니에요.', 403);
    await db(env, 'board/posts/' + post, 'PATCH', { text, ...(title !== null ? { title } : {}), edited: true });
    return ok({ edited: true });
  }
  if (b.kind === 'post') {
    if (!pv.dh || (await sha256hex(key)) !== pv.dh) return reply('이 기기에서 쓴 글이 아니에요.', 403);
    if (pv.photos) await trashAnon(env, pv.photos).catch(() => {}); // 드라이브가 안 되어도 글은 지워짐
    await Promise.all(['board/posts/' + post, 'board/comments/' + post, 'board/reads/' + post].map((p) => db(env, p, 'DELETE')));
    return ok({ deleted: 'post' });
  }
  const cv = await db(env, 'board/comments/' + post + '/' + cid);
  if (!cv) return reply('찾을 수 없어요.', 404);
  if (!cv.dh || (await sha256hex(key)) !== cv.dh) return reply('이 기기에서 쓴 댓글이 아니에요.', 403);
  await db(env, 'board/comments/' + post + '/' + cid, 'DELETE');
  return ok({ deleted: 'comment' });
}
