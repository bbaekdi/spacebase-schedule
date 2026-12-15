// 외부 AI 비서 연결: 열쇠가 맞을 때만 일정을 읽어 주고, 회사 캘린더에 일정을 등록·수정(삭제는 안 됨)한다.
//  GET  /agent/export.json  일정·밴드 글·현장 공정률 (JSON)       읽기 열쇠
//  GET  /agent/calendar.ics 일정 (iCal)                           읽기 열쇠
//  POST /agent/events       일정 1개 등록 {title,start,end,allDay,assignee,location,description,requestId}   쓰기 열쇠
//  PUT  /agent/events/<id>  AI 가 등록한 일정만 수정               쓰기 열쇠
// 열쇠: 헤더 "Authorization: Bearer <열쇠>" 또는 "X-Agent-Key". 읽기는 주소 ?key= 도 받는다(쓰기는 헤더만).
// Secrets: AGENT_READ_KEY, AGENT_WRITE_KEY (없으면 그 길은 닫힘), SB_CODE (회사 캘린더 자리를 찾는 데), FIREBASE_SERVICE_ACCOUNT
// 익명게시판·지운 글·전화번호는 내보내지 않는다. 사람이 만든 일정은 못 고치고, 아무것도 못 지운다.
import { db } from './push.js';

const AI = 'AI 비서';
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const same = async (a, b) => !!a && !!b && (await sha256('k:' + a)) === (await sha256('k:' + b));
const PHONE = /(?:\+?82[-\s]?)?0\d{1,2}[-.\s]?\d{3,4}[-.\s]?\d{4}/g;
const clean = (s, n) => String(s || '').replace(PHONE, '[전화번호]').slice(0, n);
const arr = (v) => (Array.isArray(v) ? v : Object.values(v || {})).filter(Boolean);

// 요청 횟수 제한: 열쇠마다 1시간에 60번 (메모리에만 있어 서버가 새로 뜨면 초기화됨)
// shortcut: 서버마다 따로 셈, 더 엄하게 막아야 하면 Durable Object 나 DB 로 옮김
const hits = new Map();
function limited(kind) {
  const now = Date.now(), list = (hits.get(kind) || []).filter((t) => now - t < 3600e3);
  list.push(now); hits.set(kind, list);
  return list.length > 60;
}

async function auth(req, env, url) {
  const h = req.headers.get('Authorization') || '';
  const header = (h.match(/^Bearer\s+(.+)$/i) || [])[1] || req.headers.get('X-Agent-Key') || '';
  const q = url.searchParams.get('key') || '';
  const w = await same(header, env.AGENT_WRITE_KEY);
  const r = w || (await same(header, env.AGENT_READ_KEY)) || (await same(q, env.AGENT_READ_KEY));
  return { read: r, write: w };
}

const ymd = (d) => new Date(d.getTime() + 9 * 3600e3).toISOString().slice(0, 10);

// 현장 공정률 (public/site-core.js 의 progress 와 같은 계산)
function daysOf(t) {
  const out = new Set(), add = (d, n) => ymd(new Date(new Date(d + 'T00:00:00Z').getTime() + n * 864e5));
  if (t.start) { const end = t.end && t.end >= t.start ? t.end : t.start; for (let d = t.start, i = 0; d <= end && i < 1000; d = add(d, 1), i++) if (!(t.minus && t.minus[d])) out.add(d); }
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

async function load(env, from, to) {
  const space = 'spaces/' + (await sha256('spacebase:' + String(env.SB_CODE || '').trim()));
  const [items, band, projects, site, posts] = await Promise.all([
    db(env, space + '/calendar/items'), db(env, space + '/band/events'), db(env, space + '/data/projects'),
    db(env, 'site'), db(env, 'board/posts?orderBy="at"&limitToLast=100'),
  ]);
  const inRange = (e) => e && e.start && new Date(e.start) < to && new Date(e.end || e.start) > from;
  const events = [
    ...Object.entries(items || {}).map(([id, e]) => ({ id, source: e.by === AI ? 'ai' : 'web', title: e.title, start: e.start, end: e.end, allDay: !!e.allDay, assignee: e.assignee || '', location: e.location || '', description: e.description || '', by: e.by || '' })),
    ...arr(band).map((e) => ({ source: 'band', title: e.title, start: e.start, end: e.end, allDay: !!e.allDay, location: e.location || '', description: clean(e.description, 1000) })),
  ].filter(inRange).sort((a, b) => a.start.localeCompare(b.start));
  const today = ymd(new Date());
  const names = {};
  arr(projects).forEach((p) => { names[p.id] = p; });
  const sites = Object.entries(site || {}).filter(([, v]) => v && v.tasks).map(([id, v]) => {
    const p = names[id] || {}, name = p.name || (v.info && v.info.name) || id;
    return { id, name, period: p.period || '', manager: p.build || (v.info && v.info.boss) || '', progress: progress(v.tasks, today) };
  });
  const bandPosts = Object.entries(posts || {}).filter(([, p]) => p && p.cat !== 'anon' && p.cat !== 'attend' && p.cat !== 'request' && !p.deleted)
    .map(([id, p]) => ({ id, cat: p.cat, title: p.title || '', siteName: p.siteName || '', text: clean(p.text, 1000), name: p.name || '', at: p.at, photos: p.photos ? Object.keys(p.photos).length : 0 }))
    .sort((a, b) => b.at - a.at);
  return { events, sites, posts: bandPosts, space };
}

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
function cleanBody(b) {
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
    assignee: String(b.assignee || '').trim().slice(0, 40), by: AI, updatedAt: new Date().toISOString(),
  };
}

export async function agent(req, env, url, reply) {
  const json = (o, st = 200) => reply(JSON.stringify(o), st, 'application/json; charset=utf-8');
  if (!env.SB_CODE) return reply('설정이 아직 없습니다.', 503);
  const a = await auth(req, env, url);
  const path = url.pathname.replace(/^\/agent\//, '');
  const isWrite = path.startsWith('events');
  if (!(isWrite ? a.write : a.read)) return reply('열쇠가 없거나 맞지 않습니다.', 401);
  if (limited(isWrite ? 'w' : 'r')) return reply('요청이 너무 많습니다. 잠시 뒤에 다시 해 주세요.', 429);
  try {
    if (!isWrite) {
      if (req.method !== 'GET') return reply('GET only', 405);
      const now = Date.now(), p = url.searchParams;
      const from = new Date(p.get('from') || now - 30 * 864e5), to = new Date(p.get('to') || now + 90 * 864e5);
      if (isNaN(from) || isNaN(to)) return reply('from/to 날짜 형식이 맞지 않습니다.', 400);
      const d = await load(env, from, to);
      if (path === 'calendar.ics') return reply(toIcs(d.events), 200, 'text/calendar; charset=utf-8');
      if (path === 'export.json') return json({ generatedAt: new Date().toISOString(), range: { from: from.toISOString(), to: to.toISOString() }, events: d.events, bandPosts: d.posts, sites: d.sites });
      return reply('not found', 404);
    }
    const space = 'spaces/' + (await sha256('spacebase:' + env.SB_CODE.trim())) + '/calendar/items';
    let body;
    try { body = await req.json(); } catch { return reply('JSON 형식이 아닙니다.', 400); }
    if (path === 'events' && req.method === 'POST') {
      const rid = String(body.requestId || '');
      if (rid && !/^[A-Za-z0-9_-]{6,40}$/.test(rid)) return reply('requestId 는 영문·숫자·-_ 6~40자입니다.', 400);
      const id = 'ai-' + (rid || crypto.randomUUID().replace(/-/g, '').slice(0, 20));
      const item = cleanBody(body);
      if (rid && (await db(env, space + '/' + id))) return json({ id, created: false, note: '같은 requestId 로 이미 등록돼 있습니다.' });
      await db(env, space + '/' + id, 'PUT', item);
      return json({ id, created: true }, 201);
    }
    const m = path.match(/^events\/(ai-[A-Za-z0-9_-]{1,60})$/);
    if (m && req.method === 'PUT') {
      const old = await db(env, space + '/' + m[1]);
      if (!old) return reply('그 일정이 없습니다.', 404);
      if (old.by !== AI) return reply('AI 비서가 등록한 일정만 고칠 수 있습니다.', 403);
      await db(env, space + '/' + m[1], 'PUT', cleanBody({ ...old, ...body }));
      return json({ id: m[1], updated: true });
    }
    return reply('not found', 404);
  } catch (e) {
    return /^(title|start|end|requestId)/.test(e.message) || /형식|빠릅니다/.test(e.message) ? reply(e.message, 400) : reply('서버 오류', 500);
  }
}
