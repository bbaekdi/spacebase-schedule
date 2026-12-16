// 회사 캘린더에 사이트 밖(데스크톱 프로그램 "회사 밴드 캘린더" 등)에서 등록한 새 일정에도 새 일정 알림을 보낸다.
// 1분마다(band.toml 의 cron) 회사 캘린더(spaces/<해시>/calendar/items)를 훑어서, 서버가 "처음 보는" 일정(push/calseen/<번호> 없음)에 알림을 보낸다.
// 일정에 적힌 시각(PC 시계)에는 기대지 않는다. 처음 도는 때는 20분보다 오래된 일정은 "예전 일정"으로 표시만 하고 알림은 안 보낸다.
// 사이트에서 만든 일정은 브라우저가 바로 알림을 보내 표시(push/sent/cal-…)가 남아 있어 두 번 안 간다. 방금(20초 안) 등록된 일정은 브라우저 알림이 먼저 가도록 다음 차례로 미룬다.
// Site 공정표 일정(site-…)과 AI 비서 일정(ai-…)은 따로 알림이 간다. 보낸 사람 본인 기기도 받는다 (데스크톱 PC 와 휴대폰은 다른 기기라서).
// 돌 때마다 push/calwatch 에 마지막 실행 시각·건수를 남기고, GET /calwatch-status 로 볼 수 있다 (개인정보 없음).
import { db, sendCalendarPush } from './push.js';
import { whenLabel } from './agent.js';

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));

export async function watchCalendar(env, now = Date.now()) {
  if (!env.SB_CODE || !env.FIREBASE_SERVICE_ACCOUNT) return 0;
  const stat = { at: now, scanned: 0, fresh: 0, sent: 0, err: '' };
  let meta = null;
  try {
    const [items, seen, m] = await Promise.all([db(env, 'spaces/' + (await sha256('spacebase:' + String(env.SB_CODE).trim())) + '/calendar/items'), db(env, 'push/calseen'), db(env, 'push/calwatch')]);
    meta = m;
    const first = !m || !m.since, mark = {};
    for (const [id, e] of Object.entries(items || {})) {
      stat.scanned++;
      if ((seen || {})[id] || !e || !e.title) continue;
      const age = now - Date.parse(e.updatedAt || '');
      if (first && !(age < 20 * 60e3)) { mark[id] = now; continue; } // 처음 도는 때: 오래된 일정은 예전 일정
      if (/^(site|ai)-/.test(id) || !/^[A-Za-z0-9_-]{1,60}$/.test(id) || isNaN(new Date(e.start)) || isNaN(new Date(e.end))) { mark[id] = now; continue; }
      if (age >= 0 && age < 20e3) continue; // 방금 등록: 다음 차례에
      mark[id] = now; stat.fresh++;
      try { stat.sent += JSON.parse(await sendCalendarPush(env, id, e.title, whenLabel(e), e.by || '회원', '', (b) => b)).sent || 0; } catch (er) { stat.err = String(er.message).slice(0, 60); }
    }
    if (Object.keys(mark).length) await db(env, 'push/calseen', 'PATCH', mark);
  } catch (er) { stat.err = String(er.message).slice(0, 60); }
  await db(env, 'push/calwatch', 'PATCH', { since: (meta && meta.since) || now, ...stat }).catch(() => {});
  return stat.sent;
}

export async function calwatchStatus(env, reply) {
  const s = (await db(env, 'push/calwatch').catch(() => null)) || {};
  return reply(JSON.stringify({ lastRun: s.at ? new Date(s.at).toISOString() : null, since: s.since ? new Date(s.since).toISOString() : null, scanned: s.scanned ?? null, newEvents: s.fresh ?? null, sent: s.sent ?? null, error: s.err || '' }), 200, 'application/json; charset=utf-8');
}
