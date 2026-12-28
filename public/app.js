// SPACEBASE 주간 스케줄 - 화면 로직
(() => {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const WD = ['일', '월', '화', '수', '목', '금', '토'];

  let db = null;
  let me = null;
  let ws = null;
  let version = 0;
  let pending = []; // 연결이 끊긴 동안 보낸 변경
  let focusMonday = mondayOf(new Date()); // 빨간 박스(금주) 기준 월요일
  let days = [];
  let sel = null; // { r0, c0, r1, c1 } 행/열 인덱스 (프로젝트 순서, 날짜 순서)
  let dragging = false;
  let clipboard = null;
  let rowList = []; // 화면 순서대로 프로젝트 id
  const peers = {}; // 다른 사람이 선택한 칸 { id: {name, key, color} }

  // ---------- 날짜 ----------
  function mondayOf(d) {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const wd = (x.getDay() + 6) % 7; // 월=0
    x.setDate(x.getDate() - wd);
    return x;
  }
  function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function ymd(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
  function weekLabel(mon) {
    // 목요일이 속한 달 기준 주차 (엑셀 파일명 "11월3주차" 와 동일한 방식)
    const thu = addDays(mon, 3);
    const n = Math.ceil(thu.getDate() / 7);
    const sun = addDays(mon, 6);
    return `${thu.getFullYear()}년 ${thu.getMonth() + 1}월 ${n}주차  (${mon.getMonth() + 1}/${mon.getDate()} ~ ${sun.getMonth() + 1}/${sun.getDate()})`;
  }

  // ---------- 숫자 서식 ----------
  const isNum = (v) => /^-?\d+(\.\d+)?$/.test(String(v).replace(/,/g, '').trim()) && String(v).trim() !== '';
  function fmtAmount(v) {
    if (v == null || v === '') return '';
    if (!isNum(v)) return v;
    const n = Number(String(v).replace(/,/g, ''));
    return n.toLocaleString('ko-KR', { maximumFractionDigits: 2 });
  }
  function fmtArea(v) {
    if (v == null || v === '') return '';
    if (!isNum(v)) return v;
    return Number(String(v).replace(/,/g, '')).toLocaleString('ko-KR', { minimumFractionDigits: 1, maximumFractionDigits: 2 }) + ' PY';
  }

  // 일요일과 공휴일은 빨간 글자 (토요일은 검은 글자)
  function holName(d) { return (window.SB_HOLIDAYS || {})[ymd(d)] || ''; }
  function redDay(d) { return d.getDay() === 0 || !!holName(d); }

  // ---------- 연결 ----------
  // ---------- 클라우드(Firebase) 방식 ----------
  // FIREBASE_CONFIG 가 있으면 회사 서버 없이 Firebase 실시간 데이터베이스에 바로 저장한다.
  // 회사 비밀번호의 해시(64자리)가 저장 위치가 되므로, 비밀번호를 아는 사람만 같은 스케줄표를 본다.
  const CLOUD = !!(window.FIREBASE_CONFIG && window.FIREBASE_CONFIG.apiKey);
  const clientId = uid('c');
  let fbData = null; // spaces/<key>/data
  let fbSpace = null; // spaces/<key>
  const ARRAY_KEYS = ['groups', 'projects', 'categories', 'teams', 'mteams', 'members', 'ranks'];
  function getCred() { try { const c = JSON.parse(localStorage.getItem('sb_cred') || 'null'); return c && c.code && c.name ? c : null; } catch { return null; } }
  function setCred(c) { try { localStorage.setItem('sb_cred', JSON.stringify(c)); } catch {} }
  async function sha256hex(s) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  function toArr(v) { if (!v) return []; if (Array.isArray(v)) return v.filter((x) => x != null); return Object.keys(v).sort((a, b) => a - b).map((k) => v[k]).filter((x) => x != null); }
  function fromFb(v) {
    const d = Object.assign({}, v || {});
    ARRAY_KEYS.forEach((k) => (d[k] = toArr(d[k])));
    d.teams = [d.teams[0] || '', d.teams[1] || ''];
    d.cells = d.cells || {};
    d.memo = Object.assign({ left: '', right: '', notice: '', etc: '' }, d.memo || {});
    d.memo.items = d.memo.items || {};
    d.title = d.title || 'SPACEBASE SCHEDULE';
    return d;
  }
  function toFb(d) {
    const x = JSON.parse(JSON.stringify(d));
    delete x.version; delete x.updatedAt; delete x.updatedBy;
    return x;
  }
  let renderQueued = false;
  function scheduleRender() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(() => { renderQueued = false; if (db) renderAll(); });
  }
  function showGate(msg) {
    $('#gate').classList.remove('hidden');
    $('#gateErr').textContent = msg || '';
    const c = getCred();
    if (c) { $('#gateName').value = c.name; if (!$('#gateCode').value) $('#gateCode').value = c.code; }
    setTimeout(() => ($('#gateCode').value ? $('#gateName') : $('#gateCode')).focus(), 50);
  }
  $('#gateForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const code = $('#gateCode').value.trim(), name = $('#gateName').value.trim().slice(0, 20);
    if (code.length < 4) { $('#gateErr').textContent = '회사 비밀번호는 4자 이상이어야 해요.'; return; }
    if (!name) { $('#gateErr').textContent = '이름을 입력해 주세요.'; return; }
    setCred({ code, name });
    $('#gate').classList.add('hidden');
    if (fbData) return location.reload(); // 이미 연결된 상태에서 이름/비밀번호를 바꾼 경우
    connectCloud();
  });
  // 웹사이트에서 구글 로그인(auth.js)을 켜면 회원만 들어온다. 데스크톱 앱(file:)은 예전처럼 회사 비밀번호.
  const GOOGLE = () => !!(window.SBAuth && SBAuth.enabled());
  async function connectCloud() {
    let cred = null, key, auth = null;
    if (GOOGLE()) {
      auth = await SBAuth.start();
      key = auth.spaceKey;
    } else {
      cred = getCred();
      if (!cred) return showGate();
    }
    if (!firebase.apps.length) firebase.initializeApp(window.FIREBASE_CONFIG);
    const fdb = firebase.database();
    if (!auth) key = await sha256hex('spacebase:' + cred.code);
    fbSpace = fdb.ref('spaces/' + key);
    fbData = fbSpace.child('data');
    me = auth ? { id: 'u:' + auth.uid, name: auth.name } : { id: 'n:' + cred.name, name: cred.name };
    $('#me').textContent = me.name + ' 님';
    $('#logoutLink').textContent = auth ? '로그아웃' : '이름 바꾸기';
    fdb.ref('.info/connected').on('value', (s) => setStatus(s.val() ? '실시간 연결됨' : '연결 끊김 · 다시 연결 중…', s.val() ? 'ok' : 'bad'));
    let snap;
    try { snap = await fbData.once('value'); } catch (e) { setStatus('연결 실패', 'bad'); showGate('저장소에 연결하지 못했어요. 인터넷 연결을 확인해 주세요. (' + e.message + ')'); return; }
    if (!snap.exists() && auth) { setStatus('연결 실패', 'bad'); toast('주간 스케줄을 찾지 못했어요. 관리자에게 알려 주세요.'); return; }
    if (!snap.exists()) {
      // 처음 쓰는 회사 비밀번호: 이 PC에 예전(회사 PC 서버) 데이터가 있으면 그것으로, 없으면 빈 양식으로 시작
      let legacy = null;
      try { legacy = window.sbDesktop && window.sbDesktop.readLegacyData ? await window.sbDesktop.readLegacyData() : null; } catch {}
      const ok = legacy || confirm('이 회사 비밀번호로 된 스케줄표가 아직 없어요.\n새 스케줄표를 만들까요?\n\n(비밀번호를 잘못 입력했다면 "취소"를 누르세요)');
      if (!ok) { localStorage.removeItem('sb_cred'); return showGate('회사 비밀번호를 다시 확인해 주세요.'); }
      await fbData.transaction((cur) => cur || toFb(legacy || window.SB_DEFAULT_DB));
      if (legacy) toast('이 PC에 있던 기존 스케줄을 옮겼어요.');
    }
    fbData.on('value', (s) => { db = fromFb(s.val()); scheduleRender(); });
    // 접속 중인 사람과 선택한 칸 표시
    const pres = fbSpace.child('presence/' + clientId);
    pres.onDisconnect().remove();
    pres.set({ id: me.id, name: me.name, key: null });
    fdb.ref('.info/connected').on('value', (s) => { if (s.val()) { pres.onDisconnect().remove(); pres.set({ id: me.id, name: me.name, key: lastCursor || null }); } });
    fbSpace.child('presence').on('value', (s) => {
      const all = s.val() || {};
      const users = new Map();
      for (const k in peers) delete peers[k];
      for (const [cid, p] of Object.entries(all)) {
        if (!p || !p.name) continue;
        users.set(p.id, { id: p.id, name: p.name, img: '' });
        if (cid !== clientId && p.key) peers[cid] = { name: p.name, key: p.key, color: colorFor(p.id) };
      }
      renderPeople([...users.values()]);
    });
  }
  function cloudWrite(before, after) {
    const up = {};
    for (const k of ['title', ...ARRAY_KEYS]) {
      if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) up[k] = after[k] == null ? null : JSON.parse(JSON.stringify(after[k]));
    }
    // 메모는 칸별로 저장 (한 칸을 고칠 때 다른 사람이 쓴 다른 칸 내용을 덮어쓰지 않게)
    const mb = before.memo || {}, ma = after.memo || {};
    for (const k of new Set([...Object.keys(mb), ...Object.keys(ma)])) {
      if (k === 'items') continue; // 항목은 아래에서 하나씩
      if ((mb[k] || '') !== (ma[k] || '')) up['memo/' + k] = ma[k] || '';
    }
    // 공무업무·주간업무 리스트 항목은 항목 하나씩 저장 (다른 사람이 쓴 항목을 덮어쓰지 않게)
    for (const l of ['work', 'week', 'etc', 'ax']) {
      const ib = (mb.items || {})[l] || {}, ia = (ma.items || {})[l] || {};
      for (const id of new Set([...Object.keys(ib), ...Object.keys(ia)])) {
        if (JSON.stringify(ib[id]) !== JSON.stringify(ia[id])) up['memo/items/' + l + '/' + id] = ia[id] || null;
      }
    }
    const keys = new Set([...Object.keys(before.cells || {}), ...Object.keys(after.cells || {})]);
    for (const k of keys) {
      const a = (before.cells || {})[k], b = (after.cells || {})[k];
      if (JSON.stringify(a) !== JSON.stringify(b)) up['cells/' + k] = b || null;
    }
    if (Object.keys(up).length) fbData.update(up).catch((e) => toast('저장 실패: ' + e.message));
  }
  function downloadBackup() {
    const blob = new Blob([JSON.stringify(db, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    const d = new Date();
    a.download = `SPACEBASE-스케줄-백업-${ymd(d)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function connect() {
    if (CLOUD) {
      $('#backupLink').addEventListener('click', (e) => { e.preventDefault(); if (db) downloadBackup(); });
      $('#logoutLink').addEventListener('click', (e) => {
        e.preventDefault();
        if (GOOGLE()) { if (confirm('이 기기에서 로그아웃할까요?')) SBAuth.signOut(); return; }
        const c = getCred(); if (!c) return;
        $('#gateCode').value = c.code;
        showGate();
      });
      return connectCloud();
    }
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}/ws`);
    ws.onopen = () => setStatus('실시간 연결됨', 'ok');
    ws.onclose = () => { setStatus('연결 끊김 · 다시 연결 중…', 'bad'); setTimeout(connect, 1500); };
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (msg.t === 'init') {
        db = msg.db; me = msg.me; version = db.version;
        // 끊긴 동안의 변경을 다시 적용하고 전송
        const q = pending; pending = [];
        q.forEach((op) => rawSend(op));
        $('#me').textContent = me.name + ' 님';
        if (me.id.startsWith('dev:')) $('#logoutLink').textContent = '이름 바꾸기';
        renderAll();
      } else if (msg.t === 'op') {
        if (msg.version !== version + 1) { ws.send(JSON.stringify({ t: 'sync' })); return; }
        version = msg.version;
        Ops.applyOp(db, msg.op);
        renderFor(msg.op);
        if (msg.by) setStatus(`${msg.by} 님이 수정함`, 'ok');
      } else if (msg.t === 'ack') {
        version = msg.version;
      } else if (msg.t === 'presence') {
        renderPeople(msg.users);
      } else if (msg.t === 'cursor') {
        if (msg.id === (me && me.id)) return;
        if (msg.key) peers[msg.id] = { name: msg.name, key: msg.key, color: colorFor(msg.id) };
        else delete peers[msg.id];
        renderPeers();
      }
    };
  }
  // ---------- 되돌리기 (Ctrl+Z / Ctrl+Y) ----------
  let undoStack = [];
  let redoStack = [];
  function send(op) { // 사용자가 한 변경: 되돌리기 기록을 남긴다
    const inv = invert(db, op);
    rawSend(op);
    if (inv) { undoStack.push(inv); if (undoStack.length > 300) undoStack.shift(); redoStack = []; }
  }
  function undo() {
    const inv = undoStack.pop();
    if (!inv) { toast('더 되돌릴 내용이 없습니다.'); return; }
    const back = invert(db, inv);
    rawSend(inv);
    if (back) redoStack.push(back);
    renderAll(); toast('되돌렸습니다 (Ctrl+Y: 다시 실행)');
  }
  function redo() {
    const op = redoStack.pop();
    if (!op) return;
    const inv = invert(db, op);
    rawSend(op);
    if (inv) undoStack.push(inv);
    renderAll();
  }
  // op 를 적용하기 직전 상태(d)를 보고, 원래대로 돌리는 op 를 만든다
  function invert(d, op) {
    const clone = (x) => JSON.parse(JSON.stringify(x));
    switch (op.k) {
      case 'cell': { const p = d.cells[op.pid + '|' + op.date] || {}; return { k: 'cell', pid: op.pid, date: op.date, t: p.t || '', c: p.c || '' }; }
      case 'cells': return { k: 'batch', ops: op.list.map((it) => { const p = d.cells[it.pid + '|' + it.date] || {}; return { k: 'cell', pid: it.pid, date: it.date, t: p.t || '', c: p.c || '' }; }) };
      case 'batch': {
        const tmp = clone(d); const out = [];
        for (const sub of op.ops) { const iv = invert(tmp, sub); if (iv) out.unshift(iv); Ops.applyOp(tmp, sub); }
        const flat = []; out.forEach((x) => (x.k === 'batch' ? flat.push(...x.ops) : flat.push(x)));
        return { k: 'batch', ops: flat };
      }
      case 'proj': { const p = d.projects.find((x) => x.id === op.id); return p ? { k: 'proj', id: op.id, field: op.field, value: p[op.field] || '' } : null; }
      case 'addProj': return { k: 'delProj', id: op.project.id };
      case 'delProj': {
        const i = d.projects.findIndex((x) => x.id === op.id); if (i < 0) return null;
        const p = d.projects[i];
        const prev = d.projects[i - 1], next = d.projects[i + 1];
        const add = { k: 'addProj', project: clone(p) };
        if (prev && prev.groupId === p.groupId) add.after = prev.id; else if (next && next.groupId === p.groupId) add.before = next.id;
        const ops = [add];
        Object.keys(d.cells).forEach((k) => { if (k.startsWith(op.id + '|')) { const c = d.cells[k]; ops.push({ k: 'cell', pid: op.id, date: k.split('|')[1], t: c.t || '', c: c.c || '' }); } });
        return { k: 'batch', ops };
      }
      case 'moveProj': { const tmp = clone(d); return Ops.applyOp(tmp, op) ? { k: 'moveProj', id: op.id, dir: -op.dir } : null; }
      case 'addGroup': return { k: 'delGroup', id: op.id };
      case 'renameGroup': { const g = d.groups.find((x) => x.id === op.id); return g ? { k: 'renameGroup', id: op.id, name: g.name } : null; }
      case 'delGroup': { const i = d.groups.findIndex((x) => x.id === op.id); return i < 0 ? null : { k: 'addGroup', id: op.id, name: d.groups[i].name, index: i, shade: d.groups[i].shade }; }
      case 'groupShade': { const g = d.groups.find((x) => x.id === op.id); return g ? { k: 'groupShade', id: op.id, value: !!g.shade } : null; }
      case 'moveGroup': { const tmp = clone(d); return Ops.applyOp(tmp, op) ? { k: 'moveGroup', id: op.id, dir: -op.dir } : null; }
      case 'memo': return { k: 'memo', key: op.key, value: (d.memo || {})[op.key] || '' };
      case 'memoItem': { const cur = (((d.memo || {}).items || {})[op.list] || {})[op.id]; return { k: 'memoItem', list: op.list, id: op.id, item: cur ? clone(cur) : null }; }
      case 'team': return { k: 'team', idx: op.idx, value: (d.teams || [])[op.idx] || '' };
      case 'ranks': return { k: 'ranks', list: clone(d.ranks || []) };
      case 'mteamAdd': return { k: 'mteamDel', id: op.team.id };
      case 'mteamSet': { const t = (d.mteams || []).find((x) => x.id === op.id); return t ? { k: 'mteamSet', id: op.id, value: t.name } : null; }
      case 'mteamDel': {
        const i = (d.mteams || []).findIndex((x) => x.id === op.id);
        if (i < 0) return null;
        const ops = [{ k: 'mteamAdd', team: clone(d.mteams[i]), index: i }];
        (d.members || []).forEach((m, mi) => { if (m.teamId === op.id) ops.push({ k: 'memberAdd', member: clone(m), index: mi }); });
        return { k: 'batch', ops };
      }
      case 'memberAdd': return { k: 'memberDel', id: op.member.id };
      case 'memberSet': { const m = (d.members || []).find((x) => x.id === op.id); return m ? { k: 'memberSet', id: op.id, field: op.field, value: m[op.field] || '' } : null; }
      case 'memberDel': { const i = (d.members || []).findIndex((x) => x.id === op.id); return i < 0 ? null : { k: 'memberAdd', member: clone(d.members[i]), index: i }; }
      case 'memberMove': return { k: 'memberMove', id: op.id, dir: op.dir < 0 ? 1 : -1 };
    }
    return null;
  }
  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    const tag = document.activeElement && document.activeElement.tagName;
    const k = e.key.toLowerCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      // 입력 중(글자를 고친 상태)이면 글자 단위 되돌리기. 칸을 눌러 입력창만 열린 상태면 표 되돌리기
      const el = document.activeElement;
      if (!(k === 'z' || k === 'y') || (tag !== 'SELECT' && el.value !== el._orig)) return;
      e.preventDefault(); closePop(); if (el.blur) el.blur();
      if (k === 'z' && !e.shiftKey) undo(); else redo();
      return;
    }
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); closePop(); undo(); }
    else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); closePop(); redo(); }
  }, true);

  function rawSend(op) {
    if (CLOUD) {
      const before = JSON.parse(JSON.stringify(db));
      Ops.applyOp(db, op); // 내 화면에 먼저 반영
      cloudWrite(before, db);
      return;
    }
    Ops.applyOp(db, op); // 내 화면에 먼저 반영
    if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'op', op, id: uid('o') }));
    else pending.push(op);
  }
  function sendRemote(op) { // 이미 로컬에 반영된 경우
    if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'op', op, id: uid('o') }));
    else pending.push(op);
  }
  function setStatus(t, cls) { const s = $('#status'); s.textContent = t; s.className = 'status ' + (cls || ''); }
  function colorFor(id) {
    let h = 0; for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return `hsl(${h % 360} 65% 42%)`;
  }
  function renderPeople(users) {
    $('#people').innerHTML = users.map((u) => `<span title="${esc(u.name)}" style="background-color:${colorFor(u.id)};${u.img ? `background-image:url('${esc(u.img)}')` : ''}">${u.img ? '' : esc(u.name.slice(-2))}</span>`).join('');
    const ids = new Set(users.map((u) => u.id));
    Object.keys(peers).forEach((k) => { if (!ids.has(k)) delete peers[k]; });
    renderPeers();
  }
  let lastCursor = null;
  function sendCursor() {
    const key = sel ? `${rowList[sel.r0]}|${days[sel.c0] && ymd(days[sel.c0])}` : null;
    if (key === lastCursor) return;
    lastCursor = key;
    if (CLOUD) { if (fbSpace) fbSpace.child('presence/' + clientId + '/key').set(key || null); return; }
    if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'cursor', key }));
  }

  // ---------- 그리기 ----------
  function renderAll() {
    renderSheet();
    renderMemo();
    renderMembers();
    renderLegend();
    $('#title').textContent = db.title || 'SPACEBASE SCHEDULE';
  }
  function renderFor(op) {
    if (['memo', 'memoItem', 'memoMigrate', 'memoMigrateEtc'].includes(op.k)) renderMemo();
    else if (op.k === 'team') renderMemo();
    else if (/^(member|mteam|ranks|initMembers)/.test(op.k)) renderMembers();
    else if (op.k === 'cat' || op.k === 'delCat') { renderLegend(); renderSheet(); }
    else if (op.k === 'batch') renderAll();
    else renderSheet();
  }

  function catOf(id) { return db.categories.find((c) => c.id === id); }
  function textColor(hex) {
    const n = parseInt(hex.slice(1), 16);
    const r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.65 ? '#fff' : '#000';
  }

  const measureCtx = document.createElement('canvas').getContext('2d');
  const SCREEN_TXT = 12.67; // 화면 날짜칸 글씨 크기(px) = 9pt (칸은 53px 로 키운 그대로)
  function textWidth(t) {
    measureCtx.font = `12px ${getComputedStyle(document.body).fontFamily}`;
    return measureCtx.measureText(t).width + 4;
  }

  const SHADE = '#D9D9D9';
  // 공사기간 글자(예: 12.05-1.22, 10/26-12/7, 27.01.02-)를 날짜 범위로 읽는다. 못 읽으면 null.
  // 연도가 없으면 지금 보고 있는 날짜에 가장 가까운 해로 정하고, 끝 날짜가 시작보다 앞이면 다음 해로 본다.
  function periodRange(text, ref) {
    const s = String(text || '').trim();
    if (!s) return null;
    const parts = s.split(/\s*[-~∼–]\s*/);
    if (parts.length !== 2) return null;
    const one = (t) => {
      if (!t) return { none: true };
      const m = t.match(/^(?:(\d{2}|\d{4})[./])?(\d{1,2})[./](\d{1,2})(?!\d)/);
      if (!m) return null;
      const mo = +m[2], da = +m[3];
      if (mo < 1 || mo > 12 || da < 1 || da > 31) return null;
      return { y: m[1] ? (m[1].length === 2 ? 2000 + +m[1] : +m[1]) : null, mo, da };
    };
    const a = one(parts[0]), b = one(parts[1]);
    if (!a || !b || (a.none && b.none)) return null;
    const mk = (y, x) => new Date(y, x.mo - 1, x.da);
    const md = (x) => x.mo * 100 + x.da;
    let best = null;
    const ry = ref.getFullYear();
    for (const y of [ry - 1, ry, ry + 1]) {
      let st = null, en = null;
      if (!a.none) st = mk(a.y || y, a);
      if (!b.none) {
        let ey = b.y || (a.none ? y : st.getFullYear() + (md(b) < md(a) ? 1 : 0));
        en = mk(ey, b);
      }
      const dist = st && ref < st ? st - ref : en && ref > en ? ref - en : 0;
      const near = Math.abs(ref - (st || en)); // 같은 거리면 시작(또는 끝) 날짜가 가까운 해
      if (!best || dist < best.dist || (dist === best.dist && near < best.near)) best = { st, en, dist, near };
      if ((a.none || a.y) && (b.none || b.y)) break; // 연도가 다 적혀 있으면 한 번만
    }
    return { st: best.st, en: best.en };
  }
  // 달력으로 고른 공사기간은 "2026.12.05-2027.01.22" (끝 없으면 "2026.12.05-") 로 저장하고, 화면에는 "12.05-01.22" 로 보인다.
  const PERIOD_RE = /^(\d{4})\.(\d{2})\.(\d{2})-(?:(\d{4})\.(\d{2})\.(\d{2}))?$/;
  function isPeriodDates(v) { return PERIOD_RE.test(String(v || '').trim()); }
  function fmtPeriod(v) {
    const m = String(v || '').trim().match(PERIOD_RE);
    if (!m) return v || '';
    const thisY = new Date().getFullYear();
    const a = (+m[1] !== thisY ? m[1].slice(2) + '.' : '') + m[2] + '.' + m[3];
    if (!m[4]) return a + '-';
    const wraps = m[5] + m[6] < m[2] + m[3]; // 끝 날짜가 시작보다 앞이면 다음 해인 게 보임
    const showY = +m[4] !== +m[1] && !(wraps && +m[4] === +m[1] + 1);
    return a + '-' + (showY ? m[4].slice(2) + '.' : '') + m[5] + '.' + m[6];
  }
  const isoDot = (d) => ymd(d).replace(/-/g, '.');
  // A/S·부분 구분은 공사기간 칸에 진행업무를 글자로 바로 쓴다 (달력 없음)
  function periodAsText(p) {
    const g = p && db.groups.find((x) => x.id === p.groupId);
    return !!g && /A\s*\/?\s*S|부분/i.test(g.name || '');
  }
  let shadeMigrated = false;
  function migrateShade() {
    // 처음 한 번: 'PROJECT' 구분은 날짜칸 기본 회색 (엑셀처럼). 이후엔 오른쪽 클릭으로 끄고 켤 수 있다
    if (shadeMigrated || !db.groups) return;
    shadeMigrated = true;
    const ops = db.groups.filter((g) => g.shade == null && /^project$/i.test((g.name || '').trim())).map((g) => ({ k: 'groupShade', id: g.id, value: true }));
    if (ops.length) rawSend(ops.length === 1 ? ops[0] : { k: 'batch', ops });
  }
  function renderSheet() {
    migrateShade();
    // 포커스 중인 입력칸 보존
    const ae = document.activeElement;
    const keep = ae && ae.dataset && ae.dataset.key ? { key: ae.dataset.key, val: ae.value, typed: ae.value !== ae._orig, orig: ae._orig, s: ae.selectionStart, e: ae.selectionEnd } : null;

    days = Array.from({ length: 21 }, (_, i) => addDays(focusMonday, i - 7));
    $('#weekLabel').textContent = weekLabel(focusMonday);

    // 인쇄할 때는 엑셀 원본(A4 가로 1장)과 같은 칸 비율로 좁혀서 글씨가 작아지지 않게 한다
    const printing = document.body.classList.contains('printing');
    const K = printing ? printK : 1; // 인쇄: 종이가 옆으로 남으면 칸 너비를 이만큼 넓혀 종이를 꽉 채움 (fitPrint 가 정함)
    const phone = !printing && document.body.classList.contains('phone'); // 휴대폰: 이번 주(빨간 점선) 날짜 열만, 면적·금액·기간·NOTE 칸은 숨김
    const dayW = printing ? Math.round(34 * K) : phone ? 40 : 56; // 화면: 글씨 0.5pt 키운 만큼(약 5%) 칸도 키움
    const cols = printing ? [68, 50, 156, 71, 70, 124, 54, 57].map((x) => Math.round(x * K)) : phone ? [70, 70, 130, 88, 102, 186, 70, 70] : [88, 70, 188, 88, 102, 186, 70, 70];
    const hideL = phone ? [3, 4, 5] : [];
    const noteW = printing ? Math.round(80 * K) : phone ? 0 : 132;
    const leftW = cols.reduce((a, b, i) => a + (hideL.includes(i) ? 0 : b), 0);
    const viewW = leftW + 7 * dayW; // 휴대폰: 눈에 보이는 창 = 왼쪽 열(고정) + 한 주(7일)
    const tableW = leftW + days.length * dayW + noteW;
    $('#sheet').style.width = tableW + 'px'; // 표가 화면에 맞춰 줄어들지 않게 고정
    $('#sheet').style.minWidth = tableW + 'px'; $('#sheet').style.maxWidth = 'none'; // (사파리가 표를 화면 폭으로 눌러 줄이지 못하게)
    $('#sheetTitle').style.width = (phone ? viewW : tableW) + 'px'; // 제목은 표 가운데에
    $('#pageFoot').style.width = (phone ? viewW : tableW) + 'px';
    $('#sheetWrap').style.width = phone ? viewW + 'px' : ''; $('#sheetWrap').style.maxWidth = phone ? 'none' : '';
    const stkL = [0, 70, 140, 270, 340]; // 휴대폰: 고정할 왼쪽 5열(구분·종류·PROJECT·설계·공사)의 왼쪽 위치
    const sl = (n) => (phone ? ` style="left:${stkL[n]}px"` : ''), sc = phone ? ' stk' : '';
    // 휴대폰(특히 아이폰 사파리)은 표 칸을 'collapse' 로 숨기는 걸 못 알아듣기 때문에, 숨길 칸은 아예 만들지 않는다 (날짜 칸의 번호 data-c 는 그대로)
    const dayOn = () => true, dvis = days.map((d, i) => i).filter(dayOn);
    let h = '<colgroup>' + cols.map((w, i) => (hideL.includes(i) ? '' : `<col style="width:${w}px">`)).join('') + dvis.map(() => `<col style="width:${dayW}px">`).join('') + (phone ? '' : `<col style="width:${noteW}px">`) + '</colgroup>';

    // 헤더 3줄
    const months = [];
    dvis.map((i) => days[i]).forEach((d) => {
      const m = d.getMonth() + 1;
      if (months.length && months[months.length - 1].m === m) months[months.length - 1].n++;
      else months.push({ m, n: 1 });
    });
    h += '<thead><tr class="head-1">';
    h += `<th rowspan="3" colspan="2" class="${sc}"${sl(0)}>구&nbsp;&nbsp;&nbsp;분</th><th rowspan="3" class="${sc}"${sl(2)}>PROJECT</th>` + (phone ? '' : '<th rowspan="3">면적<br>(py)</th><th rowspan="3">공사금액<br>(천원)</th><th rowspan="3">공사기간/진행업무<br>(예정)</th>') + `<th colspan="2" class="${sc}"${sl(3)}>담 당 자</th>`;
    h += months.map((x) => `<th class="month" colspan="${x.n}">${x.m}월</th>`).join('');
    h += (phone ? '' : '<th class="note-h">NOTE</th>') + `</tr><tr><th class="${sc}"${sl(3)}>설계</th><th class="${sc}"${sl(4)}>공사</th>`;
    h += dvis.map((i) => days[i]).map((d) => `<th class="day${redDay(d) ? ' red' : ''}"${holName(d) ? ` title="${holName(d)}"` : ''}>${d.getDate()}</th>`).join('');
    h += (phone ? '' : '<th class="note-h"></th>') + `</tr><tr><th class="${sc}"${sl(3)}>M/S</th><th class="${sc}"${sl(4)}>M/S</th>`;
    h += dvis.map((i) => days[i]).map((d) => `<th class="day${redDay(d) ? ' red' : ''}"${holName(d) ? ` title="${holName(d)}"` : ''}>${WD[d.getDay()]}</th>`).join('');
    h += phone ? '' : '<th class="note-h"></th>';
    h += '</tr></thead><tbody>';
    const nVis = phone ? 5 + dvis.length : 8 + days.length;
    const spacer = `<tr class="spacer"><td colspan="${nVis}"></td>${phone ? '' : '<td class="keep"></td>'}</tr>`;
    h += spacer;

    rowList = [];
    const dateKeys = days.map(ymd);
    db.groups.forEach((g, gi) => {
      const ps = db.projects.filter((p) => p.groupId === g.id);
      if (!ps.length) {
        h += `<tr data-group="${g.id}" class="empty-group"><td class="g" colspan="2"><input class="cell" data-key="g|${g.id}" value="${esc(g.name)}"></td><td colspan="${nVis - 2}" style="color:#888;font-size:12px;text-align:left;padding-left:8px">비어 있는 구분입니다. 오른쪽 클릭 또는 왼쪽 ＋ 로 행을 추가하세요.</td>${phone ? '' : '<td class="note"></td>'}</tr>`;
      }
      ps.forEach((p, i) => {
        const r = rowList.length;
        rowList.push(p.id);
        const edge = (i === 0 ? ' gfirst' : '') + (i === ps.length - 1 ? ' glast' : '');
        h += `<tr data-pid="${p.id}" data-r="${r}" class="prow${edge}">`;
        if (i === 0) h += `<td class="g${sc}"${sl(0)} rowspan="${ps.length}" data-group="${g.id}"><input class="cell" data-key="g|${g.id}" value="${esc(g.name)}"></td>`;
        h += `<td class="info${sc}"${sl(1)}>${inp(p, 'type')}</td>`;
        h += `<td class="info${sc}"${sl(2)}>${inp(p, 'name', 'left')}</td>`;
        if (!phone) h += `<td class="info">${inp(p, 'area')}</td><td class="info">${inp(p, 'amount', 'right')}</td><td class="info">${inp(p, 'period')}</td>`;
        h += `<td class="info${sc}"${sl(3)}>${inp(p, 'design')}</td>`;
        h += `<td class="info${sc}"${sl(4)}>${inp(p, 'build')}</td>`;
        // 칸 텍스트가 옆 빈칸으로 넘쳐 보이게 (엑셀처럼)
        const cells = dateKeys.map((k) => db.cells[p.id + '|' + k] || {});
        // 회색 구분이라도 공사기간이 적혀 있으면 그 기간의 날짜칸만 회색
        const range = g.shade ? periodRange(p.period, days[Math.floor(days.length / 2)]) : null;
        cells.forEach((cell, c) => {
          if (!dayOn(c)) return;
          const d = days[c];
          const we = d.getDay() === 0 || d.getDay() === 6 || !!holName(d);
          const cat = cell.c && catOf(cell.c);
          // 회색 구분(PROJECT 등): 색을 안 칠한 칸도 기본 회색 (새 행·새 날짜도 자동)
          let style = cat ? `background:${cat.color}` : (g.shade && (!range || ((!range.st || d >= range.st) && (!range.en || d <= range.en))) ? `background:${SHADE}` : '');
          let inner = '';
          if (cell.t) {
            let L = 0, R = 0;
            for (let j = c - 1; j >= 0 && !cells[j].t; j--) L++;
            for (let j = c + 1; j < cells.length && !cells[j].t; j++) R++;
            const tw = textWidth(cell.t);
            const need = Math.max(1, Math.ceil(tw * (printing ? 10.7 : SCREEN_TXT) / 12 / dayW));
            // 글자는 항상 자기 칸에서 시작한다. 앞(왼쪽) 날짜 칸으로는 넘치지 않고, 오른쪽 빈칸으로만 넘친다.
            // 오른쪽에 자리가 모자라면 글자를 조금 작게 해서 자기 칸 안에 맞춘다.
            let left = 0, width, cls = '', fs = '';
            if (need === 1) width = dayW;
            else {
              width = (Math.min(need - 1, R) + 1) * dayW; cls = 'l';
              const base = printing ? 10.7 : SCREEN_TXT, twb = tw * base / 12; // tw 는 12px 기준
              if (twb > width) fs = `font-size:${Math.max(7, base * (width - 2) / twb).toFixed(1)}px;`;
            }
            const fits = need === 1;
            const color = '#000'; // 칸 색과 상관없이 글자는 검은색 (엑셀과 같게)
            inner = `<span class="txt ${cls}" style="left:${left - 1}px;width:${width + 1}px;color:${color};${fs}"><i>${esc(cell.t)}</i></span>`; // 글자 부분을 누르면 그 글자가 있는 칸이 선택됨
          }
          h += `<td class="d${we ? ' we' : ''}" data-r="${r}" data-c="${c}" style="${style}" title="${esc(cell.t || '')}${cat ? (cell.t ? ' · ' : '') + esc(cat.name) : ''}">${inner}</td>`;
        });
        if (!phone) h += `<td class="note">${inp(p, 'note')}</td>`;
        h += '</tr>';
      });
      h += spacer;
    });
    h += '</tbody>';
    $('#sheet').innerHTML = h;

    if (keep) {
      const el = document.querySelector(`[data-key="${CSS.escape(keep.key)}"]`);
      if (el) {
        // 고치던 중이면 그 글자를 유지, 그냥 커서만 있던 칸이면 다른 사람이 바꾼 최신 값을 보여 준다
        if (keep.typed) el.value = keep.val;
        el.focus(); el._orig = keep.typed ? keep.orig : el.value;
        try { el.setSelectionRange(keep.s, keep.e); } catch {}
      }
    }
    if (phone) { // 휴대폰: 이번 주 날짜가 처음에 보이게 (주를 바꾸면 다시 이번 주로, 같은 주에서 다시 그릴 때는 보던 자리 유지)
      const wk = String(focusMonday), w = $('#sheetWrap');
      if (w.dataset.wk !== wk) { w.dataset.wk = wk; phoneScroll = 7 * dayW; }
      applyPhoneScroll();
    }
    if (sel) clampSel();
    paintSel();
    renderPeers();
    fitScreen();
    placeThisWeekBox();
  }

  // 화면: 창 너비(100%)에 표 전체(NOTE 칸까지)가 다 보이게 화면 내용만 같이 줄인다. 인쇄할 때는 쓰지 않음.
  // 구성원 칸 너비: 글자 수만큼 직접 정한다. (CSS field-sizing 은 새 아이폰에서만 되고 예전 아이폰에서는 칸이 넓게 벌어졌음)
  const APP_VER = '1.0.100'; // package.json 의 version 과 같게 (tools/check.sh 가 확인) — 화면 위쪽에 작게 보여 줘서 폰에 새 화면이 왔는지 알 수 있게
  { const v = document.getElementById('appVer'); if (v) v.textContent = 'v' + APP_VER; }
  const emW = (v, min) => { let w = 0; for (const ch of String(v || '')) w += ch.charCodeAt(0) < 128 ? 0.62 : 1.08; return Math.max(min, +(w + 0.5).toFixed(2)); };
  document.addEventListener('input', (e) => {
    const t = e.target, c = t.classList; if (!c) return;
    if (c.contains('m-abbr')) t.style.width = emW(t.value, 1.4) + 'em'; else if (c.contains('m-name') || c.contains('mt-name')) t.style.width = emW(t.value, 3) + 'em';
  });
  const rankW = (v) => +(emW(v || "직급", 1.6) + 1.7).toFixed(2); // 선택 칸 너비도 글자에 맞춤 (안 그러면 가장 긴 항목 '직급 목록 편집…' 폭으로 넓어짐)
  document.addEventListener('change', (e) => { const t = e.target; if (t.classList && t.classList.contains('m-rank') && t.value !== '__edit') t.style.width = rankW(t.value) + 'em'; });
  let screenZoom = 1;
  let phoneScroll = 0; // 휴대폰: 날짜 칸이 밀려 있는 자리 (다시 그리거나 크기가 바뀌어도 유지)
  const applyPhoneScroll = () => { const w = $('#sheetWrap'); if (w && document.body.classList.contains('phone') && Math.abs(w.scrollLeft - phoneScroll) > 1) w.scrollLeft = phoneScroll; };
  { const w = $('#sheetWrap'); if (w) w.addEventListener('scroll', () => { if (document.body.classList.contains('phone')) { phoneScroll = w.scrollLeft; placeThisWeekBox(); } }, { passive: true }); }
  // 휴대폰: 화면 맞춤은 CSS zoom 대신 transform(scale) 로 한다. zoom 은 기종·아이폰 버전마다 글씨 크기와 선 굵기가 다르게 나왔음.
  // 겉 상자(#phoneBox)가 줄어든 높이를 차지하고, 페이지는 표 너비 그대로 그려진 뒤 통째로 줄어든다.
  function phoneUnbox() {
    const pb = $('#phoneBox'), page = $('.page');
    if (pb) { pb.parentNode.insertBefore(page, pb); pb.remove(); }
    ['transform', 'transformOrigin', 'width', 'maxWidth', 'boxSizing'].forEach((k) => (page.style[k] = ''));
  }
  const syncPhoneBox = () => { const pb = $('#phoneBox'); if (pb && screenZoom) pb.style.height = Math.ceil($('.page').offsetHeight * screenZoom) + 'px'; };
  if (window.ResizeObserver) new ResizeObserver(syncPhoneBox).observe($('.page'));
  function fitScreen() {
    const page = $('.page');
    if (document.body.classList.contains('printing')) { phoneUnbox(); page.style.zoom = ''; screenZoom = 1; page.style.removeProperty('--tw'); return; }
    page.style.zoom = '';
    const phoneNow = document.body.classList.contains('phone');
    // 태블릿(터치 화면, 720px 넘음)도 휴대폰처럼 표를 같은 너비로 그린 뒤 통째로 줄여서 가로가 한 번에 다 보이게 한다. 마우스 쓰는 PC 창은 예전 방식 그대로.
    const tablet = !phoneNow && window.innerWidth > 720 && !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
    const boxed = phoneNow || tablet;
    if (!boxed) phoneUnbox();
    const cs = getComputedStyle(page);
    // 휴대폰: 표 너비는 이미 알고 있으니(renderSheet 가 정함) 화면에서 재지 않고 그 값으로 계산한다 (아이폰 사파리는 숨긴 칸 너비를 다르게 재서 화면이 기종마다 달랐음)
    const tw0 = boxed ? parseFloat(phoneNow ? $('#sheetWrap').style.width : $('#sheet').style.width) || 0 : 0; // 휴대폰: 보이는 창 너비(왼쪽 열 + 7일). 날짜는 이 창 안에서 좌우로 밀어 봄
    const natural = (boxed && tw0 ? tw0 + parseFloat(getComputedStyle($('#sheetWrap')).paddingLeft || 0) : $('#sheetWrap').scrollWidth) + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight); // 표가 들어 있는 칸(옆으로 넘친 부분 포함)
    // 태블릿: 표 왼쪽에는 줄 도구 자리(80px)가 있어서 그대로 줄이면 표가 오른쪽으로 쏠리고 끝이 잘려 보였다 → 오른쪽에도 같은 여백을 두어 가운데 오게
    const gutterR = tablet ? parseFloat(getComputedStyle($('#sheetWrap')).paddingLeft || 0) : 0;
    const naturalB = natural + gutterR;
    let avail = document.documentElement.clientWidth;
    if (boxed) { // 눈에 보이는 폭: 사파리가 레이아웃 폭을 넓게 알려 줘도 실제 화면 폭 이하로
      avail = Math.min(avail, window.innerWidth || avail);
      if (phoneNow && window.innerHeight >= window.innerWidth && screen.width) avail = Math.min(avail, screen.width);
      if (tablet) avail -= 2; // 사파리가 폭을 반올림해서 오른쪽 선이 잘리지 않게 조금 여유
    }
    const z = naturalB > avail ? Math.max(boxed ? 0.3 : 0.6, avail / naturalB) : 1; // 너무 좁은 창(휴대폰)은 0.6배까지만, 나머지는 옆으로 밀어서
    screenZoom = z;
    if (boxed && z < 1) {
      let pb = $('#phoneBox');
      if (!pb) { pb = document.createElement('div'); pb.id = 'phoneBox'; page.parentNode.insertBefore(pb, page); pb.appendChild(page); }
      pb.style.cssText = `width:${Math.floor(avail)}px;overflow:hidden;position:relative`;
      page.style.boxSizing = 'border-box'; page.style.maxWidth = 'none'; page.style.width = Math.ceil(naturalB) + 'px';
      page.style.transformOrigin = '0 0'; page.style.transform = z === 1 ? '' : `scale(${z})`;
    } else { phoneUnbox(); page.style.zoom = z === 1 ? '' : String(Math.floor(z * 1000) / 1000); }
    const tb = $('#sheetWrap .sheet'); page.style.setProperty('--tw', phoneNow ? $('#sheetWrap').style.width : (tb ? tb.offsetWidth + 'px' : '')); // 메모 칸을 표 너비에 꽉 맞춤
    syncPhoneBox();
    applyPhoneScroll();
  }
  window.addEventListener('resize', () => { if (db && !document.body.classList.contains('printing')) { fitScreen(); placeThisWeekBox(); } });
  // 휴대폰: 주소창·방향이 바뀌거나 화면이 늦게 자리잡을 때도 다시 맞춤
  const refit = () => { if (db && !document.body.classList.contains('printing') && (document.body.classList.contains('phone') || matchMedia('(pointer: coarse)').matches)) { fitScreen(); placeThisWeekBox(); } };
  window.addEventListener('orientationchange', () => setTimeout(refit, 300));
  window.addEventListener('load', () => { setTimeout(refit, 300); setTimeout(refit, 1500); });
  if (window.visualViewport) window.visualViewport.addEventListener('resize', () => { if (Math.abs(window.visualViewport.scale - 1) < 0.01) refit(); });

  function inp(p, field, align = '') {
    let v = p[field] || '';
    let shown = v;
    if (field === 'amount') shown = fmtAmount(v);
    if (field === 'area') shown = fmtArea(v);
    if (field === 'period') shown = fmtPeriod(v);
    // 공사기간: 날짜로 적힌 칸은 달력으로만 고친다 (글자로 적힌 진행업무는 그대로 입력)
    const ro = field === 'period' && !periodAsText(p) && (!v || periodRange(v, new Date())) ? ' readonly' : '';
    return `<input class="cell ${align}${field === 'period' ? ' period' : ''}" data-key="p|${p.id}|${field}" data-pid="${p.id}" data-field="${field}" value="${esc(shown)}" ${field === 'amount' ? 'inputmode="numeric"' : ''}${ro}>`;
  }

  function placeThisWeekBox() {
    const box = $('#thisWeekBox');
    const wrap = $('#sheetWrap');
    const first = $(`#sheet td.d[data-r="0"][data-c="7"]`);
    const lastR = rowList.length - 1;
    const last = $(`#sheet td.d[data-r="${lastR}"][data-c="13"]`);
    if (!first || !last) { box.style.display = 'none'; return; }
    // offsetLeft/Top 은 확대·축소(인쇄 맞춤)에 영향을 받지 않는다
    // 셀의 위치를 박스가 들어 있는 sheet-wrap 기준으로 계산 (offsetParent 를 따라 올라감)
    const pos = (el) => { let x = 0, y = 0; while (el && el !== wrap) { x += el.offsetLeft; y += el.offsetTop; el = el.offsetParent; } return { x, y }; };
    const pa = pos(first), pb = pos(last);
    let x0 = pa.x;
    const y0 = pa.y, x1 = pb.x + last.offsetWidth, y1 = pb.y + last.offsetHeight;
    box.style.display = 'block'; box.style.borderLeftWidth = '';
    if (document.body.classList.contains('phone')) { // 휴대폰: 고정된 왼쪽 열 밑으로 들어간 부분은 빨간 점선도 잘라서 보이지 않게
      const edge = wrap.scrollLeft + 410;
      if (x1 <= edge) { box.style.display = 'none'; return; }
      if (x0 < edge) { x0 = edge; box.style.borderLeftWidth = '0'; }
    }
    box.style.left = x0 - 1 + 'px';
    box.style.top = y0 - 1 + 'px';
    box.style.width = x1 - x0 + 2 + 'px';
    box.style.height = y1 - y0 + 2 + 'px';
  }

  // ---------- 선택 ----------
  function normSel() {
    if (!sel) return null;
    return { r0: Math.min(sel.r0, sel.r1), r1: Math.max(sel.r0, sel.r1), c0: Math.min(sel.c0, sel.c1), c1: Math.max(sel.c0, sel.c1) };
  }
  function clampSel() {
    const maxR = rowList.length - 1;
    if (maxR < 0) { sel = null; return; }
    ['r0', 'r1'].forEach((k) => (sel[k] = Math.min(Math.max(sel[k], 0), maxR)));
    ['c0', 'c1'].forEach((k) => (sel[k] = Math.min(Math.max(sel[k], 0), 20)));
  }
  function paintSel() {
    $$('#sheet td.d.sel, #sheet td.d.sel-multi').forEach((td) => td.classList.remove('sel', 'sel-multi'));
    const n = normSel();
    if (!n) return;
    const multi = n.r0 !== n.r1 || n.c0 !== n.c1;
    for (let r = n.r0; r <= n.r1; r++) for (let c = n.c0; c <= n.c1; c++) {
      const td = $(`#sheet td.d[data-r="${r}"][data-c="${c}"]`);
      if (td) td.classList.add(multi ? 'sel-multi' : 'sel');
    }
    if (multi) { const a = $(`#sheet td.d[data-r="${sel.r0}"][data-c="${sel.c0}"]`); if (a) a.classList.add('sel'); }
    sendCursor();
  }
  function selCells() {
    const n = normSel(); const out = [];
    if (!n) return out;
    for (let r = n.r0; r <= n.r1; r++) for (let c = n.c0; c <= n.c1; c++) out.push({ pid: rowList[r], date: ymd(days[c]) });
    return out;
  }
  function renderPeers() {
    $$('#sheet .peer').forEach((x) => x.remove());
    for (const id in peers) {
      const p = peers[id];
      const [pid, date] = p.key.split('|');
      const r = rowList.indexOf(pid);
      const c = days.findIndex((d) => ymd(d) === date);
      if (r < 0 || c < 0) continue;
      const td = $(`#sheet td.d[data-r="${r}"][data-c="${c}"]`);
      if (td) td.insertAdjacentHTML('beforeend', `<span class="peer" style="border-color:${p.color}"><b style="background:${p.color}">${esc(p.name)}</b></span>`);
    }
  }

  // ---------- 칸 편집 팝업 ----------
  const pop = $('#pop');
  function openPop(initialText) {
    const n = normSel();
    if (!n) return;
    const multi = n.r0 !== n.r1 || n.c0 !== n.c1;
    const pid = rowList[sel.r0];
    const date = ymd(days[sel.c0]);
    const cell = db.cells[pid + '|' + date] || {};
    const p = db.projects.find((x) => x.id === pid);
    const d = days[sel.c0];
    $('#popTitle').textContent = multi ? `${selCells().length}칸 선택됨 · 카테고리를 고르면 모두 칠해집니다` : `${p ? p.name : ''} · ${d.getMonth() + 1}/${d.getDate()}(${WD[d.getDay()]})`;
    const t = $('#popText');
    t.value = initialText != null ? initialText : (cell.t || '');
    t._orig = initialText != null ? null : t.value;
    t.placeholder = multi ? `첫 칸(${d.getMonth() + 1}/${d.getDate()})에 넣을 글자` : '일정 입력 후 Enter';
    const curCat = multi ? null : (cell.c || '');
    $('#popChips').innerHTML = `<button class="chip${curCat === '' ? ' on' : ''}" data-cat=""><i class="none"></i>색 없음</button>` +
      db.categories.map((c) => `<button class="chip${curCat === c.id ? ' on' : ''}" data-cat="${c.id}"><i style="background:${c.color}"></i>${esc(c.name)}</button>`).join('');
    pop.classList.remove('hidden');
    const td = $(`#sheet td.d[data-r="${sel.r0}"][data-c="${sel.c0}"]`);
    const r = td.getBoundingClientRect();
    let left = r.left + window.scrollX;
    if (left + 310 > window.scrollX + document.documentElement.clientWidth) left = window.scrollX + document.documentElement.clientWidth - 316;
    let top = r.bottom + window.scrollY + 4;
    const ph = pop.offsetHeight;
    if (r.bottom + ph + 10 > window.innerHeight && r.top - ph - 4 > 0) top = r.top + window.scrollY - ph - 4;
    pop.style.left = left + 'px';
    pop.style.top = top + 'px';
    t.focus();
    if (initialText != null) t.setSelectionRange(t.value.length, t.value.length); else t.select();
  }
  function closePop() { pop.classList.add('hidden'); if (document.activeElement && pop.contains(document.activeElement)) document.activeElement.blur(); }
  function savePopText() {
    if (pop.classList.contains('hidden') || !sel) return;
    const pid = rowList[sel.r0]; const date = ymd(days[sel.c0]);
    const cur = (db.cells[pid + '|' + date] || {}).t || '';
    const v = $('#popText').value.trim();
    if (v !== cur) send({ k: 'cell', pid, date, t: v });
  }
  $('#popText').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); savePopText(); closePop(); renderSheet(); moveSel(1, 0); }
    else if (e.key === 'Escape') { closePop(); }
    else if (e.key === 'Tab') { e.preventDefault(); savePopText(); closePop(); renderSheet(); moveSel(0, e.shiftKey ? -1 : 1); }
  });
  $('#popChips').addEventListener('click', (e) => {
    const b = e.target.closest('.chip'); if (!b) return;
    const list = selCells();
    const v = $('#popText').value.trim();
    if (list.length === 1) send({ k: 'cell', pid: list[0].pid, date: list[0].date, t: v, c: b.dataset.cat });
    else {
      const ops = [{ k: 'cells', list, c: b.dataset.cat }];
      const first = { pid: rowList[sel.r0], date: ymd(days[sel.c0]) };
      if (v !== ((db.cells[first.pid + '|' + first.date] || {}).t || '')) ops.push({ k: 'cell', ...first, t: v });
      send({ k: 'batch', ops: ops.flatMap((o) => (o.k === 'cells' ? o.list.map((it) => ({ k: 'cell', pid: it.pid, date: it.date, c: o.c })) : [o])) });
    }
    closePop(); renderSheet();
  });
  $('#popClear').addEventListener('click', () => { clearSel(); closePop(); });
  $('#popClose').addEventListener('click', () => { savePopText(); closePop(); renderSheet(); });

  function clearSel() {
    const list = selCells(); if (!list.length) return;
    send({ k: 'cells', list, t: '', c: '' });
    renderSheet();
  }
  function moveSel(dr, dc, extend) {
    if (!sel) return;
    if (extend) { sel.r1 += dr; sel.c1 += dc; }
    else {
      let r = sel.r0 + dr, c = sel.c0 + dc;
      if (c < 0 || c > 20) { // 주 넘기기
        focusMonday = addDays(focusMonday, c < 0 ? -7 : 7);
        c = c < 0 ? c + 7 : c - 7;
        sel = { r0: r, c0: c, r1: r, c1: c };
        renderSheet(); return;
      }
      sel = { r0: r, c0: c, r1: r, c1: c };
    }
    clampSel(); paintSel();
  }

  // 마우스 선택
  const sheet = $('#sheet');
  sheet.addEventListener('mousedown', (e) => {
    const td = e.target.closest('td.d'); if (!td || e.button !== 0) return;
    e.preventDefault();
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    if (!pop.classList.contains('hidden')) { savePopText(); closePop(); }
    const r = +td.dataset.r, c = +td.dataset.c;
    if (e.shiftKey && sel) { sel.r1 = r; sel.c1 = c; }
    else sel = { r0: r, c0: c, r1: r, c1: c };
    dragging = true; paintSel();
  });
  sheet.addEventListener('mouseover', (e) => {
    if (!dragging) return;
    const td = e.target.closest('td.d'); if (!td) return;
    sel.r1 = +td.dataset.r; sel.c1 = +td.dataset.c; paintSel();
  });
  document.addEventListener('mouseup', (e) => {
    if (!dragging) return;
    dragging = false;
    if (e.target.closest && e.target.closest('td.d')) openPop();
  });
  sheet.addEventListener('dblclick', (e) => {
    if (!e.target.closest('td.d')) return;
    openPop();
    // 더블클릭은 글자 고치기: 전체 선택 대신 커서를 글자 끝에 둔다 (엑셀처럼)
    const t = $('#popText'); t.focus(); t.setSelectionRange(t.value.length, t.value.length);
  });

  // 키보드 (엑셀처럼)
  document.addEventListener('keydown', (e) => {
    if (!sel || !pop.classList.contains('hidden')) return;
    const tag = document.activeElement && document.activeElement.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    const mod = e.ctrlKey || e.metaKey;
    const arrows = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (arrows[e.key]) { e.preventDefault(); moveSel(...arrows[e.key], e.shiftKey); }
    else if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); openPop(); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); clearSel(); }
    else if (e.key === 'Escape') { sel = null; paintSel(); }
    else if (mod && e.key.toLowerCase() === 'c') { copySel(); e.preventDefault(); }
    else if (mod && e.key.toLowerCase() === 'x') { copySel(); clearSel(); e.preventDefault(); }
    else if (mod && e.key.toLowerCase() === 'v') { pasteSel(); e.preventDefault(); }
    else if (!mod && e.key.length === 1) { e.preventDefault(); openPop(e.key); }
    else if (e.key === 'Process') { openPop(''); } // 한글 입력 시작
  });

  function copySel() {
    const n = normSel(); if (!n) return;
    clipboard = [];
    for (let r = n.r0; r <= n.r1; r++) {
      const row = [];
      for (let c = n.c0; c <= n.c1; c++) row.push(Object.assign({}, db.cells[rowList[r] + '|' + ymd(days[c])] || {}));
      clipboard.push(row);
    }
    toast(`${clipboard.length * clipboard[0].length}칸 복사됨 · 붙여넣을 칸을 선택하고 Ctrl+V`);
  }
  function pasteSel() {
    if (!clipboard || !sel) return;
    const n = normSel();
    const ops = [];
    clipboard.forEach((row, i) => row.forEach((cell, j) => {
      const r = n.r0 + i, c = n.c0 + j;
      if (r >= rowList.length || c > 20) return;
      ops.push({ k: 'cell', pid: rowList[r], date: ymd(days[c]), t: cell.t || '', c: cell.c || '' });
    }));
    if (ops.length) send({ k: 'batch', ops });
    renderSheet();
  }

  // ---------- 프로젝트 정보 칸 ----------
  sheet.addEventListener('focusin', (e) => {
    const el = e.target;
    if (!el.dataset || !el.dataset.field) return;
    const p = db.projects.find((x) => x.id === el.dataset.pid);
    if (!p) return;
    if (el.dataset.field === 'area') el.value = p.area || '';
    if (el.dataset.field === 'amount') el.value = fmtAmount(p.amount || '');
    if (!el.readOnly) el.select();
    sel = null; paintSel();
  });
  sheet.addEventListener('input', (e) => {
    const el = e.target;
    if (el.dataset.field === 'amount') {
      // 숫자만 입력하면 자동으로 천 단위 쉼표
      const raw = el.value.replace(/,/g, '');
      if (/^-?\d*$/.test(raw) && raw !== '-') {
        const fromEnd = el.value.length - el.selectionStart;
        el.value = raw === '' ? '' : Number(raw).toLocaleString('ko-KR');
        const pos = Math.max(0, el.value.length - fromEnd);
        el.setSelectionRange(pos, pos);
      }
    }
  });
  sheet.addEventListener('focusout', (e) => commitInput(e.target));
  // 포커스 받을 때 값을 기억해 두고, 안 고친 상태에서 Ctrl+Z 를 누르면 표 되돌리기로 넘긴다
  document.addEventListener('focusin', (e) => { const el = e.target; if (el && el.id !== 'popText' && 'value' in el) el._orig = el.value; });

  // ---------- 담당자(설계/공사) 칸: 구성원 약칭을 눌러서 고르기 ----------
  const abbrPop = document.createElement('div');
  abbrPop.className = 'abbr-pop hidden';
  document.body.appendChild(abbrPop);
  let abbrKey = null;
  function abbrTokens(v) { return String(v || '').split(/[\/,·]+|\s+/).map((s) => s.trim()).filter((s) => s && s !== '-'); }
  function abbrInput() { return abbrKey ? document.querySelector(`[data-key="${CSS.escape(abbrKey)}"]`) : null; }
  function closeAbbrPop() { abbrKey = null; abbrPop.classList.add('hidden'); }
  function renderAbbrPop() {
    const el = abbrInput();
    if (!el) return closeAbbrPop();
    const sel = abbrTokens(el.value);
    const rows = (db.mteams || []).map((t) => {
      const ms = (db.members || []).filter((m) => m.teamId === t.id && m.abbr);
      if (!ms.length) return '';
      return `<div class="ap-row"><span class="ap-team">${esc(t.name)}</span>${ms.map((m) => `<button type="button" class="ap-chip${sel.includes(m.abbr) ? ' on' : ''}" data-ab="${esc(m.abbr)}" title="${esc((m.rank + ' ' + m.name).trim())}">${esc(m.abbr)}</button>`).join('')}</div>`;
    }).join('');
    abbrPop.innerHTML = (rows || '<div class="ap-empty">아래 ■ 구성원에 약칭을 먼저 넣어 주세요.</div>')
      + '<div class="ap-foot"><button type="button" class="ap-clear">비우기</button><span>눌러서 넣기/빼기 · 직접 입력도 돼요</span></div>';
    const r = el.getBoundingClientRect();
    abbrPop.classList.remove('hidden');
    const w = abbrPop.offsetWidth;
    abbrPop.style.left = Math.max(8, Math.min(window.scrollX + r.left, window.scrollX + document.documentElement.clientWidth - w - 8)) + 'px';
    abbrPop.style.top = window.scrollY + r.bottom + 2 + 'px';
  }
  abbrPop.addEventListener('mousedown', (e) => e.preventDefault()); // 입력칸 포커스 유지
  abbrPop.addEventListener('click', (e) => {
    const el = abbrInput();
    if (!el) return closeAbbrPop();
    const chip = e.target.closest('.ap-chip');
    if (chip) {
      const ab = chip.dataset.ab;
      let toks = abbrTokens(el.value);
      toks = toks.includes(ab) ? toks.filter((t) => t !== ab) : [...toks, ab];
      el.value = toks.length ? toks[0] + (toks.length > 1 ? ' / ' + toks.slice(1).join(',') : '') : '-'; // 엑셀처럼 "도 / 이,영"
    } else if (e.target.closest('.ap-clear')) el.value = '-';
    else return;
    commitInput(el);
    setTimeout(() => { const n = abbrInput(); if (n && document.activeElement !== n) n.focus(); renderAbbrPop(); }, 0);
  });
  sheet.addEventListener('focusin', (e) => {
    const el = e.target;
    if (el.dataset && (el.dataset.field === 'design' || el.dataset.field === 'build')) { abbrKey = el.dataset.key; renderAbbrPop(); }
    else closeAbbrPop();
  });
  sheet.addEventListener('focusout', () => setTimeout(() => {
    const a = document.activeElement;
    if (!a || !a.dataset || a.dataset.key !== abbrKey) closeAbbrPop();
  }, 0));
  sheet.addEventListener('input', (e) => { if (abbrKey && e.target.dataset && e.target.dataset.key === abbrKey) renderAbbrPop(); });
  // ---------- 공사기간 칸: 달력으로 시작일·종료일 고르기 ----------
  const perPop = document.createElement('div');
  perPop.className = 'abbr-pop period-pop hidden';
  document.body.appendChild(perPop);
  let perKey = null;
  function perInput() { return perKey ? document.querySelector(`[data-key="${CSS.escape(perKey)}"]`) : null; }
  function closePerPop() { perKey = null; perPop.classList.add('hidden'); }
  function openPerPop(el) {
    perKey = el.dataset.key;
    const p = db.projects.find((x) => x.id === el.dataset.pid);
    const v = (p && p.period) || '';
    const r0 = periodRange(v, days[Math.floor(days.length / 2)] || new Date());
    const text = !!v && !r0; // 날짜로 읽을 수 없는 글자 (진행업무 등)
    perPop.innerHTML = `<div class="pp-row"><label>시작일<input type="date" class="pp-st" value="${r0 && r0.st ? ymd(r0.st) : ''}"></label>`
      + `<span class="pp-dash">~</span><label>종료일<input type="date" class="pp-en" value="${r0 && r0.en ? ymd(r0.en) : ''}"></label></div>`
      + (text ? `<div class="pp-note">지금은 글자로 적혀 있어요: “${esc(v)}”<br>날짜를 고르면 날짜로 바뀌어요.</div>` : '')
      + `<div class="ap-foot"><button type="button" class="ap-clear pp-clear">비우기</button>`
      + `${text ? '' : '<button type="button" class="ap-clear pp-text">글자로 입력 (진행업무)</button>'}<span>날짜를 고르면 바로 저장돼요</span></div>`;
    const r = el.getBoundingClientRect();
    perPop.classList.remove('hidden');
    const w = perPop.offsetWidth;
    perPop.style.left = Math.max(8, Math.min(window.scrollX + r.left, window.scrollX + document.documentElement.clientWidth - w - 8)) + 'px';
    perPop.style.top = window.scrollY + r.bottom + 2 + 'px';
  }
  function savePeriod(value) {
    const el = perInput();
    if (!el) return;
    const id = el.dataset.pid, p = db.projects.find((x) => x.id === id);
    if (!p) return;
    if ((p.period || '') !== value) send({ k: 'proj', id, field: 'period', value });
    renderSheet();
  }
  perPop.addEventListener('change', (e) => {
    const st = perPop.querySelector('.pp-st'), en = perPop.querySelector('.pp-en');
    if (!st.value) { if (e.target === en && en.value) { st.value = en.value; } else return; } // 시작일 없이 종료일만 고르면 같은 날로
    if (en.value && en.value < st.value) { if (e.target === st) en.value = st.value; else st.value = en.value; }
    en.min = st.value;
    savePeriod(isoDot(new Date(st.value + 'T00:00')) + '-' + (en.value ? isoDot(new Date(en.value + 'T00:00')) : ''));
  });
  perPop.addEventListener('click', (e) => {
    if (e.target.closest('.pp-clear')) { savePeriod(''); closePerPop(); return; }
    if (e.target.closest('.pp-text')) {
      const key = perKey; closePerPop();
      const el = document.querySelector(`[data-key="${CSS.escape(key)}"]`);
      if (el) { el.readOnly = false; el._noPop = true; el.focus(); el.select(); }
    }
  });
  sheet.addEventListener('focusin', (e) => {
    const el = e.target;
    if (el.dataset && el.dataset.field === 'period' && !el._noPop && !periodAsText(db.projects.find((x) => x.id === el.dataset.pid))) openPerPop(el);
    else if (el._noPop) { delete el._noPop; closePerPop(); }
    else if (!perPop.contains(el)) closePerPop();
  });
  document.addEventListener('mousedown', (e) => {
    if (perPop.classList.contains('hidden') || perPop.contains(e.target)) return;
    const el = perInput();
    if (el && e.target === el) return;
    closePerPop();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !perPop.classList.contains('hidden')) closePerPop(); });
  sheet.addEventListener('keydown', (e) => {
    const el = e.target;
    if (el.tagName !== 'INPUT') return;
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); el.blur(); }
    if (e.key === 'Escape') { el.dataset.cancel = '1'; el.blur(); }
  });
  function commitInput(el) {
    if (!el || !el.dataset || !el.dataset.key) return;
    if (el.dataset.cancel) { delete el.dataset.cancel; renderSheet(); return; }
    // 손대지 않은 칸은 저장하지 않는다 (오래 열어 둔 화면의 옛 값이 다른 사람의 수정을 덮어쓰지 않게)
    if (el._orig !== undefined && el.value === el._orig) return;
    el._orig = el.value;
    const [kind, id, field] = el.dataset.key.split('|');
    if (kind === 'g') {
      const g = db.groups.find((x) => x.id === id);
      if (g && g.name !== el.value.trim()) send({ k: 'renameGroup', id, name: el.value.trim() });
      return;
    }
    const p = db.projects.find((x) => x.id === id);
    if (!p) return;
    let v = el.value.trim();
    if (field === 'amount' && isNum(v)) v = v.replace(/,/g, '');
    if (field === 'area') { const m = v.replace(/,/g, '').match(/^(-?\d+(\.\d+)?)\s*(py|PY|평)?$/); if (m) v = String(Number(m[1])); }
    if ((p[field] || '') !== v) send({ k: 'proj', id, field, value: v });
    // 서식 다시 보이기
    if (field === 'amount') el.value = fmtAmount(v);
    if (field === 'area') el.value = fmtArea(v);
  }

  // ---------- 행 추가/삭제/이동 ----------
  const rowTools = $('#rowTools');
  let hoverPid = null;
  $('#sheetWrap').addEventListener('mousemove', (e) => {
    if (e.target.closest('#rowTools')) return;
    let tr = e.target.closest('tr[data-pid]');
    if (!tr) return;
    // 왼쪽 구분 칸(여러 행을 합친 칸)은 첫 행 소속이라, 마우스 높이로 실제 행을 찾는다
    if (e.target.closest('td.g')) {
      const hit = [...tr.parentNode.querySelectorAll('tr[data-pid]')].find((t) => { const q = t.getBoundingClientRect(); return e.clientY >= q.top && e.clientY < q.bottom; });
      if (hit) tr = hit;
    }
    hoverPid = tr.dataset.pid;
    const wr = $('#sheetWrap').getBoundingClientRect();
    const r = tr.getBoundingClientRect();
    rowTools.style.display = 'flex';
    rowTools.style.top = (r.top - wr.top) / screenZoom + (r.height / screenZoom - 22) / 2 + 'px'; // 화면 축소(fitScreen) 반영
    rowTools.style.left = $('#sheetWrap').scrollLeft + 2 + 'px';
  });
  $('#sheetWrap').addEventListener('mouseleave', () => { rowTools.style.display = 'none'; });
  rowTools.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || !hoverPid) return;
    rowAction(b.dataset.act, hoverPid);
  });

  function newProject(groupId) {
    return { id: uid('p'), groupId, type: 'OFFICE', name: '', area: '', amount: '', period: '', design: '', build: '', note: '' };
  }
  function rowAction(act, pid) {
    const p = db.projects.find((x) => x.id === pid); if (!p) return;
    if (act === 'addBelow' || act === 'addAbove') {
      const np = newProject(p.groupId);
      send(act === 'addBelow' ? { k: 'addProj', project: np, after: pid } : { k: 'addProj', project: np, before: pid });
      renderSheet();
      const el = document.querySelector(`[data-key="p|${np.id}|name"]`); if (el) el.focus();
    } else if (act === 'up' || act === 'down') {
      send({ k: 'moveProj', id: pid, dir: act === 'up' ? -1 : 1 }); renderSheet();
    } else if (act === 'del') {
      const name = p.name || '(이름 없음)';
      if (!confirm(`"${name}" 행을 삭제할까요?\n이 행의 모든 일정도 함께 삭제됩니다.`)) return;
      send({ k: 'delProj', id: pid }); renderSheet(); rowTools.style.display = 'none';
    }
  }

  // 오른쪽 클릭 메뉴
  const ctx = $('#ctx');
  sheet.addEventListener('contextmenu', (e) => {
    const tr = e.target.closest('tr[data-pid], tr[data-group]');
    const gtd = e.target.closest('td.g');
    if (!tr) return;
    e.preventDefault();
    const groupId = gtd ? (gtd.dataset.group || tr.dataset.group) : null;
    let items = [];
    if (tr.dataset.pid && !gtd) {
      const pid = tr.dataset.pid;
      items = [['위에 행 추가', () => rowAction('addAbove', pid)], ['아래에 행 추가', () => rowAction('addBelow', pid)], '-',
        ['위로 이동', () => rowAction('up', pid)], ['아래로 이동', () => rowAction('down', pid)], '-',
        ['행 삭제', () => rowAction('del', pid), 'danger']];
    } else if (groupId) {
      const has = db.projects.some((p) => p.groupId === groupId);
      const gg = db.groups.find((x) => x.id === groupId) || {};
      items = [['이 구분에 행 추가', () => { const np = newProject(groupId); send({ k: 'addProj', project: np }); renderSheet(); }],
        [gg.shade ? '날짜칸 기본색 흰색으로' : '날짜칸 기본색 회색으로', () => { send({ k: 'groupShade', id: groupId, value: !gg.shade }); renderSheet(); }],
        ['구분 위로 이동', () => { send({ k: 'moveGroup', id: groupId, dir: -1 }); renderSheet(); }],
        ['구분 아래로 이동', () => { send({ k: 'moveGroup', id: groupId, dir: 1 }); renderSheet(); }], '-',
        ['새 구분 추가', addGroup],
        has ? ['구분 삭제 (먼저 행을 모두 삭제하세요)', () => toast('구분 안의 행을 먼저 모두 삭제해 주세요.'), 'danger']
          : ['구분 삭제', () => { send({ k: 'delGroup', id: groupId }); renderSheet(); }, 'danger']];
    }
    ctx.innerHTML = items.map((it, i) => (it === '-' ? '<hr>' : `<button data-i="${i}" class="${it[2] || ''}">${esc(it[0])}</button>`)).join('');
    ctx.classList.remove('hidden');
    ctx.style.left = Math.min(e.clientX, window.innerWidth - 190) + 'px';
    ctx.style.top = Math.min(e.clientY, window.innerHeight - ctx.offsetHeight - 8) + 'px';
    ctx.onclick = (ev) => { const b = ev.target.closest('button'); if (!b) return; ctx.classList.add('hidden'); items[+b.dataset.i][1](); };
  });
  document.addEventListener('mousedown', (e) => {
    if (!e.target.closest('#ctx')) ctx.classList.add('hidden');
    if (!pop.classList.contains('hidden') && !e.target.closest('#pop') && !e.target.closest('td.d')) { savePopText(); closePop(); renderSheet(); }
  });
  function addGroup() {
    // 프로그램(Electron)에서는 prompt 창이 안 떠서, 바로 만들고 이름 칸에 커서를 둔다
    const id = uid('g');
    send({ k: 'batch', ops: [{ k: 'addGroup', id, name: '새 구분' }, { k: 'addProj', project: newProject(id) }] });
    renderSheet();
    const el = document.querySelector(`[data-key="g|${id}"]`); if (el) { el.focus(); el.select(); }
  }
  $('#addGroupBtn').addEventListener('click', addGroup);

  // ---------- 메모 / 담당자 ----------
  function renderMemo() {
    // 예전 데이터: 왼쪽 메모에 같이 있던 "■ 공지사항" 부분을 아래 전체 너비 칸으로 옮긴다 (엑셀과 같은 배치)
    const m = db.memo || {};
    const at = (m.left || '').indexOf('■ 공지사항');
    if (!m.notice && at > 0) {
      rawSend({ k: 'memo', key: 'notice', value: m.left.slice(at).trim() });
      rawSend({ k: 'memo', key: 'left', value: m.left.slice(0, at).replace(/\s+$/, '') });
    }
    // 예전 데이터: 공무업무·주간업무 리스트 글 → 항목(번호 붙은 마디마다 하나, 날짜 칸은 비움)으로 한 번만 바꾼다. 원래 글(memo/left, memo/right)은 그대로 남겨 둔다
    if ((db.memo || {}).itemsFrom !== 'v1') rawSend({ k: 'memoMigrate', items: legacyItems(db.memo || {}) });
    if ((db.memo || {}).etcFrom !== 'v1') rawSend({ k: 'memoMigrateEtc', items: legacyItems({ left: (db.memo || {}).etc || '', __etc: true }).work });
    // 다른 사람이 고친 내용은 바로 보여 준다. 내가 지금 글자를 고치는 중인 칸만 그대로 둔다
    $$('textarea[data-memo]').forEach((t) => { if (t !== document.activeElement || !t._dirty) t.value = (db.memo || {})[t.dataset.memo] || ''; autoGrow(t); });
    $$('textarea[data-team]').forEach((t) => { if (t !== document.activeElement) t.value = (db.teams || [])[+t.dataset.team] || ''; autoGrow(t); });
    renderLists();
    noticeInit();
  }
  // ---------- 공지사항: 나만 보임 (이 기기에만 저장, 서버·다른 사람에게 올리지 않음) ----------
  const NOTICE_KEY = 'sb_notice';
  let noticeReady = false;
  function noticeInit() {
    const nt = $('#memoNotice'); if (!nt || noticeReady || !db) return;
    noticeReady = true;
    let v = null; try { v = localStorage.getItem(NOTICE_KEY); } catch {}
    // 처음 한 번: 예전에 모두에게 공유돼 있던 글을 내 칸으로 복사해 둠 (원본은 데이터에 그대로 남음)
    if (v == null) { v = (db.memo || {}).notice || ''; try { localStorage.setItem(NOTICE_KEY, v); } catch {} }
    nt.value = v; autoGrow(nt);
    nt.addEventListener('input', () => { try { localStorage.setItem(NOTICE_KEY, nt.value); } catch {} autoGrow(nt); });
  }

  // ---------- 공무업무·주간업무 리스트 (날짜 시작~끝 + 담당 + 내용) ----------
  const ML = [['work', '#mlWork'], ['week', '#mlWeek'], ['etc', '#mlEtc'], ['ax', '#mlAx']];
  const WHO = ['박부', '소박'];
  // 담당 목록: 주간업무 리스트는 박부/소박, AX 스케줄은 구성원 표의 모든 약칭 (팀 순서대로)
  function whoList(list, cur) {
    let a = WHO;
    if (list === 'ax') { const seen = new Set(); a = []; ((db && db.members) || []).forEach((m) => { const ab = String(m.abbr || '').trim(); if (ab && !seen.has(ab)) { seen.add(ab); a.push(ab); } }); }
    return cur && !a.includes(cur) ? a.concat(cur) : a; // 이미 저장된 값은 목록에 없어도 지워지지 않게 남김
  }
  const mdFmt = (iso) => { if (!iso) return ''; const p = iso.split('-'); return (+p[1]) + '/' + (+p[2]); };
  const periodText = (it) => (it.s && it.e && it.e !== it.s ? mdFmt(it.s) + '~' + mdFmt(it.e) : it.s ? mdFmt(it.s) : it.e ? '~' + mdFmt(it.e) : '');
  const itemsOf = (list) => Object.entries((((db.memo || {}).items || {})[list]) || {}).map(([id, it]) => Object.assign({ id }, it)).sort((a, b) => (a.o || 0) - (b.o || 0) || (a.id < b.id ? -1 : 1));
  const itemOf = (list, id) => (((db.memo || {}).items || {})[list] || {})[id] || { t: '', s: '', e: '', o: 0 };
  const putItem = (list, id, item) => send({ k: 'memoItem', list, id, item });
  const newItemId = () => 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  // 예전 글에서 항목 만들기: 줄마다 "1. …" 번호 붙은 마디가 한 항목 (한 줄에 여러 번호가 있어도 나눔), ■ 제목 줄은 건너뜀
  function legacyItems(m) {
    let left = m.left || '', right = m.right || '';
    const hm = /■\s*주간\s*업무\s*리스트/.exec(left);
    if (hm && !right.trim()) { right = left.slice(hm.index); left = left.slice(0, hm.index); }
    const parse = (text, prefix) => {
      const out = {}; let n = 0;
      for (const line of String(text).split('\n')) {
        const s = line.trim(); if (!s || /^■/.test(s)) continue;
        for (const part of s.split(/(?:^|\s)(?=\d{1,2}\s*[.)]\s*(?!\d))/).map((x) => x.trim()).filter(Boolean)) {
          const t = part.replace(/^\d{1,2}\s*[.)]\s*/, '').trim(); if (!t) continue;
          n += 1; out[prefix + String(n).padStart(3, '0')] = { t: t.slice(0, 200), o: n };
        }
      }
      return out;
    };
    return { work: parse(left, m.__etc ? 'e' : 'w'), week: parse(right, 'k') };
  }
  function makeItem(list, id) {
    const el = document.createElement('div'); el.className = 'mi'; el.dataset.id = id; el.dataset.list = list;
    el.innerHTML = '<span class="mi-n"></span>' + (list === 'week' ? '<button type="button" class="mi-d" title="날짜 고르기">날짜</button>' : '') + (list === 'week' || list === 'ax' ? '<select class="mi-w" title="담당"><option value="">담당</option>' + WHO.map((n) => '<option>' + n + '</option>').join('') + '</select>' : '') + '<textarea class="mi-t" rows="1" spellcheck="false" placeholder="내용"></textarea><span class="mi-rz" title="좌우로 끌어서 이 문장의 너비 조절 (더블클릭: 자동)"></span><button type="button" class="mi-x" title="항목 지우기" aria-label="항목 지우기">✕</button>';
    const ta = el.querySelector('.mi-t');
    const save = () => { if (!ta._dirty) return; ta._dirty = false; const c = itemOf(list, id), v = ta.value.trim().slice(0, 200); if ((c.t || '') !== v) putItem(list, id, Object.assign({}, c, { t: v })); };
    ta.addEventListener('input', () => { ta._dirty = true; fitTa(ta); debounced('mi' + id, save); });
    ta.addEventListener('blur', save);
    ta.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); save(); addItem(list, id); }
      else if (e.key === 'Backspace' && !ta.value) { e.preventDefault(); delItem(list, id, true); }
    });
    const wsel = el.querySelector('.mi-w'); if (wsel) wsel.addEventListener('change', () => putItem(list, id, Object.assign({}, itemOf(list, id), { w: wsel.value })));
    // 문장 너비 조절: 오른쪽 끝 손잡이를 끌면 그 문장의 너비가 정해지고(넘치면 줄바꿈), 더블클릭하면 자동(한 줄)으로 돌아감
    const rz = el.querySelector('.mi-rz');
    rz.addEventListener('pointerdown', (e) => {
      e.preventDefault(); rz.setPointerCapture(e.pointerId); rz.classList.add('on');
      const x0 = e.clientX, w0 = ta.offsetWidth; let wd = 0;
      const move = (ev) => { wd = Math.round(Math.min(1200, Math.max(100, w0 + (ev.clientX - x0) / (screenZoom || 1)))); el.classList.add('fixw'); ta.style.width = wd + 'px'; };
      const up = () => { rz.classList.remove('on'); rz.removeEventListener('pointermove', move); rz.removeEventListener('pointerup', up); rz.removeEventListener('pointercancel', up); if (wd) putItem(list, id, Object.assign({}, itemOf(list, id), { wd })); };
      rz.addEventListener('pointermove', move); rz.addEventListener('pointerup', up); rz.addEventListener('pointercancel', up);
    });
    rz.addEventListener('dblclick', () => { const c = Object.assign({}, itemOf(list, id)); delete c.wd; putItem(list, id, c); });
    const dbtn = el.querySelector('.mi-d'); if (dbtn) dbtn.addEventListener('click', (e) => openDate(list, id, e.currentTarget));
    el.querySelector('.mi-x').addEventListener('click', () => delItem(list, id, false));
    return el;
  }
  function renderLists() {
    ML.forEach(([list, sel]) => {
      const box = $(sel); if (!box) return;
      const grid = box.querySelector('.ml-grid'), have = new Map([...grid.children].map((e) => [e.dataset.id, e]));
      itemsOf(list).forEach((it, i) => {
        let el = have.get(it.id) || makeItem(list, it.id);
        have.delete(it.id);
        if (grid.children[i] !== el) grid.insertBefore(el, grid.children[i] || null);
        el.querySelector('.mi-n').textContent = (i + 1) + '.';
        const pt = list === 'week' ? periodText(it) : '', db_ = el.querySelector('.mi-d');
        if (db_) { db_.textContent = pt || '날짜'; db_.classList.toggle('empty', !pt); }
        const ws_ = el.querySelector('.mi-w');
        if (ws_) {
          const names = whoList(list, it.w), key = names.join('|');
          if (ws_._k !== key) { ws_._k = key; ws_.innerHTML = '<option value="">담당</option>' + names.map((n) => '<option>' + esc(n) + '</option>').join(''); }
          ws_.value = names.includes(it.w) ? it.w : ''; ws_.classList.toggle('empty', !ws_.value);
        }
        const ta = el.querySelector('.mi-t'); if (document.activeElement !== ta || !ta._dirty) ta.value = it.t || '';
        { const fx = it.wd >= 100; el.classList.toggle('fixw', fx); ta.style.width = fx ? it.wd + 'px' : ''; fitTa(ta); }
        el.classList.toggle('blank', !it.t && !pt);
      });
      have.forEach((el) => el.remove());
    });
    // 왼쪽(공무업무) 칸 너비를 글 길이에 맞춰 주간업무 리스트가 바짝 붙게
    const cols = $('.memo-cols'), lw = $('#mlWork');
    if (cols && lw) {
      lw.style.width = 'max-content';
      const w = lw.offsetWidth; lw.style.width = '';
      cols._lw = Math.min(Math.max(w + 2, 200), Math.floor(cols.clientWidth * 0.6));
      const sv = splitGet('sb_split_work'); // 내가 끌어서 정해 둔 너비가 있으면 그것을 씀
      cols.style.setProperty('--lw', sv ? sv + '%' : cols._lw + 'px');
    }
    const er = $('.etc-row'); if (er) { const sv = splitGet('sb_split_etc'); if (sv) { er.style.setProperty('--ep', sv + '%'); const bt = $('.bottom'); if (bt) bt.style.setProperty('--ep', sv + '%'); } }
    initSplits();
  }
  // ---------- 칸 너비를 끌어서 조절 (공무업무|주간업무, 기타 메모|AX 스케줄) ----------
  // 사이에 있는 세로 선을 좌우로 끌면 너비가 바뀌고, 더블클릭하면 처음(자동)으로 돌아간다. 이 컴퓨터(브라우저)에만 기억된다.
  function splitGet(key) { try { const v = parseFloat(localStorage.getItem(key)); return v >= 15 && v <= 85 ? v : 0; } catch { return 0; } }
  function initSplits() {
    [['.memo-cols', '--lw', 'sb_split_work', 0], ['.etc-row', '--ep', 'sb_split_etc', 0]].forEach(([sel, varName, key, off]) => {
      const box = $(sel); if (!box || box.querySelector(':scope > .split-h')) return;
      const h = document.createElement('div'); h.className = 'split-h'; h.title = '좌우로 끌어서 칸 너비 조절 (더블클릭: 처음대로)';
      h.style.left = `calc(var(${varName}, ${key === 'sb_split_work' ? '40%' : '50%'}) + ${off}px)`;
      box.appendChild(h);
      h.addEventListener('pointerdown', (e) => {
        e.preventDefault(); h.setPointerCapture(e.pointerId); h.classList.add('on');
        const move = (ev) => { const r = box.getBoundingClientRect(); const pct = Math.min(85, Math.max(15, (ev.clientX - r.left) / r.width * 100)); box.style.setProperty(varName, pct.toFixed(1) + '%'); if (varName === '--ep') { const bt = $('.bottom'); if (bt) bt.style.setProperty(varName, pct.toFixed(1) + '%'); } box._pct = pct; };
        const up = () => { h.classList.remove('on'); h.removeEventListener('pointermove', move); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up); if (box._pct) { try { localStorage.setItem(key, box._pct.toFixed(1)); } catch {} } };
        h.addEventListener('pointermove', move); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
      });
      h.addEventListener('dblclick', () => { try { localStorage.removeItem(key); } catch {} box._pct = 0; box.style.removeProperty(varName); if (varName === '--ep') { const bt = $('.bottom'); if (bt) bt.style.removeProperty(varName); } renderMemo(); });
    });
  }
  function addItem(list, afterId) {
    const L = itemsOf(list); let o;
    if (afterId) { const i = L.findIndex((x) => x.id === afterId), a = i >= 0 ? L[i].o || 0 : 0, nx = L[i + 1]; o = nx ? (a + (nx.o || 0)) / 2 : a + 1; }
    else o = (L.length ? L[L.length - 1].o || 0 : 0) + 1;
    const id = newItemId(); putItem(list, id, { t: '', s: '', e: '', o, w: '' }); renderLists();
    const t = document.querySelector('.mi[data-id="' + id + '"] .mi-t'); if (t) t.focus();
  }
  function delItem(list, id, focusPrev) {
    const L = itemsOf(list), i = L.findIndex((x) => x.id === id), prev = L[i - 1];
    putItem(list, id, null); renderLists();
    if (focusPrev && prev) { const t = document.querySelector('.mi[data-id="' + prev.id + '"] .mi-t'); if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); } }
  }
  document.addEventListener('click', (e) => { if (!e.target.closest('.mi-pop') && !e.target.closest('.mi-d')) $('#miPop').classList.add('hidden'); });
  function openDate(list, id, btn) {
    const pop = $('#miPop'), c = itemOf(list, id), r = btn.getBoundingClientRect();
    pop.dataset.list = list; pop.dataset.id = id; $('#miS').value = c.s || ''; $('#miE').value = c.e || '';
    pop.classList.remove('hidden');
    pop.style.left = Math.max(4, Math.min(r.left, window.innerWidth - pop.offsetWidth - 8)) + 'px'; pop.style.top = r.bottom + 4 + 'px';
  }
  function setDates(s, e) {
    const pop = $('#miPop'), list = pop.dataset.list, id = pop.dataset.id; if (!list) return;
    if (s && e && e < s) e = s;
    const c = itemOf(list, id); if ((c.s || '') === s && (c.e || '') === e) return;
    putItem(list, id, Object.assign({}, c, { s, e })); renderLists();
  }
  $('#miS').addEventListener('change', () => { const s = $('#miS').value; let e = $('#miE').value; if (s && (!e || e < s)) e = s; $('#miE').value = e; setDates(s, e); });
  $('#miE').addEventListener('change', () => setDates($('#miS').value, $('#miE').value));
  $('#miClear').addEventListener('click', () => { $('#miS').value = ''; $('#miE').value = ''; setDates('', ''); $('#miPop').classList.add('hidden'); });
  $('#miClose').addEventListener('click', () => $('#miPop').classList.add('hidden'));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('#miPop').classList.add('hidden'); });
  document.querySelectorAll('.ml-add').forEach((b) => b.addEventListener('click', () => addItem(b.closest('.mlist').dataset.list, null)));
  // 메모 칸 높이를 내용에 맞춤 (최신 브라우저/프로그램은 CSS field-sizing 으로 자동)
  const FIELD_SIZING = !!(window.CSS && CSS.supports && CSS.supports('field-sizing', 'content'));
  // field-sizing 을 모르는 브라우저(예전 아이폰)에서는 메모 문장 칸의 너비·높이를 직접 맞춘다
  function fitTa(ta) {
    if (FIELD_SIZING) return;
    if (!(ta.parentNode && ta.parentNode.classList.contains('fixw'))) ta.style.width = Math.min(24, emW(ta.value, 8)) + 'em';
    ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px';
  }
  function autoGrow(t) { if (FIELD_SIZING) return; t.style.height = 'auto'; t.style.height = t.scrollHeight + 2 + 'px'; }
  const timers = {};
  function debounced(key, fn) { clearTimeout(timers[key]); timers[key] = setTimeout(fn, 500); }
  $$('textarea[data-memo]').forEach((t) => {
    // 직접 글자를 고친 경우에만 저장한다. 커서만 두었다 빠져나가면 저장하지 않아서,
    // 오래 열어 둔 화면의 빈 칸/옛 내용이 다른 사람이 쓴 공지사항을 지우지 않는다
    const save = () => {
      if (!t._dirty) return;
      t._dirty = false;
      if (((db.memo || {})[t.dataset.memo] || '') !== t.value) send({ k: 'memo', key: t.dataset.memo, value: t.value });
    };
    t.addEventListener('input', () => { t._dirty = true; autoGrow(t); debounced('m' + t.dataset.memo, save); });
    t.addEventListener('blur', save);
  });
  $$('textarea[data-team]').forEach((t) => {
    const save = () => { if (((db.teams || [])[+t.dataset.team] || '') !== t.value) send({ k: 'team', idx: +t.dataset.team, value: t.value }); };
    t.addEventListener('input', () => { autoGrow(t); debounced('t' + t.dataset.team, save); });
    t.addEventListener('blur', save);
  });

  // ---------- 구성원 (팀별 목록, 직급은 목록에서 선택) ----------
  const DEFAULT_RANKS = ['이사', '부장', '실장', '책임', '선임', '사원'];
  let membersMigrated = false;
  function migrateMembers() {
    // 예전: 팀 목록을 글자로 적어 두던 칸 → 팀/약칭/직급/이름 구조로 한 번 옮긴다
    if (membersMigrated || (db.mteams || []).length || (db.members || []).length) return;
    membersMigrated = true;
    const mteams = [], members = [], ranks = DEFAULT_RANKS.slice();
    let cur = null;
    (db.teams || []).forEach((txt) => String(txt || '').split('\n').forEach((line) => {
      line = line.trim();
      if (!line) return;
      const m = line.match(/^\[([^\]]*)\]\s*(\S+)?\s*(.*)$/);
      if (m) {
        if (!cur) { cur = { id: uid('t'), name: '팀' }; mteams.push(cur); }
        const rank = m[2] || '';
        if (rank && !ranks.includes(rank)) ranks.push(rank);
        members.push({ id: uid('m'), teamId: cur.id, abbr: m[1], rank, name: (m[3] || '').trim() });
      } else { cur = { id: uid('t'), name: line }; mteams.push(cur); }
    }));
    if (!mteams.length) ['설계팀', '시공팀', '공무팀', '관리부'].forEach((name) => mteams.push({ id: uid('t'), name }));
    rawSend({ k: 'initMembers', mteams, members, ranks });
  }
  function ranksOf() { return (db.ranks && db.ranks.length ? db.ranks : DEFAULT_RANKS); }
  function renderMembers() {
    migrateMembers();
    const box = $('#mteams');
    const ae = document.activeElement;
    const keepK = ae && box.contains(ae) && ae.dataset.k ? { k: ae.dataset.k, s: ae.selectionStart, e: ae.selectionEnd } : null;
    const ranks = ranksOf();
    let h = '';
    (db.mteams || []).forEach((t) => {
      h += `<div class="mteam" data-team="${t.id}"><div class="mt-head"><input class="mt-name" data-k="t|${t.id}" value="${esc(t.name)}" placeholder="팀 이름" style="width:${emW(t.name, 3)}em"><button class="mt-del tool" title="팀 삭제">✕</button></div>`;
      h += '<div class="mrows">';
      (db.members || []).filter((m) => m.teamId === t.id).forEach((m) => {
        const opts = ranks.includes(m.rank) || !m.rank ? ranks : [m.rank, ...ranks];
        h += `<div class="mrow${m.abbr || m.name ? '' : ' empty'}" data-id="${m.id}"><span class="m-ab">[<input class="m-abbr" data-k="m|${m.id}|abbr" value="${esc(m.abbr)}" placeholder="약칭" style="width:${emW(m.abbr, 1.4)}em">]</span>`
          + `<select class="m-rank" data-k="m|${m.id}|rank" style="width:${rankW(m.rank)}em"><option value=""${m.rank ? '' : ' selected'}>직급</option>${opts.map((r) => `<option${r === m.rank ? ' selected' : ''}>${esc(r)}</option>`).join('')}<option value="__edit">직급 목록 편집…</option></select>`
          + `<input class="m-name" data-k="m|${m.id}|name" value="${esc(m.name)}" placeholder="이름" style="width:${emW(m.name, 3)}em">`
          + `<span class="m-tools"><button class="tool" data-mact="up" title="위로">▲</button><button class="tool" data-mact="down" title="아래로">▼</button><button class="tool danger" data-mact="del" title="삭제">✕</button></span></div>`;
      });
      h += `</div><button class="m-add link">＋ 구성원 추가</button></div>`;
    });
    box.innerHTML = h;
    if (keepK) {
      const el = box.querySelector(`[data-k="${CSS.escape(keepK.k)}"]`);
      if (el) { el.focus(); try { el.setSelectionRange(keepK.s, keepK.e); } catch {} }
    }
  }
  function memberInputSave(el) {
    const [kind, id, field] = el.dataset.k.split('|');
    if (kind === 't') {
      const t = (db.mteams || []).find((x) => x.id === id);
      if (t && t.name !== el.value) send({ k: 'mteamSet', id, value: el.value });
    } else {
      const m = (db.members || []).find((x) => x.id === id);
      if (m && (m[field] || '') !== el.value) send({ k: 'memberSet', id, field, value: el.value });
    }
  }
  $('#mteams').addEventListener('input', (e) => {
    const el = e.target;
    if (el.tagName === 'INPUT' && el.dataset.k) debounced('mb' + el.dataset.k, () => memberInputSave(el));
  });
  $('#mteams').addEventListener('focusout', (e) => { if (e.target.tagName === 'INPUT' && e.target.dataset.k) memberInputSave(e.target); });
  $('#mteams').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.target.blur(); });
  $('#mteams').addEventListener('change', (e) => {
    const el = e.target;
    if (el.tagName !== 'SELECT') return;
    const id = el.dataset.k.split('|')[1];
    if (el.value === '__edit') { renderMembers(); openRanksEditor(); return; }
    send({ k: 'memberSet', id, field: 'rank', value: el.value });
    renderMembers();
  });
  $('#mteams').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const team = b.closest('.mteam'), row = b.closest('.mrow');
    if (b.classList.contains('m-add')) {
      const tid = team.dataset.team;
      const last = (db.members || []).reduce((a, m, i) => (m.teamId === tid ? i : a), -1);
      const id = uid('m');
      const prev = last >= 0 ? db.members[last] : null;
      send({ k: 'memberAdd', member: { id, teamId: tid, abbr: '', rank: prev ? prev.rank : '', name: '' }, index: last >= 0 ? last + 1 : null });
      renderMembers();
      const el = $(`[data-k="m|${id}|abbr"]`); if (el) el.focus();
    } else if (b.classList.contains('mt-del')) {
      const t = (db.mteams || []).find((x) => x.id === team.dataset.team);
      const n = (db.members || []).filter((m) => m.teamId === team.dataset.team).length;
      if (n && !confirm(`"${t ? t.name : ''}" 팀과 구성원 ${n}명을 삭제할까요?`)) return;
      send({ k: 'mteamDel', id: team.dataset.team });
      renderMembers();
    } else if (row && b.dataset.mact) {
      const id = row.dataset.id;
      if (b.dataset.mact === 'del') send({ k: 'memberDel', id });
      else send({ k: 'memberMove', id, dir: b.dataset.mact === 'up' ? -1 : 1 });
      renderMembers();
    }
  });
  $('#mteamAddBtn').addEventListener('click', () => {
    const id = uid('t');
    send({ k: 'mteamAdd', team: { id, name: '새 팀' } });
    renderMembers();
    const el = $(`[data-k="t|${id}"]`); if (el) { el.focus(); el.select(); }
  });
  function openRanksEditor() {
    $('#ranksEdit').classList.remove('hidden');
    $('#ranksInput').value = ranksOf().join(', ');
    $('#ranksInput').focus();
  }
  $('#ranksBtn').addEventListener('click', openRanksEditor);
  $('#ranksCancel').addEventListener('click', () => $('#ranksEdit').classList.add('hidden'));
  function saveRanks() {
    const list = [...new Set($('#ranksInput').value.split(/[,\n]/).map((s) => s.trim()).filter(Boolean))];
    if (list.length) send({ k: 'ranks', list });
    $('#ranksEdit').classList.add('hidden');
    renderMembers();
  }
  $('#ranksSave').addEventListener('click', saveRanks);
  $('#ranksInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); saveRanks(); } else if (e.key === 'Escape') $('#ranksEdit').classList.add('hidden'); });

  // 카테고리는 칸을 눌렀을 때 뜨는 선택 창에서만 고른다 (하단 범례는 없앰)
  function renderLegend() {}

  // ---------- 상단 ----------
  $('#prevWeek').addEventListener('click', () => { focusMonday = addDays(focusMonday, -7); closePop(); renderSheet(); });
  $('#nextWeek').addEventListener('click', () => { focusMonday = addDays(focusMonday, 7); closePop(); renderSheet(); });
  $('#thisWeek').addEventListener('click', () => { focusMonday = mondayOf(new Date()); closePop(); renderSheet(); });
  $('#printBtn').addEventListener('click', () => (window.sbDesktop ? window.sbDesktop.printPreview() : window.print()));
  // PDF 공유 (휴대폰·태블릿): 인쇄와 같은 모양(A4 가로 한 장)으로 PDF 를 만들어 굿노트 등으로 보냄. share-pdf.js
  const shareBtn = $('#shareBtn');
  if (shareBtn && !window.sbDesktop && window.SBSharePdf && SBSharePdf.canShareFiles() && (matchMedia('(any-pointer: coarse)').matches || navigator.maxTouchPoints > 0)) {
    shareBtn.hidden = false; SBSharePdf.preload();
    shareBtn.addEventListener('click', () => SBSharePdf.sharePdf({ name: '주간스케줄_' + ymd(new Date()), title: 'SPACEBASE 주간 스케줄', paper: 'A4', scale: 2, margin: 7, fill: true,
      prepare: () => { fitPrint(); return $('#printBox'); }, cleanup: () => unfitPrint() }));
  }
  // 휴대폰(너비 720px 이하): 주간 스케줄은 보기만 되고(수정 막음), 표는 이번 주 열만 보인다
  const PHONE_LOCK = ['#sheet', '.memo', '.etc-memo', '.members'];
  function applyPhone() {
    const printing = document.body.classList.contains('printing');
    const on = !printing && window.innerWidth <= 720;
    if (document.body.classList.contains('phone') === on) return;
    document.body.classList.toggle('phone', on);
    PHONE_LOCK.forEach((q) => { const e = $(q); if (e) { if (on) e.setAttribute('inert', ''); else e.removeAttribute('inert'); } });
    if (on) { try { document.activeElement && document.activeElement.blur(); } catch {} }
    if (db) { renderSheet(); fitScreen(); placeThisWeekBox(); }
  }
  window.addEventListener('resize', applyPhone);
  applyPhone();
  // A4 가로 한 장에 맞게 자동 축소
  let printK = 1;
  function fitPrint() {
    const pageW = 1066, pageH = 714; // A4 가로(여백 제외) 인쇄 영역은 약 1070x741px. 아래 약 4% 여유를 둠 (프린터마다 조금씩 달라서 모자라면 2장이 됨)
    document.body.classList.add('printing');
    phoneUnbox();
    sel = null; paintSel();
    renderLists();
    document.body.style.zoom = 1;
    const page = $('.page');
    page.style.zoom = ''; screenZoom = 1;
    page.style.minHeight = ''; page.style.height = ''; page.style.overflow = '';
    const measure = () => {
      if (db) renderSheet(); // 인쇄용 칸 너비로 다시 그림
      page.style.width = $('#sheet').offsetWidth + 'px'; // 메모 등도 표 너비에 맞춤
      document.querySelectorAll('textarea[data-memo], textarea[data-team]').forEach(autoGrow);
      return [Math.max($('#sheet').scrollWidth, page.scrollWidth), page.scrollHeight];
    };
    printK = 1;
    let [w, h] = measure();
    if (w * (pageH / h) < pageW * 0.98) { // 높이에 맞추면 종이 오른쪽이 비는 경우: 칸 너비를 넓혀 가로도 꽉 채움 (글씨 크기는 그대로)
      printK = Math.min(1.7, pageW / (w * (pageH / h)));
      [w, h] = measure();
      if (w * (pageH / h) < pageW * 0.98 && printK < 1.7) { printK = Math.min(1.7, printK * pageW / (w * (pageH / h))); [w, h] = measure(); }
    }
    // 축소는 CSS zoom 대신 transform 으로 한다. 겉 상자(#printBox)의 크기를 처음부터 정확히 정해 두면,
    // 브라우저가 쪽 나누기를 어떻게 계산하든 문서 높이가 종이 안쪽 높이보다 작아서 빈 2쪽이 생길 수 없다.
    const z = Math.min(pageW / w, pageH / h, 1);
    let box = $('#printBox');
    if (!box) { box = document.createElement('div'); box.id = 'printBox'; page.parentNode.insertBefore(box, page); box.appendChild(page); }
    box.style.cssText = 'position:relative;overflow:hidden;break-inside:avoid;break-after:avoid;page-break-after:avoid;width:' + Math.floor(w * z) + 'px;height:' + pageH + 'px;';
    // 바닥글을 엑셀처럼 종이 맨 아래에. 높이를 고정해서 넘치는 부분은 잘라 낸다
    page.style.height = Math.ceil(pageH / z) + 'px'; page.style.overflow = 'hidden';
    page.style.transformOrigin = '0 0'; page.style.transform = 'scale(' + z + ')';
    placeThisWeekBox();
  }
  function unfitPrint() {
    document.body.classList.remove('printing'); renderLists();
    const page = $('.page'); const pb = $('#printBox'); if (pb) { pb.parentNode.insertBefore(page, pb); pb.remove(); } page.style.transform = ''; page.style.transformOrigin = ''; page.style.width = ''; page.style.minHeight = ''; page.style.height = ''; page.style.overflow = ''; printK = 1;
    if (db) renderSheet();
    document.querySelectorAll('textarea[data-memo], textarea[data-team]').forEach(autoGrow);
    placeThisWeekBox();
  }
  window.__fitPrint = fitPrint; window.__unfitPrint = unfitPrint; // 앱의 인쇄 미리보기에서 사용
  window.addEventListener('beforeprint', fitPrint);
  window.addEventListener('afterprint', unfitPrint);
  window.addEventListener('resize', placeThisWeekBox);
  // 표 크기가 바뀔 때마다 (글꼴 로딩, 스크롤바, 확대/축소 등) 빨간 박스 위치를 다시 맞춘다
  if (window.ResizeObserver) new ResizeObserver(() => placeThisWeekBox()).observe($('#sheet'));
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(placeThisWeekBox);
  // 자정이 지나면 오늘/금주 표시 갱신
  let lastDay = ymd(new Date());
  setInterval(() => { const d = ymd(new Date()); if (d !== lastDay) { const wasThis = ymd(focusMonday) === ymd(mondayOf(new Date(Date.now() - 864e5))); lastDay = d; if (wasThis) focusMonday = mondayOf(new Date()); if (db) renderSheet(); } }, 60000);

  let toastTimer;
  function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.remove('hidden'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.add('hidden'), 2500); }

  connect();
})();
