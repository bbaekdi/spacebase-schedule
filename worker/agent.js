// 외부 AI 비서 연결: 열쇠가 맞을 때만 스베 밴드 글·현장 공정률을 읽어 주고, A/S·프로젝트·공지 글을 올려 준다.
//  GET  /agent/export.json?cat=&limit=&from=&to=  밴드 글(모든 종류) + 캘린더 일정 + 현장 공정률   읽기 열쇠
//  GET  /agent/calendar.ics             캘린더 일정 (iCal)                          읽기 열쇠
//  GET  /agent/todos?name=<이름>        그 회원의 사이트 할 일 복사본(제목·날짜·완료)   읽기 열쇠
//  POST /agent/events                   캘린더 일정 1개 등록 (담당자 칸 포함)        쓰기 열쇠
//  PUT  /agent/events/<id>              AI 비서가 등록한 일정만 수정                쓰기 열쇠
//  POST /agent/posts                    글 1개 등록 (A/S · 프로젝트 · 공지)         쓰기 열쇠
//  PUT  /agent/posts/<id>               AI 비서가 올린 글만 수정                    쓰기 열쇠
// 열쇠는 헤더 "Authorization: Bearer <열쇠>" (또는 "X-Agent-Key") 로만 받는다. 주소에 붙이는 방식은 없음.
// Secrets: AGENT_READ_KEY, AGENT_WRITE_KEY (없으면 그 길은 닫힘), SB_CODE, FIREBASE_SERVICE_ACCOUNT
// 캘린더 일정은 회사 캘린더(spaces/<해시>/calendar/items)에 by='AI 비서' 또는 'AI 비서(이름)' 로 넣고, 새 일정 알림도 보낸다. 삭제는 없다. 사람이 쓴 글은 못 고친다. 익명 글도 읽히지만 쓴 사람을 가리키는 값(uid, dh)은 내보내지 않는다.
import { db, sendPostPush, sendCalendarPush } from './push.js';

const AI_UID = 'ai-assistant', AI_NAME = 'AI 비서';
// 연결한 사람 이름(byName)이 오면 'AI 비서(이름)' 으로 표시. 없으면 'AI 비서'.
const aiName = (byName) => { const n = String(byName == null ? '' : byName).replace(/[()\n\r]/g, '').trim().slice(0, 20); return n ? AI_NAME + '(' + n + ')' : AI_NAME; };
const isAiName = (s) => s === AI_NAME || (typeof s === 'string' && s.startsWith(AI_NAME + '('));
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const same = async (a, b) => !!a && !!b && (await sha256('k:' + a)) === (await sha256('k:' + b));
const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n);

// 요청 횟수 제한: 읽기·쓰기 각각 1시간에 60번 (메모리에만 있어 서버가 새로 뜨면 초기화)
// shortcut: 서버마다 따로 셈, 더 엄하게 막아야 하면 Durable Object 나 DB 로 옮김
const hits = new Map();
function limited(kind) {
  const now = Date.now(), list = (hits.get(kind) || []).filter((t) => now - t < 3600e3);
  list.push(now); hits.set(kind, list);
  return list.length > 60;
}

async function auth(req, env) {
  const h = req.headers.get('Authorization') || '';
  const key = (h.match(/^Bearer\s+(.+)$/i) || [])[1] || req.headers.get('X-Agent-Key') || '';
  const write = await same(key, env.AGENT_WRITE_KEY);
  return { read: write || (await same(key, env.AGENT_READ_KEY)), write };
}

const ymd = (d) => new Date(d.getTime() + 9 * 3600e3).toISOString().slice(0, 10);
const addDay = (d, n) => ymd(new Date(new Date(d + 'T00:00:00Z').getTime() + n * 864e5));

// 현장 공정률 (public/site-core.js 의 progress 와 같은 계산)
function daysOf(t) {
  const out = new Set();
  if (t.start) { const end = t.end && t.end >= t.start ? t.end : t.start; for (let d = t.start, i = 0; d <= end && i < 1000; d = addDay(d, 1), i++) if (!(t.minus && t.minus[d])) out.add(d); }
  Object.keys(t.plus || {}).forEach((d) => out.add(d));
  return [...out];
}
function progress(tasks, day) {
  let tot = 0, got = 0;
  for (const t of Object.values(tasks || {})) {
    const ds = daysOf(t), w = ds.length || 1;
    tot += w; got += t.done ? w : ds.filter((d) => d < day).length;
  }
  return tot ? Math.round((got / tot) * 100) : 0;
}

// 캘린더 일정(직접 등록 + 밴드 일정)을 기간 안에서 시작 순으로
function eventsOf(items, band, from, to) {
  const inRange = (e) => e && e.start && new Date(e.start) < to && new Date(e.end || e.start) > from;
  return [
    ...Object.entries(items || {}).map(([id, e]) => ({ id, source: isAiName(e.by) ? 'ai' : 'web', title: e.title, start: e.start, end: e.end, allDay: !!e.allDay, assignee: e.assignee || '', location: e.location || '', description: e.description || '', by: e.by || '' })),
    ...(Array.isArray(band) ? band : Object.values(band || {})).filter(Boolean).map((e) => ({ source: 'band', title: e.title, start: e.start, end: e.end, allDay: !!e.allDay, location: e.location || '', description: str(e.description, 1000) })),
  ].filter(inRange).sort((a, b) => a.start.localeCompare(b.start));
}

async function exportAll(env, cat, limit, from, to) {
  const space = 'spaces/' + (await sha256('spacebase:' + String(env.SB_CODE).trim()));
  const [site, projects, posts, items, band] = await Promise.all([db(env, 'site'), db(env, space + '/data/projects'), db(env, 'board/posts?orderBy="at"&limitToLast=' + limit), db(env, space + '/calendar/items'), db(env, space + '/band/events')]);
  const names = {};
  (Array.isArray(projects) ? projects : Object.values(projects || {})).filter(Boolean).forEach((p) => { names[p.id] = p; });
  const today = ymd(new Date());
  const sites = Object.entries(site || {}).filter(([, v]) => v && v.tasks).map(([id, v]) => {
    const p = names[id] || {};
    return { id, name: p.name || (v.info && v.info.name) || id, period: p.period || '', manager: p.build || (v.info && v.info.boss) || '', progress: progress(v.tasks, today) };
  });
  // uid·dh(쓴 사람을 가리키는 값)는 빼서 익명게시판의 익명이 지켜진다
  const list = Object.entries(posts || {}).filter(([, p]) => p && (!cat || p.cat === cat)).map(([id, p]) => {
    const { uid, dh, photos, docs, deleted, ...rest } = p;
    return { id, ...rest, photos: photos ? Object.keys(photos).length : 0, docs: docs ? Object.keys(docs).length : 0, deleted: !!deleted, byAi: uid === AI_UID };
  }).sort((a, b) => b.at - a.at);
  return { generatedAt: new Date().toISOString(), posts: list, sites, events: eventsOf(items, band, from, to) };
}

// ---- 글 양식 (public/band.js 의 FORMS·compose 와 같은 모양) ----
const mdDay = (s) => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? `${+m[2]}월 ${+m[3]}일` : String(s || ''); };
const yy = (s) => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? `${m[1].slice(2)}년 ${m[2]}월 ${m[3]}일` : ''; };
const date = (v, label) => { const s = str(v, 10); if (s && !/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error(label + ' 은(는) YYYY-MM-DD 형식이어야 합니다.'); return s; };
const who = (f) => [f.contact, f.phone].filter(Boolean).join(' ');
const FIELDS = {
  as: ['kind', 'plan', 'recv', 'contact', 'phone', 'req'],
  project: ['client', 'type', 'address', 'addr2', 'area', 'start', 'end', 'contact', 'phone', 'etc'],
};
function cleanForm(cat, f) {
  f = f && typeof f === 'object' ? f : {};
  const o = {};
  for (const k of FIELDS[cat]) {
    let v = k === 'req' || k === 'etc' ? str(f[k], 2000) : k === 'plan' || k === 'recv' || k === 'start' || k === 'end' ? date(f[k], k) : str(f[k], 100);
    if (k === 'area' && v) { const n = parseFloat(v.replace(/[^\d.]/g, '')); v = isNaN(n) ? v + ' PY' : n.toFixed(1) + ' PY'; }
    if (v) o[k] = v;
  }
  if (o.start && o.end && o.end < o.start) throw new Error('end(준공일)가 start(시작일)보다 빠릅니다.');
  if (o.start || o.end) o.period = `${yy(o.start)}~${yy(o.end)}`.replace(/^~/, '~ ');
  return o;
}
function compose(cat, f, siteName) {
  if (cat === 'project') {
    const rows = [['발주처명', f.client], ['형태', f.type], ['위치(현장주소)', [f.address, f.addr2].filter(Boolean).join(' ')], ['평수', f.area], ['공사기간', f.period], ['발주처 담당자', who(f)], ['기타', f.etc]].filter((r) => r[1]);
    return rows.map((r, i) => `${i + 1}. ${r[0]} _ ${r[1]}`).join('\n');
  }
  const rows = [['발주처명', siteName], ['A/S 형태', f.kind], ['A/S 예정일', mdDay(f.plan)], ['접수일', mdDay(f.recv)], ['발주처 담당자', who(f)]].filter((r) => r[1]);
  let t = rows.map((r, i) => `${i + 1}.${r[0]} : ${r[1]}`).join('\n');
  if (f.req) t += (t ? '\n' : '') + '요청내용 :\n' + f.req;
  return t;
}

// 올릴 내용 검사. 틀리면 메시지를 던진다.
function cleanPost(b, old) {
  const cat = old ? old.cat : str(b.cat, 10);
  if (!['as', 'project', 'notice'].includes(cat)) throw new Error('cat 은 as, project, notice 중 하나여야 합니다.');
  if (cat === 'notice') {
    const title = str(b.title, 50), text = str(b.text, 5000);
    if (!title) throw new Error('title(제목)이 필요합니다.');
    if (!text) throw new Error('text(내용)이 필요합니다.');
    return { cat, title, text };
  }
  const siteName = str(b.siteName, 40);
  const form = cleanForm(cat, b.form);
  if (cat === 'project') {
    if (!siteName) throw new Error('siteName(현장 이름)이 필요합니다.');
    if (!form.client) form.client = siteName;
  } else if (!form.req) throw new Error('form.req(요청내용)이 필요합니다.');
  return { cat, form, ...(siteName ? { siteName } : {}), text: compose(cat, form, siteName) };
}

// ---- 캘린더 일정 ----
const icsEsc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, (c) => '\\' + c);
const icsDate = (iso, allDay) => { const d = new Date(iso); return allDay ? ymd(d).replace(/-/g, '') : d.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, ''); };
function toIcs(events) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SPACEBASE//agent//KO', 'CALSCALE:GREGORIAN'];
  for (const e of events) {
    const d = (e.assignee ? '담당: ' + e.assignee + '\n' : '') + (e.description || '');
    lines.push('BEGIN:VEVENT', 'UID:' + (e.id || icsDate(e.start) + '-' + e.title.length) + '@spacebase', 'DTSTAMP:' + icsDate(new Date().toISOString()),
      e.allDay ? 'DTSTART;VALUE=DATE:' + icsDate(e.start, true) : 'DTSTART:' + icsDate(e.start),
      e.allDay ? 'DTEND;VALUE=DATE:' + icsDate(e.end, true) : 'DTEND:' + icsDate(e.end),
      'SUMMARY:' + icsEsc(e.title), ...(e.location ? ['LOCATION:' + icsEsc(e.location)] : []), ...(d ? ['DESCRIPTION:' + icsEsc(d)] : []), 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

// 등록·수정할 내용 검사 (public/ws-common.js 의 cleanItem 과 같은 모양). 틀리면 메시지를 던진다.
function cleanBody(b, by = AI_NAME) {
  const title = String(b.title || '').trim().slice(0, 100);
  if (!title) throw new Error('title(제목)이 필요합니다.');
  const s = new Date(b.start), e = new Date(b.end || b.start);
  if (isNaN(s) || isNaN(e)) throw new Error('start/end 날짜 형식이 맞지 않습니다. 예: 2026-12-20T10:00:00+09:00');
  if (e < s) throw new Error('end 가 start 보다 빠릅니다.');
  const allDay = !!b.allDay;
  if (allDay && e.getTime() === s.getTime()) e.setTime(s.getTime() + 864e5);
  return {
    title, start: s.toISOString(), end: e.toISOString(), allDay,
    description: String(b.description || '').slice(0, 2000), location: String(b.location || '').slice(0, 200),
    assignee: String(b.assignee || '').trim().slice(0, 40), by, updatedAt: new Date().toISOString(),
  };
}

// 알림에 쓰는 날짜 글자 (한국 시간): 12/17(목) 15:00, 여러 날이면 12/17(목) ~ 12/18(금)
export function whenLabel(it) {
  const k = (d) => new Date(new Date(d).getTime() + 9 * 36e5), W = '일월화수목금토';
  const day = (d) => (d.getUTCMonth() + 1) + '/' + d.getUTCDate() + '(' + W[d.getUTCDay()] + ')';
  const s = k(it.start), e = k(new Date(it.end).getTime() - (it.allDay ? 1 : 0));
  const sd = day(s), ed = day(e), hm = String(s.getUTCHours()).padStart(2, '0') + ':' + String(s.getUTCMinutes()).padStart(2, '0');
  return (sd === ed ? sd : sd + ' ~ ' + ed) + (it.allDay ? '' : ' ' + hm);
}

const calItems = async (env) => 'spaces/' + (await sha256('spacebase:' + String(env.SB_CODE).trim())) + '/calendar/items';

// 사이트 홈 TO DO LIST(구글 할 일)를 본인 브라우저가 올려 둔 복사본(todos/<uid>)을 이름으로 찾아 돌려준다.
// 회원 명단(ws/members)에서 이름이 딱 한 명일 때만. 구글 열쇠는 서버에 없고, 복사본은 그 사람이 사이트를 연 시점 기준.
async function todosOf(env, name, json) {
  if (!name) return json({ error: 'name(회원 이름)이 필요합니다.' }, 400);
  const members = (await db(env, 'ws/members')) || {};
  // 똑같은 이름이 먼저. 없으면 띄어쓰기·끝의 직함만 빼고 다시 찾는다 (연결할 때 "홍 길동", "홍길동 팀장" 처럼 적는 경우).
  const bare = (s) => str(s, 40).replace(/\s+/g, '').replace(/(님|사원|주임|대리|과장|차장|부장|팀장|실장|소장|이사|대표)+$/, '');
  const find = (same) => Object.entries(members).filter(([, m]) => m && same(m.name)).map(([u]) => u);
  let ids = find((n) => str(n, 40) === name);
  if (!ids.length && bare(name)) ids = find((n) => bare(n) === bare(name));
  if (ids.length !== 1) return json({ error: ids.length ? '같은 이름의 회원이 둘 이상이라 구분할 수 없습니다.' : `사이트 회원 중에 '${name}' 이름이 없습니다. 커넥터 연결을 끊고 다시 연결하면서, 사이트에 가입한 이름과 똑같이 적어 주세요.` }, ids.length ? 409 : 404);
  const t = await db(env, 'todos/' + ids[0]);
  if (!t) return json({ name, todos: [], note: '아직 할 일 복사본이 없습니다. 그 분이 사이트 홈을 구글 연결된 상태로 한 번 열면 생깁니다.' });
  const todos = Object.values(t.items || {}).map((i) => ({ title: str(i.t, 120), date: str(i.d, 10), done: i.x === true })).sort((a, b) => a.date.localeCompare(b.date));
  return json({ name, updatedAt: new Date(t.at || 0).toISOString(), note: '사이트를 연 시점의 복사본입니다. 날짜 없는 할 일은 없습니다.', todos });
}

export async function agent(req, env, url, reply) {
  const json = (o, st = 200) => reply(JSON.stringify(o), st, 'application/json; charset=utf-8');
  if (!env.SB_CODE) return reply('설정이 아직 없습니다.', 503);
  const path = url.pathname.replace(/^\/agent\//, '');
  const isWrite = path.startsWith('posts') || path.startsWith('events');
  const a = await auth(req, env);
  if (!(isWrite ? a.write : a.read)) return reply('열쇠가 없거나 맞지 않습니다.', 401);
  if (limited(isWrite ? 'w' : 'r')) return reply('요청이 너무 많습니다. 잠시 뒤에 다시 해 주세요.', 429);
  try {
    if (!isWrite) {
      if (path !== 'export.json' && path !== 'calendar.ics' && path !== 'todos') return reply('not found', 404);
      if (req.method !== 'GET') return reply('GET only', 405);
      if (path === 'todos') return todosOf(env, str(url.searchParams.get('name'), 40), json);
      const p = url.searchParams, now = Date.now();
      const from = new Date(p.get('from') || now - 30 * 864e5), to = new Date(p.get('to') || now + 90 * 864e5);
      if (isNaN(from) || isNaN(to)) return reply('from/to 날짜 형식이 맞지 않습니다.', 400);
      if (path === 'calendar.ics') {
        const space = 'spaces/' + (await sha256('spacebase:' + String(env.SB_CODE).trim()));
        const [items, band] = await Promise.all([db(env, space + '/calendar/items'), db(env, space + '/band/events')]);
        return reply(toIcs(eventsOf(items, band, from, to)), 200, 'text/calendar; charset=utf-8');
      }
      const limit = Math.min(Math.max(parseInt(p.get('limit'), 10) || 100, 1), 300);
      return json(await exportAll(env, str(p.get('cat'), 10), limit, from, to));
    }
    let body;
    try { body = await req.json(); } catch { return reply('JSON 형식이 아닙니다.', 400); }
    if (path === 'posts' && req.method === 'POST') {
      const rid = str(body.requestId, 40);
      if (rid && !/^[A-Za-z0-9_-]{6,40}$/.test(rid)) return reply('requestId 는 영문·숫자·-_ 6~40자입니다.', 400);
      const id = 'ai-' + (rid || crypto.randomUUID().replace(/-/g, '').slice(0, 20));
      const v = cleanPost(body);
      if (rid && (await db(env, 'board/posts/' + id))) return json({ id, created: false, note: '같은 requestId 로 이미 올라가 있습니다.' });
      const now = Date.now();
      const name = aiName(body.byName);
      // A/S: site = 고른 현장 id(현장 방과 연결), owner = 담당자 이름들(쉼표)
      const asSite = v.cat === 'as' ? str(body.site, 80) : '', asOwner = v.cat === 'as' ? str(body.owner, 200) : '';
      const post = { ...v, ...(asSite ? { site: asSite } : {}), uid: AI_UID, name, at: now, commentCount: 0, ...(v.cat === 'as' ? { asState: { status: 'new', by: name, at: now, ...(asOwner ? { owner: asOwner } : {}) } } : {}) };
      await db(env, 'board/posts/' + id, 'PUT', post);
      let sent = 0;
      try { sent = JSON.parse(await sendPostPush(env, id, post, AI_UID, (b) => b)).sent; } catch { /* 알림이 안 가도 글은 올라감 */ }
      return json({ id, created: true, notified: sent }, 201);
    }
    if (path === 'events' && req.method === 'POST') {
      const rid = str(body.requestId, 40);
      if (rid && !/^[A-Za-z0-9_-]{6,40}$/.test(rid)) return reply('requestId 는 영문·숫자·-_ 6~40자입니다.', 400);
      const id = 'ai-' + (rid || crypto.randomUUID().replace(/-/g, '').slice(0, 20));
      const item = cleanBody(body, aiName(body.byName)), at = (await calItems(env)) + '/' + id;
      if (rid && (await db(env, at))) return json({ id, created: false, note: '같은 requestId 로 이미 등록돼 있습니다.' });
      await db(env, at, 'PUT', item);
      let sent = 0;
      try { sent = JSON.parse(await sendCalendarPush(env, id, item.title, whenLabel(item), item.by, AI_UID, (b) => b)).sent; } catch { /* 알림이 안 가도 일정은 등록됨 */ }
      return json({ id, created: true, notified: sent }, 201);
    }
    const em = path.match(/^events\/(ai-[A-Za-z0-9_-]{1,60})$/);
    if (em && req.method === 'PUT') {
      const at = (await calItems(env)) + '/' + em[1], old = await db(env, at);
      if (!old) return reply('그 일정이 없습니다.', 404);
      if (!isAiName(old.by)) return reply('AI 비서가 등록한 일정만 고칠 수 있습니다.', 403);
      await db(env, at, 'PUT', cleanBody({ ...old, ...body }, old.by));
      return json({ id: em[1], updated: true });
    }
    const m = path.match(/^posts\/(ai-[A-Za-z0-9_-]{1,60})$/);
    if (m && req.method === 'PUT') {
      const old = await db(env, 'board/posts/' + m[1]);
      if (!old) return reply('그 글이 없습니다.', 404);
      if (old.uid !== AI_UID || old.deleted) return reply('AI 비서가 올린 글만 고칠 수 있습니다.', 403);
      const merged = old.cat === 'notice' ? { title: old.title, text: old.text, ...body } : { siteName: old.siteName, ...body, form: { ...(old.form || {}), ...(body.form || {}) } };
      const v = cleanPost(merged, old);
      await db(env, 'board/posts/' + m[1], 'PATCH', { ...v, editedAt: Date.now() });
      return json({ id: m[1], updated: true });
    }
    return reply('not found', 404);
  } catch (e) {
    if (/^(cat|title|text|siteName|form|requestId|end|start)|형식|빠릅니다/.test(e.message)) return reply(e.message, 400);
    console.error('agent', e.message);
    return reply('서버 오류', 500);
  }
}
