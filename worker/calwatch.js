// 회사 캘린더에 사이트 밖(데스크톱 프로그램 "회사 밴드 캘린더" 등)에서 등록한 새 일정에도 새 일정 알림을 보낸다.
// 2분마다(band.toml 의 cron) 돌면서 회사 캘린더(spaces/<해시>/calendar/items)를 훑어, 최근 20분 안에 등록·수정됐는데
// 아직 알림이 안 간 일정(push/sent/cal-<번호> 없음)에 알림을 보낸다. 사이트에서 만든 일정은 브라우저가 바로 알림을 보내 표시가 남아 있어 건너뛰고,
// 방금(60초 안) 만든 일정은 브라우저 알림이 먼저 가도록 다음 차례로 미룬다. Site 공정표 일정(site-…)과 AI 비서 일정(ai-…)은 따로 알림이 간다.
// 보낸 사람 본인 기기도 받는다 (데스크톱 PC 와 휴대폰은 다른 기기라서).
import { db, sendCalendarPush } from './push.js';
import { whenLabel } from './agent.js';

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));

export async function watchCalendar(env, now = Date.now()) {
  if (!env.SB_CODE || !env.FIREBASE_SERVICE_ACCOUNT) return 0;
  const items = await db(env, 'spaces/' + (await sha256('spacebase:' + String(env.SB_CODE).trim())) + '/calendar/items');
  let sent = 0;
  for (const [id, e] of Object.entries(items || {})) {
    if (!e || !e.title || /^(site|ai)-/.test(id) || !/^[A-Za-z0-9_-]{1,60}$/.test(id)) continue;
    const age = now - Date.parse(e.updatedAt || '');
    if (!(age >= 60e3 && age <= 20 * 60e3) || isNaN(new Date(e.start)) || isNaN(new Date(e.end))) continue;
    const r = JSON.parse(await sendCalendarPush(env, id, e.title, whenLabel(e), e.by || '회원', '', (b) => b));
    sent += r.sent || 0;
  }
  return sent;
}
