// 알림 누르기 시험 (서비스 워커 쪽): public/sw.js 의 openFromNotification 을 가짜 환경에서 돌려 본다.
// 실행: node tools/test/sw-click.test.mjs   (브라우저·에뮬레이터 필요 없음)
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SW = fs.readFileSync(process.env.SW_FILE || path.join(path.dirname(fileURLToPath(import.meta.url)), '../../public/sw.js'), 'utf8'); // SW_FILE: 다른 버전의 sw.js 로 시험해 볼 때
const SCOPE = 'https://example.test/app/';
let fails = 0;
const log = (ok, m) => { if (!ok) fails++; console.log((ok ? '✓ ' : '✗ ') + m); };
const never = () => new Promise(() => {}); // 끝나지 않는 일 (폰에서 가끔 생김)

// 가짜 서비스 워커 환경을 만들어 sw.js 를 실행하고, 그 안의 함수를 꺼내 쓴다.
function make({ windows = [], badgeHangs = false, focusHangs = false, navigateFails = false } = {}) {
  const calls = { opened: [], navigated: [], messages: [], focused: [], saved: [] };
  const listeners = {};
  const cl = windows.map((w, i) => ({
    url: w.url, focused: !!w.focused, visibilityState: w.visible === false ? 'hidden' : 'visible', id: i,
    focus: () => { calls.focused.push(i); return focusHangs ? never() : Promise.resolve(); },
    postMessage: (m) => calls.messages.push({ i, m }),
    navigate: (u) => { calls.navigated.push({ i, u }); return navigateFails ? Promise.reject(new Error('no')) : Promise.resolve(); },
  }));
  const self = {
    registration: { scope: SCOPE, getNotifications: () => (badgeHangs ? never() : Promise.resolve([{}])), showNotification: async () => {} },
    clients: { matchAll: async () => cl, openWindow: async (u) => { calls.opened.push(u); }, claim: async () => {} },
    navigator: { setAppBadge: () => (badgeHangs ? never() : Promise.resolve()), clearAppBadge: async () => {} },
    skipWaiting: () => {},
    addEventListener: (t, f) => { listeners[t] = f; },
  };
  const caches = { open: async () => ({ put: async (k, r) => { calls.saved.push(JSON.parse(await r.text()).url); } }) };
  const ctx = vm.createContext({ self, caches, Response, URL, Promise, setTimeout, clearTimeout, console, JSON, Date });
  vm.runInContext(SW, ctx);
  // 함수가 없는 옛 sw.js 는 알림 누르기 연결(notificationclick)을 통해 돌린다
  const run = (u) => {
    let f = null; try { f = vm.runInContext('openFromNotification', ctx); } catch {}
    if (f) return f(u);
    let w = Promise.resolve(); listeners.notificationclick({ notification: { close() {}, data: { url: u } }, waitUntil: (p) => { w = p; } }); return w;
  };
  return { calls, run, listeners };
}
// 시간 안에 끝나는지 (멈추면 실패)
const within = (p, ms) => Promise.race([p.then(() => true), new Promise((r) => setTimeout(() => r(false), ms))]);

// 1) 창이 하나 열려 있음 → 그 창으로 이동 신호 + 이동
{ const t = make({ windows: [{ url: SCOPE + 'portal.html', focused: true }] });
  const done = await within(t.run('band.html#post=P1'), 12000);
  log(done, '1) 열린 창이 있으면 끝까지 처리됨');
  log(t.calls.navigated.length === 1 && t.calls.navigated[0].u === SCOPE + 'band.html#post=P1', '1) 열린 창을 그 글 주소로 옮김');
  log(t.calls.messages.length === 1 && t.calls.messages[0].m.type === 'sb-open' && t.calls.messages[0].m.url === SCOPE + 'band.html#post=P1', '1) 화면에도 "이 주소로 가" 신호를 보냄');
  log(t.calls.opened.length === 0, '1) 새 창은 열지 않음');
  log(t.calls.saved.includes(SCOPE + 'band.html#post=P1'), '1) 폰이 주소를 무시할 때를 대비해 주소를 적어 둠'); }

// 2) 열린 창 없음 → 새 창 열기
{ const t = make({ windows: [{ url: 'https://other.test/x' }] });
  await within(t.run('calendar.html#event=E1'), 12000);
  log(t.calls.opened.length === 1 && t.calls.opened[0] === SCOPE + 'calendar.html#event=E1', '2) 열린 창이 없으면 그 일정 주소로 새 창을 엶'); }

// 3) 주소가 빠진 알림 → 홈이 아니라 Band
{ const t = make({ windows: [] });
  await within(t.run(undefined), 12000);
  log(t.calls.opened[0] === SCOPE + 'band.html', '3) 주소가 없는 알림은 Band 로 엶'); }

// 4) 앱 아이콘 숫자 갱신이 끝나지 않아도 이동은 됨 (예전에는 여기서 멈춰 홈으로 열릴 수 있었음)
{ const t = make({ windows: [{ url: SCOPE + 'portal.html', focused: true }], badgeHangs: true });
  const done = await within(t.run('band.html#post=P4'), 12000);
  log(t.calls.navigated.length === 1 && t.calls.messages.length === 1, '4) 숫자 갱신이 멈춰도 그 글로 이동 신호를 보냄');
  log(done, '4) 숫자 갱신이 멈춰도 알림 처리가 끝남 (무한 대기 없음)'); }

// 5) 창 앞으로 가져오기(focus)가 끝나지 않아도 이동은 됨
{ const t = make({ windows: [{ url: SCOPE + 'portal.html', focused: true }], focusHangs: true });
  const done = await within(t.run('band.html#post=P5'), 12000);
  log(done && t.calls.navigated.length === 1 && t.calls.messages.length === 1, '5) focus 가 멈춰도 그 글로 이동'); }

// 6) 창 이동(navigate)이 거부돼도 화면에 보낸 신호는 간 상태
{ const t = make({ windows: [{ url: SCOPE + 'portal.html', focused: true }], navigateFails: true });
  const done = await within(t.run('band.html#post=P6'), 12000);
  log(done && t.calls.messages.length === 1 && t.calls.opened.length === 0, '6) 창 이동이 거부돼도 신호는 보내고 새 창은 안 열음'); }

// 7) 창이 여러 개 → 지금 보고 있는 창을 옮김
{ const t = make({ windows: [{ url: SCOPE + 'band.html', visible: false }, { url: SCOPE + 'portal.html', focused: false }, { url: SCOPE + 'calendar.html', focused: true }] });
  await within(t.run('band.html#post=P7'), 12000);
  log(t.calls.navigated.length === 1 && t.calls.navigated[0].i === 2, '7) 창이 여러 개면 지금 보고 있는 창을 옮김 (숨은 창 아님)');
  const t2 = make({ windows: [{ url: SCOPE + 'band.html', visible: false }, { url: SCOPE + 'portal.html' }] });
  await within(t2.run('band.html#post=P7'), 12000);
  log(t2.calls.navigated[0].i === 1, '7) 보고 있는 창이 없으면 화면에 보이는 창을 옮김'); }

// 8) 알림을 누르면 위 함수가 실제로 불리는가 (notificationclick 연결)
{ const t = make({ windows: [{ url: SCOPE + 'portal.html', focused: true }] });
  let closed = false, waited = null;
  t.listeners.notificationclick({ notification: { close: () => { closed = true; }, data: { url: 'band.html#post=P8' } }, waitUntil: (p) => { waited = p; } });
  log(closed && !!waited, '8) 알림을 누르면 알림을 닫고 처리를 시작함');
  await within(waited, 12000);
  log(t.calls.navigated.length === 1 && t.calls.navigated[0].u === SCOPE + 'band.html#post=P8', '8) 알림에 담긴 주소로 이동'); }

console.log(fails ? `실패 ${fails}개` : '모두 통과');
process.exit(fails ? 1 : 0);
