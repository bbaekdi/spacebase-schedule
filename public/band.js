// Band: 회사 게시판 (네이버 밴드 대신). 글·댓글은 Firebase board/ 에 저장, 회원(구글 로그인 + 관리자 승인)만 읽고 쓴다.
// 규칙: firebase/database.rules.json 의 board. 글은 지우면 deleted 표시만 남김 (휴지통은 다음 단계).
// - 프로젝트 게시판은 따로 운영(현장 방과 연결 없음). 현장 사진·A/S 글은 현장 고르기 = Site 에 등록된 현장(주간 스케줄 PROJECT 구분) → site(그 현장 id) + siteName 을 가진다.
//   (예전 글 중 site 가 프로젝트 글 id 인 것은 예전 방식 현장 방으로 계속 열림)
// - 익명게시판(cat anon): 글·댓글에 쓴 사람 번호·이름을 저장하지 않는다(관리자도 모름). 대신 올릴 때 만든 "삭제 열쇠"는 이 기기에만 두고 Firebase 에는 그 암호(dh)만 저장 → 쓴 사람은 이 기기에서만 지울 수 있다(worker/anon.js), 관리자는 삭제만 가능. 고치기·사진 없음.
// - A/S 글은 asState {status: new|doing|done, owner, by, at} — 회원 누구나 바꿀 수 있다.
// - 주소: band.html#site=<Site 현장 id> (현장 방), band.html#post=<글 id> (글 바로 열기)
(function () {
  const CATS = [
    { key: '', label: '전체' },
    { key: 'photo', label: '현장 사진' },
    { key: 'as', label: 'A/S' },
    { key: 'project', label: '프로젝트' },
    { key: 'notice', label: '공지글' },
    { key: 'request', label: '업데이트 요청' },
    { key: 'anon', label: '익명게시판' },
  ];
  const AS = { new: '접수', doing: '처리 중', done: '완료' };
  const catLabel = (k) => (CATS.find((c) => c.key === k) || {}).label || '';
  const $ = (s) => document.querySelector(s);
  const esc = WS.esc;
  const PAGE = 50;

  let me = null, db = null, posts = [], limit = PAGE, cat = '', query = '', openId = null, cmtRef = null;
  // 읽음 확인 · 휴지통
  let myReads = {}, trash = false, trashPosts = [], trashRef = null;
  const KEEP_DAYS = 30, NEW_DAYS = 14;
  // 익명게시판 도우미: 삭제 열쇠·읽음 표시는 이 기기(localStorage)에만 둔다. 글 번호도 시각이 안 드러나게 무작위로 만든다.
  const ANON_LS = 'bd_anon', ANON_READ = 'bd_anon_read';
  const anonStore = () => { try { return JSON.parse(localStorage.getItem(ANON_LS) || '{}'); } catch { return {}; } };
  const anonSave = (k, v) => { try { const o = anonStore(); o[k] = v; localStorage.setItem(ANON_LS, JSON.stringify(o)); } catch {} };
  const anonGet = (k) => anonStore()[k] || '';
  const anonReadSet = () => { try { return JSON.parse(localStorage.getItem(ANON_READ) || '{}'); } catch { return {}; } };
  const anonMarkRead = (id) => { try { const o = anonReadSet(); o[id] = 1; localStorage.setItem(ANON_READ, JSON.stringify(o)); } catch {} };
  const hexRand = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'[b % 58]).join('');
  const sha256hex = async (t) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, '0')).join('');
  let srvOff = 0; // 서버 시계와의 차이 (익명 글 시각을 서버 규칙에 맞게 뭉뚱그리려고)
  const srvNow = () => Date.now() + srvOff;
  const isNew = (p) => {
    if (!me) return false;
    if (p.cat === 'anon') return !anonReadSet()[p.id] && !anonGet('p:' + p.id) && Date.now() - p.at < NEW_DAYS * 864e5;
    return !myReads[p.id] && p.uid !== me.uid && Date.now() - p.at < NEW_DAYS * 864e5;
  };
  const authorName = (p) => (p.cat === 'anon' ? '익명' : p.name);
  let sched = { projects: [], groups: [] }; // 주간 스케줄(= Site 에 등록된 현장) 읽기만
  let folderSort = 'at', photoPosts = [], photoRef = null, folderName = null, wantPhoto = false; // 현장 사진 폴더 보기
  let projects = {}, staff = [], site = null, sitePosts = [], siteRef = null, asOpenOnly = false;
  try { cat = sessionStorage.getItem('bd_cat') || ''; asOpenOnly = sessionStorage.getItem('bd_asopen') === '1'; } catch {}

  // ---------- 사진 (회사 구글 드라이브, 중계 worker/drive.js) ----------
  const API = String(window.SB_BAND_API || '').replace(/\/$/, '');
  const MAX_PH = 30;
  let driveReady = false;
  const idToken = () => firebase.auth().currentUser.getIdToken();
  const kstDay = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  const phList = (p) => (Array.isArray(p.photos) ? p.photos : Object.values(p.photos || {})).filter((x) => x && x.id);
  const docList = (p) => (Array.isArray(p.docs) ? p.docs : Object.values(p.docs || {})).filter((x) => x && x.id && x.n);
  async function checkDrive() {
    if (!API) return false;
    try { driveReady = !!(await (await fetch(API + '/drive/status')).json()).ready; } catch { driveReady = false; }
    return driveReady;
  }
  // 올리기 전에 휴대폰 안에서 줄이기: 긴 쪽 1920픽셀, JPEG (보통 300~500KB)
  async function shrink(file) {
    let bmp;
    try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch { bmp = await new Promise((res, rej) => { const u = URL.createObjectURL(file), im = new Image(); im.onload = () => { URL.revokeObjectURL(u); res(im); }; im.onerror = () => { URL.revokeObjectURL(u); rej(new Error('사진을 읽지 못했어요')); }; im.src = u; }); }
    const w0 = bmp.width || bmp.naturalWidth, h0 = bmp.height || bmp.naturalHeight, k = Math.min(1, 1920 / Math.max(w0, h0));
    const w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(bmp, 0, 0, w, h);
    if (bmp.close) bmp.close();
    const toBlob = (q) => new Promise((r) => c.toBlob(r, 'image/jpeg', q));
    let q = 0.8, blob = await toBlob(q);
    while (blob && blob.size > 700 * 1024 && q > 0.45) { q -= 0.1; blob = await toBlob(q); }
    if (!blob) throw new Error('사진을 줄이지 못했어요');
    return { blob, w, h };
  }
  // 사진 보기: 로그인한 회원만 (중계가 확인). 받은 사진은 이 화면 안에서만 기억.
  const phCache = new Map(), phQ = []; let phActive = 0;
  function photoUrl(id) {
    if (phCache.has(id)) return phCache.get(id);
    const pr = new Promise((res, rej) => { phQ.push({ id, res, rej }); phPump(); });
    phCache.set(id, pr); pr.catch(() => phCache.delete(id));
    return pr;
  }
  function phPump() {
    while (phActive < 4 && phQ.length) {
      const j = phQ.shift(); phActive++;
      (async () => {
        try {
          const r = await fetch(`${API}/drive/photo/${encodeURIComponent(j.id)}`, { headers: { Authorization: 'Bearer ' + (await idToken()) } });
          if (!r.ok) throw new Error('사진 ' + r.status);
          j.res(URL.createObjectURL(await r.blob()));
        } catch (e) { j.rej(e); } finally { phActive--; phPump(); }
      })();
    }
  }
  const phIO = 'IntersectionObserver' in window ? new IntersectionObserver((ents) => ents.forEach((en) => { if (en.isIntersecting) { phIO.unobserve(en.target); phLoad(en.target); } }), { rootMargin: '300px' }) : null;
  function phLoad(img) {
    const box = img.closest('.bd-phi');
    photoUrl(img.dataset.ph).then((u) => { img.src = u; if (box) { box.classList.add('loaded'); box.classList.remove('err'); } }).catch(() => { if (box) box.classList.add('err'); });
  }
  function hydrate(root) { root.querySelectorAll('img[data-ph]:not([src])').forEach((img) => (phIO ? phIO.observe(img) : phLoad(img))); }
  // 글 카드(작게 4장까지) / 글 보기(전부)
  function phGrid(p, big) {
    const L = phList(p); if (!L.length) return '';
    const shown = big ? L : L.slice(0, 4);
    return `<div class="bd-ph ${big ? 'big' : 'n' + Math.min(L.length, 4)}">${shown.map((x, i) => `<button type="button" class="bd-phi" data-pi="${i}" aria-label="사진 ${i + 1} 크게 보기" title="${esc((x.w && x.h ? x.w + '×' + x.h : '') + (x.s ? ' · ' + kbs(+x.s) : ''))}"><img data-ph="${esc(x.id)}" alt="">${!big && i === 3 && L.length > 4 ? `<span class="more">+${L.length - 3}</span>` : ''}</button>`).join('')}</div>`;
  }
  // 첨부한 파일: 글 보기에서는 받기 버튼, 카드에서는 개수만
  function docBox(p, big) {
    const L = docList(p); if (!L.length) return '';
    if (!big) return `<div class="bd-docchip">📎 파일 ${L.length}개</div>`;
    return `<div class="bd-docs">${L.map((x) => `<button type="button" class="bd-doc" data-doc="${esc(x.id)}" data-n="${esc(x.n)}" title="눌러서 받기">📎 <span>${esc(x.n)}</span>${x.s ? `<small>${kbs(+x.s)}</small>` : ''}</button>`).join('')}</div>`;
  }
  async function downloadDoc(btn) {
    const old = btn.classList.contains('busy'); if (old) return;
    btn.classList.add('busy');
    try {
      const r = await fetch(`${API}/drive/doc/${encodeURIComponent(btn.dataset.doc)}?n=${encodeURIComponent(btn.dataset.n)}`, { headers: { Authorization: 'Bearer ' + (await idToken()) } });
      if (!r.ok) throw new Error('파일 ' + r.status);
      const u = URL.createObjectURL(await r.blob()), a = document.createElement('a');
      a.href = u; a.download = btn.dataset.n; a.style.display = 'none'; document.body.append(a); a.click(); setTimeout(() => { a.remove(); URL.revokeObjectURL(u); }, 10000);
    } catch (e) { alert('파일을 받지 못했어요: ' + e.message); }
    finally { btn.classList.remove('busy'); }
  }
  // 사진만 올린 글은 글 칸이 비어 있음. (예전에 자동으로 들어갔던 "사진 18장" 글은 안 보이게)
  const bodyText = (p) => (phList(p).length && /^사진 \d+장$/.test(String(p.text || '').trim()) ? '' : p.text || '');
  const kbs = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + 'MB' : Math.round(n / 1024) + 'KB');
  // 이모티콘 반응: board/posts/<글>/react/<내 uid> = {e, n, at}. 한 사람이 하나, 다시 누르면 취소.
  // 그림 반응(스티커): 저장할 때는 짧은 이름(:s1: …, 규칙상 8자 이하)만 쓰고, 화면에서 그림(public/reactions/)으로 바꿔 보여 준다.
  const STICKERS = { ':s1:': ['응원', 'reactions/s1.png'], ':s2:': ['머핀', 'reactions/s2.png'], ':s3:': ['훌라', 'reactions/s3.png'] };
  const EMOJIS = ['👍', '❤️', '😍', '😋', '👏', '😮', '😢', '🔥', '🙏', '💪', '🎉', '😂', ...Object.keys(STICKERS)];
  const emo = (e) => (STICKERS[e] ? `<img class="bd-st" src="${STICKERS[e][1]}" alt="${STICKERS[e][0]}" draggable="false">` : e);
  const emoTxt = (e) => (STICKERS[e] ? `[${STICKERS[e][0]}]` : e);
  const reactList = (p) => Object.entries(p.react || {}).map(([uid, v]) => ({ uid, e: v && v.e, n: (v && v.n) || '', at: (v && v.at) || 0 })).filter((x) => x.e).sort((a, b) => a.at - b.at);
  const myReact = (p) => (me && p.react && p.react[me.uid] && p.react[me.uid].e) || '';
  const rxCount = (L) => { const by = {}; L.forEach((x) => (by[x.e] = (by[x.e] || 0) + 1)); return Object.entries(by).sort((a, b) => b[1] - a[1]); };
  function rxSummary(p) {
    const L = reactList(p); if (!L.length) return '';
    return `<span class="bd-rx" title="${p.cat === 'anon' ? '' : esc(L.map((x) => x.n + ' ' + emoTxt(x.e)).join(', '))}">${rxCount(L).slice(0, 3).map(([e]) => emo(e)).join('')} <b>${L.length}</b></span>`;
  }
  function rxBox(p) {
    const L = reactList(p), mine = myReact(p);
    return `<div class="bd-rxbox"><div class="bd-rxbar">${EMOJIS.map((e) => `<button type="button" class="${mine === e ? 'on' : ''}" data-rxe="${e}" aria-label="${emoTxt(e)} 반응">${emo(e)}</button>`).join('')}</div>
      ${L.length ? `<div class="bd-rxsum2">${rxCount(L).map(([e, n]) => `<span>${emo(e)} ${n}</span>`).join('')}</div>${p.cat === 'anon' ? '' : `<div class="bd-rxnames">${L.map((x) => `${esc(x.n)} ${emo(x.e)}`).join(' · ')}</div>`}` : '<div class="bd-rxnames">이모티콘을 눌러 반응을 남겨 보세요. 다시 누르면 취소돼요.</div>'}</div>`;
  }
  function setReact(id, e) {
    const p = findPost(id); if (!p || !me) return;
    const ref = db.ref('board/posts/' + id + '/react/' + me.uid);
    (myReact(p) === e ? ref.remove() : ref.set({ e, n: me.name, at: Date.now() })).catch((er) => alert('반응을 남기지 못했어요: ' + er.message));
  }
  let rxEl = null;
  const closeRx = () => { if (rxEl) { rxEl.remove(); rxEl = null; } };
  function openRx(anchor, id) {
    closeRx();
    const p = findPost(id); if (!p) return;
    rxEl = document.createElement('div'); rxEl.className = 'bd-rxpop';
    rxEl.innerHTML = EMOJIS.map((e) => `<button type="button" class="${myReact(p) === e ? 'on' : ''}" data-e="${e}" aria-label="${emoTxt(e)} 반응">${emo(e)}</button>`).join('');
    rxEl.onclick = (ev) => { const b = ev.target.closest('[data-e]'); if (b) { setReact(id, b.dataset.e); closeRx(); } };
    document.body.append(rxEl);
    const r = anchor.getBoundingClientRect(), w = rxEl.offsetWidth, h = rxEl.offsetHeight;
    rxEl.style.left = Math.max(8, Math.min(r.right - w, innerWidth - w - 8)) + 'px';
    rxEl.style.top = (r.top - h - 8 < 8 ? r.bottom + 8 : r.top - h - 8) + 'px';
  }
  document.addEventListener('click', (e) => { if (rxEl && !e.target.closest('.bd-rxpop') && !e.target.closest('[data-rxb]')) closeRx(); });
  window.addEventListener('scroll', closeRx, true);
  // 크게 보기: 밀어서(또는 ‹ ›, 방향키) 넘기기
  const dLB = $('#dlgPhoto'); let lb = { ids: [], i: 0 };
  function openLB(p, i) {
    lb = { ids: phList(p).map((x) => x.id), of: phList(p).map((x) => (x.pid ? { pid: x.pid, cat: x.cat } : { pid: p.id, cat: p.cat })), i: Math.max(0, i) };
    if (!lb.ids.length) return;
    dLB.classList.toggle('one', lb.ids.length === 1);
    if (!dLB.open) dLB.showModal();
    lbShow();
  }
  function lbShow() {
    const id = lb.ids[lb.i], img = $('#lbImg'), msg = $('#lbMsg');
    $('#lbCnt').textContent = `${lb.i + 1} / ${lb.ids.length}`;
    zReset(); img.removeAttribute('src'); msg.textContent = '불러오는 중…';
    pinPhoto();
    photoUrl(id).then((u) => { if (lb.ids[lb.i] === id) { img.src = u; msg.textContent = ''; } }).catch(() => { if (lb.ids[lb.i] === id) msg.textContent = '사진을 불러오지 못했어요'; });
    [lb.i - 1, lb.i + 1].forEach((j) => { if (lb.ids[j]) photoUrl(lb.ids[j]).catch(() => {}); });
  }
  const lbGo = (d) => { const n = lb.i + d; if (n < 0 || n >= lb.ids.length) return; lb.i = n; lbShow(); };
  dLB.addEventListener('click', (e) => {
    if (e.target.closest('[data-lbx]') || e.target === dLB || e.target.classList.contains('bd-lbimg')) return dLB.close();
    const b = e.target.closest('[data-lb]'); if (b) lbGo(+b.dataset.lb);
  });
  dLB.addEventListener('keydown', (e) => { if (e.target.matches('input')) return; if (e.key === 'ArrowLeft') lbGo(-1); if (e.key === 'ArrowRight') lbGo(1); });
  // 사진 크게 보기: 두 손가락으로 확대·축소, 확대한 뒤에는 한 손가락으로 움직이기, 두 번 누르면 확대/원래대로. 확대 안 했을 때 옆으로 밀면 앞뒤 사진.
  // (사이트 다른 화면은 확대·축소가 막혀 있고, 사진만 됨)
  const Z = { s: 1, x: 0, y: 0 };
  const lbImgEl = () => $('#lbImg');
  const zApply = () => { const w = $('#lbWrap'); w.style.transform = Z.s === 1 && !Z.x && !Z.y ? '' : `translate(${Z.x}px, ${Z.y}px) scale(${Z.s})`; w.style.setProperty('--z', Z.s); };
  const zReset = () => { Z.s = 1; Z.x = 0; Z.y = 0; zApply(); };
  {
    let x0 = null, pinch = null, pan = null, lastTap = 0, gesture = false;
    const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    dLB.addEventListener('touchstart', (e) => {
      if (e.touches.length === 2) { pinch = { d: dist(e.touches), s: Z.s }; x0 = null; pan = null; gesture = true; return; }
      if (e.touches.length === 1) {
        const t = e.touches[0];
        if (Z.s > 1) pan = { x: t.clientX, y: t.clientY, ox: Z.x, oy: Z.y };
        x0 = Z.s === 1 ? t.clientX : null;
        if (e.target === lbImgEl() && !pinning) { const n = Date.now(); if (n - lastTap < 300) { Z.s === 1 ? (Z.s = 2.5, Z.x = 0, Z.y = 0) : zReset(); zApply(); lastTap = 0; x0 = null; } else lastTap = n; }
      }
    }, { passive: true });
    dLB.addEventListener('touchmove', (e) => {
      if (pinch && e.touches.length === 2) { e.preventDefault(); Z.s = Math.min(5, Math.max(1, pinch.s * dist(e.touches) / pinch.d)); if (Z.s === 1) { Z.x = 0; Z.y = 0; } zApply(); }
      else if (pan && e.touches.length === 1 && Z.s > 1) { e.preventDefault(); Z.x = pan.ox + e.touches[0].clientX - pan.x; Z.y = pan.oy + e.touches[0].clientY - pan.y; zApply(); }
    }, { passive: false });
    dLB.addEventListener('touchend', (e) => {
      if (e.touches.length === 0 && pinch) { pinch = null; if (Z.s < 1.05) zReset(); setTimeout(() => { gesture = false; }, 50); x0 = null; return; }
      if (e.touches.length) return;
      pan = null;
      if (x0 === null || gesture || Z.s > 1) { x0 = null; return; }
      const dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 50) lbGo(dx < 0 ? 1 : -1);
    });
  }
  // ---------- 사진 핀 (현장 사진만): 핀 = 자리 {ph, x, y} 가 붙은 댓글. 삭제·권한은 댓글 규칙 그대로 ----------
  let pinning = false, pinAt = null, pinOn = null, pinRef = null, pinFn = null, pinList = [];
  const pinsOf = (list, ph) => list.filter((c) => c.pin && c.pin.ph === ph);
  const pinPost = () => (lb.of[lb.i] && lb.of[lb.i].cat === 'photo' ? lb.of[lb.i].pid : null);
  // 댓글 목록의 "📍 사진 2 · 1" 단추 (사진을 글에서 뺐으면 안 보임)
  function pinTag(p, c) {
    const i = c.pin ? phList(p).findIndex((x) => x.id === c.pin.ph) : -1;
    return i < 0 ? '' : `<button type="button" class="bd-cpin" data-cpin="${esc(c.id)}">📍 ${phList(p).length > 1 ? `사진 ${i + 1} · ` : ''}핀 ${pinsOf(cmts, c.pin.ph).findIndex((x) => x.id === c.id) + 1}</button>`;
  }
  function pinReset() { pinning = false; pinAt = null; $('#lbText').value = ''; }
  function pinListen(pid) {
    if (pinRef && pinRef.key === pid) return;
    if (pinRef) pinRef.off('value', pinFn);
    pinRef = null; pinList = [];
    if (!pid) return;
    pinRef = db.ref('board/comments/' + pid);
    pinFn = pinRef.on('value', (s) => { const out = []; s.forEach((c) => { out.push({ id: c.key, ...c.val() }); }); pinList = out.sort((a, b) => a.at - b.at); drawPins(); });
  }
  function pinPhoto(show) { pinReset(); pinOn = show || null; pinListen(pinPost()); drawPins(); }
  function drawPins() {
    const L = pinsOf(pinList, lb.ids[lb.i]), at = (x, y) => `left:${x * 100}%;top:${y * 100}%`;
    // 지우기: 쓴 사람 + 관리자 (서버 규칙도 같음). 휴지통은 고른 핀의 말풍선 안에
    const trash = '<button type="button" class="bd-pindel" data-pindel aria-label="핀 삭제" title="핀 삭제"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg></button>';
    $('#lbPins').innerHTML = L.map((c, n) => {
      const on = c.id === pinOn, mine = on && me && (c.uid === me.uid || me.admin);
      return `<div class="bd-pinat ${on ? 'on' : ''}" style="${at(c.pin.x, c.pin.y)}"><button type="button" class="bd-pin ${on ? 'on' : ''}" data-pin="${esc(c.id)}" aria-label="핀 ${n + 1}: ${esc(c.text)}">${n + 1}</button><div class="bd-pintip ${c.pin.x > 0.5 ? 'left' : ''}" data-pin="${esc(c.id)}"><span>${on ? `<b>${esc(c.name || '')}</b> <small>${ago(c.at)}</small><br>` : ''}${esc(c.text)}</span>${mine ? trash : ''}</div></div>`;
    }).join('') + (pinAt ? `<span class="bd-pin new" style="${at(pinAt.x, pinAt.y)}">+</span>` : '');
    $('#lbPinBtn').classList.toggle('hidden', !pinPost());
    $('#lbPinBtn').textContent = pinning ? '✕ 핀 그만' : '📍 핀 찍기';
    $('#lbPins').classList.toggle('adding', pinning); // 핀을 찍는 중에는 말풍선이 누르기를 가로채지 않음
    $('#lbNote').textContent = pinning && !pinAt ? '확인할 곳을 눌러 주세요' : '';
    $('#lbPinForm').classList.toggle('hidden', !pinAt);
  }
  $('#lbPinBtn').onclick = () => { const on = !pinning; pinReset(); pinning = on; pinOn = null; drawPins(); };
  $('#lbImg').addEventListener('click', (e) => {
    if (!pinning) { if (pinOn) { pinOn = null; drawPins(); } return; }
    const r = e.target.getBoundingClientRect(), f = (v) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000;
    pinAt = { x: f((e.clientX - r.left) / r.width), y: f((e.clientY - r.top) / r.height) };
    drawPins(); $('#lbText').focus();
  });
  $('#lbPins').onclick = async (e) => {
    if (e.target.closest('[data-pindel]')) {
      const pid = pinPost(), cid = pinOn; if (!pid || !cid || !confirm('이 핀을 삭제할까요?')) return;
      try { await removeComment(pid, cid); pinOn = null; drawPins(); }
      catch (er) { alert('삭제하지 못했어요: ' + er.message); }
      return;
    }
    const b = e.target.closest('[data-pin]'); if (b && !pinning) { pinReset(); pinOn = b.dataset.pin; drawPins(); }
  };
  async function removeComment(id, cid) {
    await db.ref('board/comments/' + id + '/' + cid).remove();
    db.ref('board/posts/' + id + '/commentCount').transaction((n) => Math.max(0, (n || 1) - 1));
  }
  $('#lbPinForm').onsubmit = async (e) => {
    e.preventDefault();
    const text = $('#lbText').value.trim(), pid = pinPost(); if (!text || !pinAt || !pid) return;
    const pin = { ph: lb.ids[lb.i], ...pinAt }, btn = e.submitter; if (btn) btn.disabled = true;
    try { const id = await addComment(pid, text, pin); pinReset(); pinOn = id; drawPins(); }
    catch (er) { alert('핀을 저장하지 못했어요: ' + er.message); }
    finally { if (btn) btn.disabled = false; }
  };
  dLB.addEventListener('close', () => { pinReset(); pinListen(null); });
  // 이름 있는 댓글 (핀도 같은 길)
  async function addComment(id, text, pin) {
    const now = Date.now(), ref = db.ref('board/comments/' + id).push();
    await ref.set({ uid: me.uid, name: me.name, text, at: now, ...(pin ? { pin } : {}) });
    db.ref('board/posts/' + id + '/commentCount').transaction((n) => (n || 0) + 1);
    db.ref('board/posts/' + id + '/lastAt').set(now);
    return ref.key;
  }

  // 글을 완전히 지울 때 드라이브의 사진도 휴지통으로 (실패해도 글 지우기는 계속)
  async function dropPhotos(id) {
    if (!API) return;
    try { await fetch(API + '/drive/trash', { method: 'POST', headers: { Authorization: 'Bearer ' + (await idToken()), 'Content-Type': 'application/json' }, body: JSON.stringify({ post: id }) }); } catch {}
  }

  function ago(t) {
    const s = (Date.now() - t) / 1000;
    if (s < 60) return '방금';
    if (s < 3600) return Math.floor(s / 60) + '분 전';
    if (s < 86400) return Math.floor(s / 3600) + '시간 전';
    const d = new Date(t), now = new Date();
    const opt = { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric' };
    if (d.getFullYear() !== now.getFullYear()) opt.year = 'numeric';
    return d.toLocaleDateString('ko-KR', opt) + ' ' + WS.hm(d);
  }
  // 찾는 글자에 노란 표시 (글자를 먼저 나눈 뒤 각각 안전하게 바꿈)
  const mark = (raw) => {
    raw = String(raw == null ? '' : raw);
    if (!query) return esc(raw);
    const re = new RegExp('(' + query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi');
    return raw.split(re).map((part, i) => (i % 2 ? '<mark>' + esc(part) + '</mark>' : esc(part))).join('');
  };
  const canEdit = (p) => me && p.cat !== 'anon' && (p.uid === me.uid || me.admin);
  const asStatus = (p) => (p.asState && p.asState.status) || 'new';
  const ICON_CMT = '<svg class="si" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5h14a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-8l-5 4v-4H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/></svg>';
  const ICON_PIN = '<svg class="si" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11z"/><circle cx="12" cy="10" r="2.2"/></svg>';
  const siteChip = (p) => (p.site && p.siteName ? `<a class="bd-site" href="#site=${encodeURIComponent(p.site)}" title="현장 방 열기">${ICON_PIN}${mark(p.siteName)}</a>`
    : p.siteName && p.cat !== 'project' ? `<span class="bd-site plain">${ICON_PIN}${mark(p.siteName)}</span>` : '');
  const asBadge = (p) => {
    if (p.cat !== 'as' && p.cat !== 'request') return '';
    const o = String((p.asState && p.asState.owner) || '').split(',').map((s) => s.trim()).filter(Boolean);
    return `<span class="bd-as ${asStatus(p)}">${AS[asStatus(p)]}${o.length ? ' · ' + esc(o[0]) + (o.length > 1 ? ` 외 ${o.length - 1}명` : '') : ''}</span>`;
  };

  // ---------- 목록 ----------
  function drawCats() {
    const list = site ? CATS.filter((c) => ['', 'photo', 'as'].includes(c.key)) : CATS;
    $('#cats').innerHTML = list.map((c) => `<button type="button" data-k="${c.key}" class="${c.key === cat ? 'on' : ''}">${c.label}</button>`).join('')
      + (cat === 'as' ? `<label class="bd-toggle"><input type="checkbox" id="asOpen" ${asOpenOnly ? 'checked' : ''}> 안 끝난 A/S만</label>` : '');
    const t = $('#asOpen');
    if (t) t.onchange = () => { asOpenOnly = t.checked; try { sessionStorage.setItem('bd_asopen', asOpenOnly ? '1' : ''); } catch {} drawList(); };
  }
  $('#cats').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    cat = b.dataset.k; folderName = null; if (!site) try { sessionStorage.setItem('bd_cat', cat); } catch {}
    drawCats(); drawList();
  };
  let qt = 0;
  $('#q').oninput = () => { clearTimeout(qt); qt = setTimeout(() => { query = $('#q').value.trim(); drawList(); }, 150); };

  function card(p) {
    const pj = p.cat === 'project';
    return `
      <article class="bd-post" data-id="${esc(p.id)}" tabindex="0">
        <div class="bd-meta">${isNew(p) ? '<span class="bd-new">새 글</span>' : ''}<span class="bd-chip ${esc(p.cat)}">${catLabel(p.cat)}</span>${asBadge(p)}<b>${p.cat === 'anon' ? '익명' : mark(p.name)}</b><span>${ago(p.at)}${p.editedAt || p.edited ? ' · 수정됨' : ''}</span></div>
        ${pj ? `<div class="bd-ptitle">${mark(p.siteName)}</div>` : p.title ? `<div class="bd-ptitle">${mark(p.title)}</div>` : siteChip(p) ? `<div class="bd-sitebar">${siteChip(p)}</div>` : ''}
        ${bodyText(p) ? `<div class="bd-text">${mark(bodyText(p))}</div>` : ''}
        ${phGrid(p, false)}
        ${docBox(p, false)}
        <div class="bd-foot"><span>${ICON_CMT}댓글 ${p.commentCount || 0}</span>${rxSummary(p)}<button class="bd-rxb ${myReact(p) ? 'on' : ''}" type="button" data-rxb title="이모티콘 반응 남기기">${myReact(p) || '😊'}<small>반응</small></button></div>
      </article>`;
  }

  function drawList() {
    if (trash) return drawTrash();
    if (!site && cat === 'photo' && !query && !folderName) return drawFolders();
    const q = query.toLowerCase();
    const base = site ? sitePosts : folderName != null && cat === 'photo' ? photoPosts.filter((x) => (x.siteName || '') === folderName && !x.site) : posts;
    const shown = base.filter((p) => !p.deleted && (cat ? p.cat === cat : p.cat !== 'attend') && !(cat === 'as' && asOpenOnly && asStatus(p) === 'done')
      && (!q || ((p.title || '') + ' ' + (p.text || '') + ' ' + (p.name || '') + ' ' + (p.siteName || '') + ' ' + ((p.asState && p.asState.owner) || '')).toLowerCase().includes(q)));
    $('#msg').textContent = query ? `"${query}" 찾은 글 ${shown.length}개` + (!site && posts.length >= limit ? ' (최근 글에서 찾았어요. 아래 "이전 글 더 보기"를 누르면 더 찾아요)' : '') : '';
    $('#more').classList.toggle('hidden', !!site || posts.length < limit);
    if (!shown.length) {
      const where = site ? '이 현장에' : cat ? catLabel(cat) + ' 게시판에' : '';
      $('#list').innerHTML = `<div class="bd-empty">${query ? '찾는 글이 없어요.' : cat === 'as' && asOpenOnly ? '안 끝난 A/S 가 없어요. 👍' : `${where} 아직 글이 없어요.<br>오른쪽 아래 <b>글쓰기</b>로 첫 글을 올려 보세요.`}</div>`;
      return;
    }
    if (cat === 'photo' && !query && (site || folderName != null)) return drawAlbum(shown);
    $('#list').innerHTML = shown.map(card).join('');
    hydrate($('#list'));
  }
  const ym = (t) => { const d = new Date(t + 9 * 3600e3); return `${d.getUTCFullYear()}년 ${d.getUTCMonth() + 1}월`; };
  const dayLabel = (t) => { const d = new Date(t + 9 * 3600e3); return `${d.getUTCFullYear()}년 ${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 (${'일월화수목금토'[d.getUTCDay()]})`; };
  // 현장 폴더 안: 사진 / 문서 / 글 (밴드 사진첩처럼 모아보기)
  let albTab = 't', albPh = [];
  function drawAlbum(shown) {
    const ph = [], dc = [];
    shown.forEach((p) => { phList(p).forEach((x) => ph.push({ x, p })); docList(p).forEach((x) => dc.push({ x, p })); });
    albPh = ph.map((o) => ({ ...o.x, pid: o.p.id, cat: o.p.cat }));
    const tabs = [['t', `글 ${shown.length}`], ['p', `사진 ${ph.length}`], ['d', `문서 ${dc.length}`]];
    let last = '', body = '';
    const day = (t) => { const d = dayLabel(t), h = d !== last ? `<div class="bd-day">${d}</div>` : ''; last = d; return h; };
    if (albTab === 'p') {
      body = ph.length ? ph.map((o, i) => (i && o.p === ph[i - 1].p ? '' : (i ? '</div>' : '') + day(o.p.at) + '<div class="bd-agrid">') + `<button type="button" class="bd-phi" data-ai="${i}" aria-label="사진 크게 보기"><img data-ph="${esc(o.x.id)}" alt=""></button>`).join('') + '</div>' : '<div class="bd-empty">아직 올린 사진이 없어요.</div>';
    } else if (albTab === 'd') {
      body = dc.length ? dc.map((o) => day(o.p.at) + `<div class="bd-docrow"><button type="button" class="bd-doc" data-doc="${esc(o.x.id)}" data-n="${esc(o.x.n)}" title="눌러서 받기">📎 <span>${esc(o.x.n)}</span>${o.x.s ? `<small>${kbs(+o.x.s)}</small>` : ''}</button><small class="who">${esc(o.p.name || '')}</small></div>`).join('') : '<div class="bd-empty">올라온 문서(엑셀)가 없어요.</div>';
    } else body = shown.map((p) => day(p.at) + card(p)).join('');
    $('#list').innerHTML = (!site ? '<button type="button" class="bd-link bd-fback" data-fback>‹ 현장 폴더로</button>' : '')
      + `<div class="bd-atabs">${tabs.map((t) => `<button type="button" data-at="${t[0]}" class="${t[0] === albTab ? 'on' : ''}">${t[1]}</button>`).join('')}</div>` + body;
    hydrate($('#list'));
  }
  // 현장 사진 탭: 현장별 폴더 (사진 올리면 자동으로 그 현장 폴더에 모임)
  function drawFolders() {
    $('#msg').textContent = ''; $('#more').classList.add('hidden');
    const g = new Map();
    photoPosts.forEach((p) => {
      if (p.deleted) return;
      const k = p.site || 'n:' + (p.siteName || ''), o = g.get(k) || { id: p.site || '', name: p.siteName || '현장 미지정', n: 0, ph: 0, dc: 0, at: 0, thumb: '', tat: 0 };
      o.n++; const L = phList(p); o.ph += L.length; o.dc += docList(p).length;
      if (p.at > o.at) o.at = p.at;
      if (L.length && p.at > o.tat) { o.tat = p.at; o.thumb = L[0].id; }
      if (p.site && p.siteName) o.name = p.siteName;
      g.set(k, o);
    });
    const arr = [...g.values()].sort((a, b) => (folderSort === 'name' ? a.name.localeCompare(b.name, 'ko') : b.at - a.at));
    if (!arr.length) { $('#list').innerHTML = '<div class="bd-empty">아직 현장 사진 글이 없어요.<br>오른쪽 아래 <b>글쓰기</b>로 사진을 올리면 현장별 폴더가 만들어져요.</div>'; return; }
    $('#list').innerHTML = `<div class="bd-fhead"><b>현장 앨범 ${arr.length}</b><span class="bd-fsort"><button type="button" data-fsort="at" class="${folderSort === 'at' ? 'on' : ''}">업데이트 순</button><button type="button" data-fsort="name" class="${folderSort === 'name' ? 'on' : ''}">이름 순</button></span></div><div class="bd-folders">${arr.map((o) => `<button type="button" class="bd-folder" data-fid="${esc(o.id)}" data-fname="${esc(o.id ? '' : o.name === '현장 미지정' ? '' : o.name)}">
      <span class="fth">${o.thumb ? `<img data-ph="${esc(o.thumb)}" alt="">` : '<span class="fic">📁</span>'}</span>
      <span class="fnm">${esc(o.name)}</span><span class="fmeta">${ym(o.at)} · ${o.ph}장${o.dc ? ` · 문서 ${o.dc}` : ''}</span></button>`).join('')}</div>`;
    hydrate($('#list'));
  }
  function listenPhotos() {
    if (photoRef) photoRef.off();
    photoRef = db.ref('board/posts').orderByChild('cat').equalTo('photo');
    photoRef.on('value', (s) => {
      const out = []; s.forEach((c) => { out.push({ id: c.key, ...c.val() }); });
      photoPosts = out.sort((a, b) => b.at - a.at);
      if (!site && cat === 'photo') drawList();
    });
  }
  $('#list').onclick = (e) => {
    const at = e.target.closest('[data-at]'); if (at) { albTab = at.dataset.at; drawList(); return; }
    const ai = e.target.closest('[data-ai]'); if (ai) return openLB({ photos: albPh }, +ai.dataset.ai);
    const so = e.target.closest('[data-fsort]'); if (so) { folderSort = so.dataset.fsort; drawFolders(); return; }
    const fb = e.target.closest('[data-fback]'); if (fb) { folderName = null; drawList(); window.scrollTo(0, 0); return; }
    const fo = e.target.closest('.bd-folder');
    if (fo) {
      if (fo.dataset.fid) { wantPhoto = true; albTab = 't'; location.hash = '#site=' + encodeURIComponent(fo.dataset.fid); }
      else { folderName = fo.dataset.fname || ''; albTab = 't'; drawList(); window.scrollTo(0, 0); }
      return;
    }
    const tb = e.target.closest('[data-tr]'); if (tb) return trashAct(tb.dataset.tr, tb.closest('.bd-post').dataset.id);
    if (trash) return;
    if (e.target.closest('a')) return; // 현장 칩·현장 방 링크
    const rb = e.target.closest('[data-rxb]'); if (rb) { const ra = rb.closest('.bd-post'); if (ra) openRx(rb, ra.dataset.id); return; }
    const ph = e.target.closest('.bd-phi');
    if (ph) { const pa = ph.closest('.bd-post'), pp = pa && findPost(pa.dataset.id); if (pp) return openLB(pp, +ph.dataset.pi); }
    const a = e.target.closest('.bd-post'); if (a) openPost(a.dataset.id);
  };
  $('#list').onkeydown = (e) => { if (e.key === 'Enter' && !e.target.closest('a')) { const a = e.target.closest('.bd-post'); if (a) openPost(a.dataset.id); } };
  $('#more').onclick = () => { limit += PAGE; listen(); };

  const findPost = (id) => posts.find((x) => x.id === id) || sitePosts.find((x) => x.id === id) || (projects[id] && { id, ...projects[id] });
  function refreshOpen() { if (openId) { const p = findPost(openId); if (p && !p.deleted) drawPost(p); } }

  let listRef = null;
  function listen() {
    if (listRef) listRef.off();
    listRef = db.ref('board/posts').orderByChild('at').limitToLast(limit);
    listRef.on('value', (s) => {
      const out = [];
      s.forEach((c) => { out.push({ id: c.key, ...c.val() }); });
      posts = out.reverse();
      if (!site) drawList();
      refreshOpen();
    }, (e) => { $('#msg').textContent = '글을 불러오지 못했어요: ' + e.message; });
  }
  // 현장(프로젝트) 목록: 글쓰기의 "현장 고르기"와 현장 방 머리에 쓴다
  function listenProjects() {
    db.ref('board/posts').orderByChild('cat').equalTo('project').on('value', (s) => {
      projects = {};
      s.forEach((c) => { const v = c.val(); if (!v.deleted) projects[c.key] = v; });
      if (site) drawSiteHead();
    });
  }

  // ---------- 현장 방 ----------
  function drawSiteHead() {
    const el = $('#siteHead'), lp = projects[site]; // lp: 예전 방식(프로젝트 글 = 현장 방)
    const as = sitePosts.filter((x) => x.cat === 'as' && !x.deleted), open = as.filter((x) => asStatus(x) !== 'done').length;
    const counts = `<span>현장 사진 ${sitePosts.filter((x) => x.cat === 'photo' && !x.deleted).length}</span><span>A/S ${as.length}${open ? ` (안 끝남 ${open})` : ''}</span>`;
    if (lp) {
      el.innerHTML = `<a class="bd-back" href="#">‹ Band</a>
      <div class="bd-sitecard"><div class="bd-meta"><span class="bd-chip project">현장 방</span>${lp.closed ? '<span class="bd-as done">끝난 현장</span>' : ''}<span>${esc(lp.name)} · ${ago(lp.at)}</span></div>
      <h1>${esc(lp.siteName)}</h1><div class="bd-text">${esc(lp.text)}</div>
      <div class="bd-foot">${counts}<button class="bd-link" type="button" id="openProj">프로젝트 글 · 댓글 ${lp.commentCount || 0} ›</button></div></div>`;
      $('#openProj').onclick = () => openPost(site);
      return;
    }
    const sc = allSites().find((x) => x.id === site), name = sc ? sc.name : (sitePosts[0] && sitePosts[0].siteName) || '';
    if (!name) { el.innerHTML = '<a class="bd-back" href="#">‹ Band</a><div class="bd-empty">없는 현장이거나 불러오는 중이에요.</div>'; return; }
    const per = sc && (sc.st || sc.en) ? `${SBSite.yy(sc.st) || '?'} ~ ${SBSite.yy(sc.en) || '준공일 미정'}` : '';
    el.innerHTML = `<a class="bd-back" href="#">‹ Band</a>
      <div class="bd-sitecard"><div class="bd-meta"><span class="bd-chip photo">현장 방</span>${per ? `<span>공사기간 ${esc(per)}</span>` : ''}</div>
      <h1>${esc(name)}</h1>
      <div class="bd-foot">${counts}${sc ? '<a class="bd-link" href="site.html#s=' + encodeURIComponent(sc.id) + '">Site 공정표 ›</a>' : ''}</div></div>`;
  }
  function route() {
    const h = new URLSearchParams(location.hash.slice(1));
    const s = h.get('site'), p = h.get('post');
    if (s !== site) {
      if (siteRef) { siteRef.off(); siteRef = null; }
      site = s || null; sitePosts = []; query = ''; $('#q').value = '';
      if (site) { cat = wantPhoto ? 'photo' : ''; wantPhoto = false; }
      else { try { cat = sessionStorage.getItem('bd_cat') || ''; } catch {} }
      document.body.classList.toggle('bd-insite', !!site);
      $('#siteHead').innerHTML = '';
      drawCats();
      if (site) {
        drawSiteHead();
        $('#list').innerHTML = '<div class="bd-empty">불러오는 중…</div>';
        siteRef = db.ref('board/posts').orderByChild('site').equalTo(site);
        siteRef.on('value', (snap) => {
          const out = []; snap.forEach((c) => { out.push({ id: c.key, ...c.val() }); });
          sitePosts = out.sort((a, b) => b.at - a.at);
          drawSiteHead(); drawList(); refreshOpen();
        });
        window.scrollTo(0, 0);
      } else drawList();
    }
    const t = h.has('trash');
    if (t !== trash) {
      trash = t; document.body.classList.toggle('bd-intrash', t);
      if (t) openTrash(); else closeTrash();
    }
    if (p) {
      history.replaceState(null, '', location.pathname + location.search + (site ? '#site=' + encodeURIComponent(site) : ''));
      const show = () => { if (findPost(p)) openPost(p); };
      if (findPost(p)) show();
      else db.ref('board/posts/' + p).once('value').then((sn) => { if (sn.exists() && !sn.val().deleted) { posts.push({ id: p, ...sn.val() }); openPost(p); } });
    }
  }
  window.addEventListener('hashchange', route);

  // ---------- 휴지통 (삭제한 글 30일 보관) ----------
  const daysLeft = (p) => Math.max(0, Math.ceil(KEEP_DAYS - (Date.now() - p.deleted.at) / 864e5));
  function openTrash() {
    $('#siteHead').innerHTML = `<a class="bd-back" href="#">‹ Band</a>
      <div class="bd-sitecard bd-trashhead"><h1>휴지통</h1><div class="bd-text">삭제한 글은 ${KEEP_DAYS}일 동안 보관된 뒤 완전히 삭제돼요. ${me.admin ? '관리자는 모든 사람의 글을 볼 수 있어요.' : '내가 쓴 글만 보여요.'}</div></div>`;
    $('#list').innerHTML = '<div class="bd-empty">불러오는 중…</div>';
    trashRef = db.ref('board/posts').orderByChild('deleted/at').startAt(1);
    trashRef.on('value', (snap) => {
      const out = [], old = [];
      snap.forEach((c) => {
        const v = { id: c.key, ...c.val() }; if (!v.deleted) return;
        if (daysLeft(v) <= 0) old.push(v); else if (me.admin || v.uid === me.uid) out.push(v);
      });
      trashPosts = out.sort((a, b) => b.deleted.at - a.deleted.at);
      drawTrash();
      // 30일 지난 글은 관리자가 휴지통을 열 때 정리 (글·댓글·읽음 기록, 드라이브의 사진은 드라이브 휴지통으로)
      if (me.admin && old.length) {
        (async () => {
          for (const v of old) if (phList(v).length || docList(v).length) await dropPhotos(v.id);
          const up = {}; old.forEach((v) => { up['posts/' + v.id] = null; up['comments/' + v.id] = null; up['reads/' + v.id] = null; });
          db.ref('board').update(up).catch(() => {});
        })();
      }
    });
    window.scrollTo(0, 0);
  }
  function closeTrash() {
    if (trashRef) { trashRef.off(); trashRef = null; }
    trashPosts = [];
    if (!site) { $('#siteHead').innerHTML = ''; drawList(); }
  }
  function drawTrash() {
    if (!trashPosts.length) { $('#list').innerHTML = '<div class="bd-empty">휴지통이 비어 있어요.</div>'; return; }
    $('#list').innerHTML = trashPosts.map((p) => `
      <article class="bd-post bd-trashed" data-id="${esc(p.id)}">
        <div class="bd-meta"><span class="bd-chip ${esc(p.cat)}">${catLabel(p.cat)}</span><b>${esc(authorName(p))}</b><span>${ago(p.at)}</span></div>
        ${p.cat === 'project' ? `<div class="bd-ptitle">${esc(p.siteName)}</div>` : p.title ? `<div class="bd-ptitle">${esc(p.title)}</div>` : ''}
        <div class="bd-text">${esc(p.text)}</div>
        <div class="bd-foot"><span>${esc(p.deleted.name || '')} 님이 ${ago(p.deleted.at)} 삭제 · <b>${daysLeft(p)}일 뒤 완전 삭제</b></span></div>
        <div class="bd-acts">${canEdit(p) || (p.cat === 'anon' && me.admin) ? '<button class="btn" type="button" data-tr="restore">되돌리기</button>' : ''}${me.admin ? '<button class="btn danger" type="button" data-tr="purge">완전 삭제</button>' : ''}</div>
      </article>`).join('');
  }
  async function trashAct(act, id) {
    const p = trashPosts.find((x) => x.id === id); if (!p) return;
    try {
      if (act === 'restore') await db.ref('board/posts/' + id + '/deleted').remove();
      if (act === 'purge') {
        if (!confirm('이 글을 완전히 삭제할까요?\n댓글까지 모두 없어지고 되돌릴 수 없어요.')) return;
        if (phList(p).length || docList(p).length) await dropPhotos(id);
        await db.ref('board').update({ ['posts/' + id]: null, ['comments/' + id]: null, ['reads/' + id]: null });
      }
    } catch (e) { alert((act === 'restore' ? '되돌리지' : '삭제하지') + ' 못했어요: ' + e.message); }
  }

  // ---------- 글쓰기 / 고치기 ----------
  const dW = $('#dlgWrite'), fW = $('#fWrite');
  // 고른 사진: {key, url, blob, w, h, state: busy|ready|done|bad, id}
  let picked = [], pickSeq = 0, docs = [];
  const MAX_DOCS = 10, MAX_DOC_BYTES = 10 * 1024 * 1024;
  const clearPicked = () => { picked.forEach((x) => x.url && URL.revokeObjectURL(x.url)); picked = []; docs = []; drawThumbs(); drawDocs(); };
  function drawDocs() {
    $('#wDocs').innerHTML = docs.map((x) => `<div class="bd-doc ${x.state}" data-k="${x.key}">📎 <span>${esc(x.file ? x.file.name : x.n)}</span><small>${kbs(x.file ? x.file.size : x.s || 0)}</small><button class="rm" type="button" data-rmdoc aria-label="이 파일 빼기">✕</button></div>`).join('');
  }
  function pickDocs(files) {
    const err = [];
    for (const f of [...files]) {
      if (docs.length >= MAX_DOCS) { err.push(`파일은 한 글에 ${MAX_DOCS}개까지예요.`); break; }
      if (!f.size) { err.push(`"${f.name}" 은(는) 빈 파일이라 뺐어요.`); continue; }
      if (f.size > MAX_DOC_BYTES) { err.push(`"${f.name}" 은(는) 10MB보다 커서 뺐어요.`); continue; }
      docs.push({ key: ++pickSeq, file: f, state: 'ready' });
    }
    $('#wErr').textContent = err.join(' '); drawDocs();
  }
  function drawThumbs() {
    $('#wThumbs').innerHTML = picked.map((x) => `<div class="bd-th ${x.state}" data-k="${x.key}">${x.url ? `<img src="${x.url}" alt="">` : x.state === 'old' ? `<img data-ph="${esc(x.id)}" alt="">` : ''}${x.blob || x.s ? `<span class="kb">${Math.round((x.blob ? x.blob.size : x.s) / 1024)}KB</span>` : ''}<button class="rm" type="button" data-rm aria-label="이 사진 빼기">✕</button></div>`).join('');
    $('#wPhNote').textContent = picked.length ? `사진 ${picked.length}장 (최대 ${MAX_PH}장)` : '';
    hydrate($('#wThumbs'));
  }
  async function pickFiles(files) {
    const room = MAX_PH - picked.length;
    const list = [...files].slice(0, Math.max(0, room));
    if (files.length > list.length) $('#wErr').textContent = `사진은 한 글에 ${MAX_PH}장까지예요. ${files.length - list.length}장은 뺐어요.`;
    const items = list.map((f) => ({ key: ++pickSeq, file: f, state: 'busy' }));
    picked.push(...items); drawThumbs();
    for (const it of items) {
      try { const r = await shrink(it.file); Object.assign(it, r, { url: URL.createObjectURL(r.blob), state: 'ready' }); }
      catch (e) { it.state = 'bad'; picked = picked.filter((x) => x !== it); $('#wErr').textContent = `"${it.file.name || '사진'}" 은(는) 줄이지 못해서 뺐어요.`; }
      delete it.file; drawThumbs();
    }
  }
  $('#wDoc').onchange = (e) => { const f = e.target.files; if (f && f.length) pickDocs(f); e.target.value = ''; };
  $('#wDocs').onclick = (e) => { const b = e.target.closest('[data-rmdoc]'); if (!b) return; const k = +b.closest('.bd-doc').dataset.k; docs = docs.filter((x) => x.key !== k); drawDocs(); };
  $('#wFile').onchange = (e) => { const f = e.target.files; if (f && f.length) pickFiles(f); e.target.value = ''; };
  // 캡처한 그림은 Ctrl+V 로 바로 붙임. 글자도 같이 있으면(엑셀 칸 복사 등) 글자로 붙게 둔다
  dW.addEventListener('paste', (e) => {
    const c = e.clipboardData, imgs = c ? [...c.files].filter((f) => f.type.startsWith('image/')) : [];
    if (!imgs.length || c.getData('text/plain') || $('#wPhotos').classList.contains('hidden')) return;
    e.preventDefault(); pickFiles(imgs);
  });
  $('#wThumbs').onclick = (e) => { const b = e.target.closest('[data-rm]'); if (!b) return; const k = +b.closest('.bd-th').dataset.k, it = picked.find((x) => x.key === k); if (it && it.url) URL.revokeObjectURL(it.url); picked = picked.filter((x) => x.key !== k); drawThumbs(); };
  dW.addEventListener('close', clearPicked);
  // 줄인 사진을 하나씩 올림 (못 올린 것만 다시 시도, 글은 전부 올라간 뒤에 저장)
  async function uploadPicked(siteName, anon = false) {
    // 이름 있는 글로 올리다 실패한 사진은 익명 글에 다시 쓰지 않고 새로 올림 (파일 이름에 올린 사람 표시가 있음)
    const todo = picked.filter((x) => (x.state !== 'done' || !!x.anon !== anon) && x.state !== 'old'), n = picked.length;
    let done = n - todo.length, bad = 0, why = '';
    const one = async (it) => {
      for (let t = 0; t < 2; t++) {
        try {
          const r = await fetch(`${API}/drive/upload?${anon ? 'anon=1&' : ''}site=${encodeURIComponent(siteName || '')}&day=${kstDay()}`, { method: 'POST', headers: { Authorization: 'Bearer ' + (await idToken()), 'Content-Type': 'image/jpeg' }, body: it.blob });
          if (r.ok) { it.id = (await r.json()).id; it.state = 'done'; it.anon = anon; return; }
          why = (await r.text()).slice(0, 60); if (r.status < 500) break;
        } catch (e) { why = '인터넷 연결을 확인해 주세요'; }
      }
      it.state = 'bad'; bad++;
    };
    const q = [...todo];
    await Promise.all([0, 1].map(async () => { while (q.length) { const it = q.shift(); await one(it); done++; $('#wSave').textContent = `사진 올리는 중 ${Math.min(done, n)}/${n}`; drawThumbs(); } }));
    if (bad) throw new Error(`사진 ${bad}장을 올리지 못했어요 (${why}). 다시 "올리기"를 누르면 못 올린 사진만 다시 올려요.`);
    return picked.map((x) => ({ id: x.id, w: x.w, h: x.h, s: x.blob ? x.blob.size : x.s }));
  }
  // 첨부 파일을 하나씩 올림 (드라이브 "현장이름/문서" 폴더). 올라간 것은 다시 올리지 않음
  async function uploadDocs(siteName) {
    const todo = docs.filter((x) => x.state !== 'done' && x.state !== 'old'); let done = docs.length - todo.length, why = '';
    for (const it of todo) {
      $('#wSave').textContent = `파일 올리는 중 ${done + 1}/${docs.length}`;
      for (let t = 0; t < 2 && it.state !== 'done'; t++) {
        try {
          const r = await fetch(`${API}/drive/upload-doc?site=${encodeURIComponent(siteName || '')}&day=${kstDay()}&name=${encodeURIComponent(it.file.name)}`, { method: 'POST', headers: { Authorization: 'Bearer ' + (await idToken()), 'Content-Type': 'application/octet-stream' }, body: it.file });
          if (r.ok) { const j = await r.json(); it.id = j.id; it.n = j.name; it.state = 'done'; break; }
          why = (await r.text()).slice(0, 60); if (r.status < 500) break;
        } catch (e) { why = '인터넷 연결을 확인해 주세요'; }
      }
      if (it.state !== 'done') throw new Error(`파일 "${it.file.name}" 을(를) 올리지 못했어요 (${why}). 다시 "올리기"를 누르면 못 올린 파일만 다시 올려요.`);
      done++;
    }
    return docs.map((x) => ({ id: x.id, n: x.n, s: x.file ? x.file.size : x.s }));
  }
  function showPhotoBox(p) {
    const has = !!p && (phList(p).length > 0 || docList(p).length > 0);
    const anon = ((fW.querySelector('input[name=cat]:checked') || {}).value) === 'anon';
    const on = (driveReady || has) && !(p && p.cat === 'anon'); // 익명 글은 올린 뒤에는 사진을 못 고침
    $('#wPhotos').classList.toggle('hidden', !on);
    $('#wDoc').previousElementSibling.classList.toggle('hidden', anon); // 익명 글은 사진만
  }
  let editing = null;
  // 자동 양식 (지금 밴드에 올리던 글 모양을 따름). 칸에 넣은 값은 form 에, 번호 줄 모양 글은 text 에 저장한다.
  const FORMS = {
    project: [
      { k: 'client', label: '발주처명', req: 1 },
      { k: 'type', label: '형태', choices: ['오피스', '카페', '병원'], ph: '형태 직접 입력' },
      { k: 'address', label: '위치(현장주소)', addr: 1 },
      { k: 'addr2', label: '상세주소', ph: '동·층·호수 (예: A동 305~308호)' },
      { k: 'area', label: '평수', unit: 'PY', ph: '예: 100' },
      { k: 'period', label: '공사기간', range: 1, s: 'start', e: 'end', ph: ['시작일', '준공일'], bad: '준공일이 시작일보다 빨라요.' },
      { k: 'contact', label: '발주처 담당자', ph: '이름 직함 (예: 홍길동 팀장)' },
      { k: 'phone', label: '연락처', tel: 1, ph: '1234-5678' },
      { k: 'etc', label: '기타', multi: 1, ph: '예: 예산 미정' },
    ],
    as: [
      { k: 'kind', label: 'A/S 형태', ph: '예: 추가공사, 하자보수' },
      { k: 'plan', label: 'A/S 예정일', date: 1 },
      { k: 'recv', label: '접수일', date: 1 },
      { k: 'contact', label: '발주처 담당자', ph: '이름 직함 (예: 홍길동 팀장)' },
      { k: 'phone', label: '연락처', tel: 1, ph: '1234-5678' },
      { k: 'req', label: '요청내용', multi: 1, req: 1, ph: '예: 업무석 확장, 회의실 신설' },
    ],
  };
  const mdDay = (s) => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? `${+m[2]}월 ${+m[3]}일` : String(s || ''); };
  const who = (f) => [f.contact, f.phone].filter(Boolean).join(' ');
  // 번호 줄 모양 글 만들기 (찾기·목록·홈 카드에 쓰임)
  function compose(c, f, siteName) {
    if (c === 'project') {
      const rows = [['발주처명', f.client], ['형태', f.type], ['위치(현장주소)', [f.address, f.addr2].filter(Boolean).join(' ')], ['평수', f.area], ['공사기간', f.period], ['발주처 담당자', who(f)], ['기타', f.etc]].filter((r) => r[1]);
      return rows.map((r, i) => `${i + 1}. ${r[0]} _ ${r[1]}`).join('\n');
    }
    const rows = [['발주처명', siteName], ['A/S 형태', f.kind], ['A/S 예정일', mdDay(f.plan)], ['접수일', mdDay(f.recv)], ['발주처 담당자', who(f)]].filter((r) => r[1]);
    let t = rows.map((r, i) => `${i + 1}.${r[0]} : ${r[1]}`).join('\n');
    if (f.req) t += (t ? '\n' : '') + '요청내용 :\n' + f.req;
    return t;
  }
  const staffLabel = (m) => [m.name, m.rank].filter(Boolean).join(' ');
  let teams = [];
  const ownersOf = (p) => String((p.asState && p.asState.owner) || '').split(',').map((s) => s.trim()).filter(Boolean);
  function ownerChips(sel, name) {
    if (!staff.length && !sel.length) return '<div class="bd-hint">주간 스케줄 직원표에 이름이 없어요.</div>';
    // 주간 스케줄 직원표의 팀 순서대로 묶고, 팀이 없는 사람·직원표에 없는 이름은 맨 아래
    const groups = teams.map((t) => ({ name: t.name, list: staff.filter((m) => m.teamId === t.id).map(staffLabel) }));
    const inTeam = new Set(groups.flatMap((g) => g.list));
    const rest = [...new Set([...staff.map(staffLabel).filter((n) => !inTeam.has(n)), ...sel.filter((n) => !staff.some((m) => staffLabel(m) === n))])];
    if (rest.length) groups.push({ name: groups.length ? '기타' : '직원', list: rest });
    const chip = (n) => `<label><input type="checkbox" name="${name}" value="${esc(n)}" ${sel.includes(n) ? 'checked' : ''}><span>${esc(n)}</span></label>`;
    return `<div class="bd-ownbox">${groups.filter((g) => g.list.length).map((g) => `<div class="bd-team"><div class="bd-teamh">${esc(g.name)} <small>${g.list.length}명</small></div><div class="bd-owners">${g.list.map(chip).join('')}</div></div>`).join('')}</div>
      <div class="bd-ownsel">${sel.length ? '고른 사람: ' + sel.map(esc).join(', ') : '아직 고르지 않았어요.'}</div>`;
  }

  // 현장 고르기 목록 = Site 에 등록된 현장 (주간 스케줄 PROJECT 구분: 진행 / 준비·기간 미정 / 공사기간이 지난 종료 현장) + 주간 스케줄 A/S·부분 구분 + 직접 입력. 프로젝트 게시판과는 따로.
  // 글에는 site(Site 현장 id) + siteName 이 저장된다. (예전 글의 site 가 프로젝트 글 id 인 경우도 그대로 둠)
  const nkey = (n) => String(n || '').replace(/[\s_·.\-]+/g, '').toLowerCase();
  const allSites = () => { if (!window.SBSite) return []; const L = SBSite.sites(sched); return L.all.concat(L.as); };
  function siteChoices() {
    const L = window.SBSite ? SBSite.sites(sched) : { active: [], undated: [], past: [], as: [] }, mk = (x) => ({ value: x.id, name: x.name });
    return { active: L.active.map(mk), undated: L.undated.map(mk), past: (L.past || []).map(mk), as: L.as.map(mk) }; // past = 공사기간이 지난 종료 현장
  }
  // 프로젝트 게시판 글에서 같은 이름 현장의 발주처 담당자·연락처 (A/S 에서 현장을 고르면 미리 채우는 용도, 읽기만)
  const projFormByName = (name) => { const k = nkey(name); const e = Object.values(projects).find((v) => nkey(v.siteName) === k); return (e && e.form) || {}; };
  // 값 → 이름: Site 현장(끝난 현장 포함) → 예전 프로젝트 글
  const siteNameOf = (val) => { const x = allSites().find((y) => y.id === val); return x ? x.name : projects[val] ? projects[val].siteName : ''; };
  const siteOptions = (cur, direct, extra) => {
    const c = siteChoices(), all = [...c.active, ...c.as, ...c.undated, ...c.past];
    const opt = (x) => `<option value="${esc(x.value)}" ${x.value === cur ? 'selected' : ''}>${esc(x.name)}</option>`;
    // 이미 쓴 글의 현장이 지금 목록에 없으면(끝난 현장·예전 방식 등) 그 이름을 그대로 보여 줌
    const stale = cur && !all.some((x) => x.value === cur) && cur !== '__direct' ? siteNameOf(cur) || (cur.startsWith('n:') ? cur.slice(2) : extra || '') : '';
    const keep = stale ? `<option value="${esc(cur)}" selected>${esc(stale)}</option>` : '';
    const grp = (label, l) => (l.length ? `<optgroup label="${label}">${l.map(opt).join('')}</optgroup>` : '');
    return `<option value="">현장 고르기 (선택)</option>${keep}${grp('진행 현장', c.active)}${grp('A/S · 부분', c.as)}${grp('준비 · 기간 미정', c.undated)}${grp('종료 현장 (공사기간 지남)', c.past)}${direct ? `<option value="__direct" ${cur === '__direct' ? 'selected' : ''}>✏️ 직접 입력</option>` : ''}`;
  };
  const useForm = (c) => !!FORMS[c] && (!editing || !!editing.form || editing.cat !== c);
  // 날짜 칸: 누르면 달력(일요일·공휴일 빨강, 토요일 파랑). 값은 숨은 칸에 YYYY-MM-DD 로.
  const yy = (s) => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? `${m[1].slice(2)}년 ${m[2]}월 ${m[3]}일` : ''; };
  const dateBtn = (nm, val, ph) => `<button type="button" class="bd-date ${val ? '' : 'empty'}" data-cal="${nm}" data-ph="${esc(ph)}">${val ? yy(val) : esc(ph)}</button><input type="hidden" name="${nm}" value="${esc(val || '')}">`;
  // 연락처: 앞자리(기본 010)는 고르고 뒷번호만 입력, 줄표(-)는 자동
  const PHONE_PRE = ['010', '02', '031', '032', '070', '기타'];
  const splitPhone = (v) => {
    v = String(v || '').trim(); if (!v) return ['010', ''];
    const m = v.match(/^(010|02|031|032|070)[-\s.)]?(.*)$/);
    return m ? [m[1], m[2].trim()] : ['기타', v];
  };
  const hyphen = (d) => (d.length > 8 ? d.slice(0, d.length - 4).replace(/^(\d{4})(\d+)$/, '$1-$2') + '-' + d.slice(-4) : d.length > 4 ? d.slice(0, d.length - 4) + '-' + d.slice(-4) : d);
  const joinPhone = (pre, rest) => { rest = String(rest || '').trim(); if (!rest) return ''; if (pre === '기타') return rest; return pre + '-' + hyphen(rest.replace(/\D/g, '')); };
  const field = (d, val, f = {}) => {
    const v = esc(val || ''), nm = 'f_' + d.k, req = d.req ? ' <b>*</b>' : '';
    if (d.multi) return `<label class="bd-f"><span>${d.label}${req}</span><textarea name="${nm}" rows="3" maxlength="2000" placeholder="${esc(d.ph || '')}">${v}</textarea></label>`;
    if (d.date) return `<div class="bd-f"><span>${d.label}</span><div class="bd-frow">${dateBtn(nm, val, '날짜 고르기')}</div></div>`;
    if (d.range) return `<div class="bd-f"><span>${d.label}</span><div class="bd-frow bd-range">${dateBtn('f_' + d.s, f[d.s], d.ph[0])}<b>~</b>${dateBtn('f_' + d.e, f[d.e], d.ph[1])}</div>${f[d.k] && !f[d.s] && !f[d.e] ? `<small class="bd-hint">예전 입력: ${esc(f[d.k])} (날짜를 고르면 바뀌어요)</small><input type="hidden" name="f_${d.k}Old" value="${esc(f[d.k])}">` : ''}</div>`;
    if (d.choices) {
      const other = !!val && !d.choices.includes(val);
      return `<div class="bd-f"><span>${d.label}</span><div class="bd-pick bd-choice">${d.choices.map((x) => `<label><input type="radio" name="${nm}Sel" value="${esc(x)}" ${x === val ? 'checked' : ''}><span>${esc(x)}</span></label>`).join('')}<label><input type="radio" name="${nm}Sel" value="__other" ${other ? 'checked' : ''}><span>직접 입력</span></label></div>
        <input name="${nm}" maxlength="40" placeholder="${esc(d.ph || '')}" value="${other || d.choices.includes(val) ? v : ''}" class="${other ? '' : 'hidden'}"></div>`;
    }
    if (d.unit) { const n = String(val || '').replace(/\s*PY$/i, ''); return `<div class="bd-f"><span>${d.label}</span><div class="bd-unit"><input name="${nm}" inputmode="decimal" maxlength="12" placeholder="${esc(d.ph || '')}" value="${esc(n)}"><b>${d.unit}</b></div></div>`; }
    if (d.tel) {
      const [pre, rest] = splitPhone(val);
      return `<div class="bd-f"><span>${d.label}</span><div class="bd-frow bd-tel"><select name="${nm}Pre" aria-label="앞자리">${PHONE_PRE.map((x) => `<option ${x === pre ? 'selected' : ''}>${x}</option>`).join('')}</select><input name="${nm}" type="tel" inputmode="numeric" maxlength="20" placeholder="${pre === '기타' ? '전화번호 전체' : esc(d.ph || '')}" value="${esc(rest)}"></div></div>`;
    }
    if (d.addr) return `<div class="bd-f"><span>${d.label}</span><div class="bd-frow"><input name="${nm}" readonly placeholder="도로명주소 검색을 눌러 주세요" value="${v}"><button type="button" class="btn" data-addr>주소 검색</button></div><div class="bd-postcode hidden" id="postBox"></div></div>`;
    return `<label class="bd-f"><span>${d.label}${req}</span><input name="${nm}" ${d.tel ? 'type="tel" inputmode="tel"' : ''} maxlength="200" placeholder="${esc(d.ph || '')}" value="${v}"></label>`;
  };
  function writeExtras() {
    const c = (fW.querySelector('input[name=cat]:checked') || {}).value;
    const p = editing || {}, f = (editing && editing.cat === c && editing.form) || {};
    const form = useForm(c);
    let h = '';
    if (c === 'project') {
      if (form) {
        h += FORMS.project.slice(0, 2).map((d) => field(d, f[d.k], f)).join('');
        h += `<label class="bd-f"><span>현장 이름 <b>*</b></span><input name="siteName" maxlength="40" placeholder="현장 방 이름 (예: ○○빌딩 3층 사무실)" value="${esc(p.siteName || '')}"></label>`;
        h += FORMS.project.slice(2).map((d) => field(d, f[d.k], f)).join('');
      } else h += `<input name="siteName" maxlength="40" placeholder="현장 이름 (예: ○○빌딩 3층 사무실)" value="${esc(p.siteName || '')}">`;
    } else if (c === 'photo' || c === 'as') {
      // 고친다면: 글의 현장(site) → 이름만 저장된 글은 Site 목록에서 같은 이름을 찾음 → 없으면 A/S 는 직접 입력, 현장 사진은 이름 그대로
      const sc0 = siteChoices(), nm = !p.site && p.siteName && [...sc0.active, ...sc0.undated, ...sc0.past].find((x) => nkey(x.name) === nkey(p.siteName));
      const cur = p.site || (nm && nm.value) || (p.siteName ? '__direct' : '') || (!editing && site) || '';
      h += `<label class="bd-f"><span>${c === 'as' ? '발주처명 (현장)' : '현장'}</span><select name="site">${siteOptions(cur, true, p.siteName)}</select></label>`;
      h += `<input name="siteDirect" maxlength="40" placeholder="발주처명 / 현장 이름 직접 입력" value="${esc(!p.site && p.siteName ? p.siteName : '')}" class="${cur === '__direct' ? '' : 'hidden'}">`;
      const nChoice = (() => { const c = siteChoices(); return c.active.length + c.undated.length + c.past.length; })();
      if (!nChoice) h += `<div class="bd-hint">아직 현장이 없어요. <b>Site</b>에 등록된 현장(주간 스케줄 PROJECT 구분)이 있으면 여기서 고를 수 있어요.${c === 'as' ? ' 지금은 "직접 입력"을 골라 주세요.' : ''}</div>`;
      if (c === 'as' && form) {
        h += FORMS.as.map((d) => field(d, d.k === 'recv' && !f.recv && !editing ? WS.ymd(new Date()) : f[d.k])).join('');
        if (!editing) h += `<div class="bd-f"><span>담당자 (여러 명 고를 수 있어요)</span>${ownerChips([], 'owner')}</div>`;
      }
    }
    if (c === 'anon') { h += '<div class="bd-hint bd-anonnote">🕶 익명으로 올라가요. 이 기기에서만 내 글을 고치고 지울 수 있어요.</div>'; docs = []; drawDocs(); }
    $('#wExtra').innerHTML = h;
    showPhotoBox(editing);
    fW.text.classList.toggle('hidden', form);
    fW.title.classList.toggle('hidden', !(c === 'notice' || c === 'anon' || c === 'request'));
    // 현장 사진 새 글: 내용칸에 '금일 작업종료' 를 미리 채움 (이미 쓴 글은 건드리지 않고, 다른 분류로 바꾸면 자동 문구만 지움)
    if (!editing) { const v = fW.text.value.trim(); if (c === 'photo' && !v) fW.text.value = AUTO_END; else if (c !== 'photo' && v === AUTO_END) fW.text.value = ''; }
    fW.text.placeholder = c === 'anon' ? '익명으로 올릴 내용을 써 주세요' : c === 'project' ? '어떤 프로젝트인지 써 주세요' : c === 'as' ? 'A/S 내용을 써 주세요' : '내용을 써 주세요';
    // A/S: 현장을 고르면 발주처 담당자·연락처를 프로젝트에서 채움 (비어 있을 때만), 직접 입력 칸 보이기
    if ((c === 'as' || c === 'photo') && fW.site) fW.site.onchange = () => {
      fW.siteDirect.classList.toggle('hidden', fW.site.value !== '__direct');
      if (fW.site.value === '__direct') fW.siteDirect.focus();
      if (c !== 'as') return;
      // A/S: 현장을 고르면 같은 이름 프로젝트 글의 발주처 담당자·연락처를 채움 (비어 있을 때만)
      const pf = projFormByName(siteNameOf(fW.site.value));
      if (fW.f_contact && !fW.f_contact.value) fW.f_contact.value = pf.contact || '';
      if (fW.f_phone && !fW.f_phone.value && pf.phone) { const [pre, rest] = splitPhone(pf.phone); fW.f_phonePre.value = pre; fW.f_phone.value = rest; }
    };
  }
  const AUTO_END = '금일 작업종료';
  function openWrite(p) {
    editing = p || null;
    $('#wTitle').textContent = p ? '글 수정' : '글쓰기';
    $('#wSave').textContent = p ? '저장' : '올리기';
    const sel = p ? p.cat : cat || (site ? 'photo' : 'notice');
    // 고칠 때: 익명 글은 익명게시판 그대로(다른 게시판으로 못 옮김), 이름 있는 글은 익명게시판으로 못 옮김
    const keys = site && !p ? ['photo', 'as'] : CATS.filter((c) => c.key && c.key !== 'attend' && (!p || (p.cat === 'anon' ? c.key === 'anon' : c.key !== 'anon'))).map((c) => c.key);
    $('#wCats').innerHTML = CATS.filter((c) => keys.includes(c.key)).map((c) => `<label><input type="radio" name="cat" value="${c.key}" ${c.key === sel ? 'checked' : ''}><span>${c.label}</span></label>`).join('');
    if (!fW.querySelector('input[name=cat]:checked')) fW.querySelector('input[name=cat]').checked = true;
    fW.text.value = p ? p.text : '';
    fW.title.value = p ? p.title || '' : '';
    $('#wErr').textContent = '';
    clearPicked(); showPhotoBox(p);
    if (p) { // 고칠 때: 올려 둔 사진·파일을 그대로 보여 주고 ✕ 로 뺄 수 있게
      picked = phList(p).map((x) => ({ key: ++pickSeq, id: x.id, w: x.w, h: x.h, s: x.s, state: 'old' }));
      docs = docList(p).map((x) => ({ key: ++pickSeq, id: x.id, n: x.n, s: x.s, state: 'old' }));
      drawThumbs(); drawDocs();
    }
    writeExtras();
    dW.showModal();
    setTimeout(() => { const first = fW.querySelector('#wExtra input:not([type=hidden]):not(.hidden), #wExtra select'); (useForm((fW.querySelector('input[name=cat]:checked') || {}).value) && first ? first : fW.text).focus(); }, 30);
  }
  // 현장 목록이 늦게 도착하면 열려 있는 글쓰기 창의 목록만 새로 채움 (고른 값·쓰던 글은 그대로)
  function refreshSiteSel() {
    const sel = fW.site; if (!sel || editing) return;
    const cur = sel.value, direct = !!fW.siteDirect;
    sel.innerHTML = siteOptions(cur, direct); if ([...sel.options].some((o) => o.value === cur)) sel.value = cur;
  }
  $('#wCats').onchange = writeExtras;
  const ownSel = (root, name) => { const el = root.querySelector('.bd-ownsel'); if (!el) return; const v = [...root.querySelectorAll(`input[name=${name}]:checked`)].map((x) => x.value); el.textContent = v.length ? '고른 사람: ' + v.join(', ') : '아직 고르지 않았어요.'; };
  $('#wExtra').addEventListener('change', (e) => {
    if (e.target.name === 'owner') ownSel($('#wExtra'), 'owner');
    // 형태 고르기: 오피스/카페/병원은 그 글자를, "직접 입력"은 글자 칸을 보여 줌
    if (/Sel$/.test(e.target.name) && e.target.type === 'radio') {
      const inp = fW[e.target.name.slice(0, -3)]; if (!inp) return;
      const other = e.target.value === '__other';
      inp.classList.toggle('hidden', !other);
      inp.value = other ? '' : e.target.value;
      if (other) inp.focus();
    }
    if (e.target.name === 'f_phonePre') { fW.f_phone.placeholder = e.target.value === '기타' ? '전화번호 전체' : '1234-5678'; fW.f_phone.focus(); }
  });
  $('#wExtra').addEventListener('input', (e) => {
    const t = e.target;
    if (t.name === 'f_phone' && fW.f_phonePre.value !== '기타') { const d = t.value.replace(/\D/g, '').slice(0, 8); t.value = hyphen(d); }
    if (t.name === 'f_area') t.value = t.value.replace(/[^\d.]/g, '');
  });
  $('#wExtra').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cal]'); if (b) { e.preventDefault(); return openCal(b); }
    const a = e.target.closest('[data-addr]'); if (a) { e.preventDefault(); return findAddress(); }
    if (e.target.name === 'f_address' && !e.target.readOnly) return;
    if (e.target.name === 'f_address') findAddress();
  });

  // ---------- 달력 (일요일·공휴일 빨강, 토요일 파랑) ----------
  let calEl = null;
  function closeCal() { if (calEl) { calEl.remove(); calEl = null; } }
  function openCal(btn) {
    if (calEl && calEl.dataset.for === btn.dataset.cal) return closeCal();
    closeCal();
    const input = fW[btn.dataset.cal];
    const pad = (n) => String(n).padStart(2, '0');
    const today = WS.ymd(new Date());
    const pair = { f_end: 'f_start' }[btn.dataset.cal];
    let base = (input.value || (pair && fW[pair] && fW[pair].value) || today).slice(0, 7);
    calEl = document.createElement('div');
    calEl.className = 'bd-cal'; calEl.dataset.for = btn.dataset.cal;
    const draw = () => {
      const [y, m] = base.split('-').map(Number);
      const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), days = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const H = window.SB_HOLIDAYS || {};
      let cells = '';
      for (let i = 0; i < first; i++) cells += '<span></span>';
      for (let d = 1; d <= days; d++) {
        const k = `${y}-${pad(m)}-${pad(d)}`, w = (first + d - 1) % 7, hol = H[k];
        cells += `<button type="button" data-d="${k}" class="${w === 0 || hol ? 'red' : w === 6 ? 'blue' : ''} ${k === today ? 'today' : ''} ${k === input.value ? 'on' : ''}" ${hol ? `title="${esc(hol)}"` : ''}>${d}</button>`;
      }
      const hols = Object.keys(H).filter((k) => k.startsWith(base)).map((k) => `${+k.slice(8)}일 ${esc(H[k])}`);
      calEl.innerHTML = `<div class="bd-calh"><button type="button" data-mv="-1" aria-label="이전 달">‹</button><b>${y}년 ${m}월</b><button type="button" data-mv="1" aria-label="다음 달">›</button></div>
        <div class="bd-calg"><i class="red">일</i><i>월</i><i>화</i><i>수</i><i>목</i><i>금</i><i class="blue">토</i>${cells}</div>
        ${hols.length ? `<div class="bd-calhol">${hols.join(' · ')}</div>` : ''}
        <div class="bd-calf"><button type="button" data-clear>삭제</button><button type="button" data-today>오늘</button></div>`;
    };
    const set = (v) => { input.value = v; btn.textContent = v ? yy(v) : btn.dataset.ph; btn.classList.toggle('empty', !v); closeCal(); };
    calEl.addEventListener('click', (e) => {
      e.stopPropagation();
      const t = e.target.closest('button'); if (!t) return;
      if (t.dataset.mv) { const [y, m] = base.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + +t.dataset.mv, 1)); base = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`; draw(); }
      else if (t.dataset.d) set(t.dataset.d);
      else if ('clear' in t.dataset) set('');
      else if ('today' in t.dataset) set(today);
    });
    draw();
    btn.closest('.bd-f').append(calEl);
    calEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  dW.addEventListener('click', (e) => { if (calEl && !e.target.closest('.bd-cal') && !e.target.closest('[data-cal]')) closeCal(); });
  dW.addEventListener('close', closeCal);

  // ---------- 도로명주소 검색 (카카오 우편번호 서비스, 가입·열쇠 필요 없음) ----------
  let postcodeLoad = null;
  const loadPostcode = () => postcodeLoad || (postcodeLoad = window.daum && daum.Postcode ? Promise.resolve() : new Promise((ok, no) => {
    const sc = document.createElement('script');
    sc.src = 'https://t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js';
    sc.onload = ok; sc.onerror = () => { postcodeLoad = null; no(new Error('load')); };
    document.head.append(sc);
  }));
  async function findAddress() {
    const box = $('#postBox'), inp = fW.f_address; if (!box || !inp) return;
    if (!box.classList.contains('hidden')) { box.classList.add('hidden'); box.innerHTML = ''; return; }
    try { await loadPostcode(); }
    catch { inp.readOnly = false; inp.placeholder = '주소 검색을 열지 못했어요. 직접 입력해 주세요'; inp.focus(); return; }
    box.classList.remove('hidden'); box.innerHTML = '';
    new daum.Postcode({
      width: '100%', height: '100%',
      oncomplete: (d) => {
        inp.value = d.roadAddress || d.address || '';
        box.classList.add('hidden'); box.innerHTML = '';
        if (fW.f_addr2) { if (!fW.f_addr2.value && d.buildingName) fW.f_addr2.placeholder = d.buildingName + ' (동·층·호수)'; fW.f_addr2.focus(); }
      },
    }).embed(box);
  }
  $('#write').onclick = () => openWrite();
  fW.onsubmit = async (e) => {
    e.preventDefault();
    const c = (fW.querySelector('input[name=cat]:checked') || {}).value;
    if (!c) return ($('#wErr').textContent = '게시판을 골라 주세요.');
    const err = (m) => { $('#wErr').textContent = m; };
    if (c === 'anon' && editing && editing.cat === 'anon') { // 익명 글 고치기: 쓴 기기의 열쇠로만 (서버가 암호를 확인)
      const t = fW.text.value.trim(), ti = fW.title.value.trim(), key = anonGet('p:' + editing.id); if (!ti) return err('제목을 써 주세요.'); if (!t) return err('내용을 써 주세요.');
      if (!key) return err('이 기기에서 쓴 글이 아니라서 고칠 수 없어요.');
      $('#wSave').disabled = true;
      try { if (t !== editing.text || ti !== (editing.title || '')) await anonEdit({ post: editing.id, key, text: t, title: ti }); dW.close(); }
      catch (er) { err('고치지 못했어요: ' + er.message); }
      finally { $('#wSave').disabled = false; }
      return;
    }
    if (c === 'anon' && !editing) { // 익명 글: 쓴 사람 번호·이름 없음, 시각은 5분 단위, 글 번호는 시각이 안 드러나게 무작위
      const t = fW.text.value.trim(), ti = fW.title.value.trim(); if (!ti) return err('제목을 써 주세요.'); if (!t) return err('내용을 써 주세요.');
      if (picked.some((x) => x.state === 'busy')) return err('사진을 줄이는 중이에요. 잠시 뒤에 다시 눌러 주세요.');
      $('#wSave').disabled = true;
      try {
        const photos = picked.length ? await uploadPicked('', true) : null;
        const key = hexRand(16), id = rid();
        anonSave('p:' + id, key);
        await db.ref('board/posts/' + id).set({ cat: 'anon', title: ti, text: t, at: Math.floor(srvNow() / 300000) * 300000, dh: await sha256hex(key), commentCount: 0, ...(photos ? { photos } : {}) });
        notifyPush(id);
        if (!site && cat && cat !== 'anon') { cat = 'anon'; drawCats(); drawList(); }
        dW.close();
      } catch (er) { err('저장하지 못했어요: ' + er.message); }
      finally { $('#wSave').disabled = false; $('#wSave').textContent = '올리기'; }
      return;
    }
    const form = useForm(c);
    let f = null;
    if (form) {
      f = {};
      FORMS[c].forEach((d) => {
        if (d.range) return;
        const el = fW['f_' + d.k]; let val = el ? el.value.trim() : '';
        if (d.tel) val = joinPhone(fW['f_' + d.k + 'Pre'].value, val);
        if (d.unit && val) { const n = parseFloat(val.replace(/[^\d.]/g, '')); val = isNaN(n) ? val + ' ' + d.unit : n.toFixed(1) + ' ' + d.unit; }
        if (val) f[d.k] = val;
      });
      for (const d of FORMS[c].filter((x) => x.range)) {
        const st = fW['f_' + d.s] ? fW['f_' + d.s].value : '', en = fW['f_' + d.e] ? fW['f_' + d.e].value : '';
        if (st && en && en < st) return err(d.bad);
        if (st) f[d.s] = st;
        if (en) f[d.e] = en;
        if (st || en) f[d.k] = `${yy(st)}~${yy(en)}`.replace(/^~/, '~ ');
        else if (fW['f_' + d.k + 'Old']) f[d.k] = fW['f_' + d.k + 'Old'].value;
      }
      const miss = FORMS[c].find((d) => d.req && !f[d.k]);
      if (miss) return err(miss.label + '을(를) 써 주세요.');
    }
    const v = { cat: c, form: f };
    if (c === 'project') {
      v.siteName = (fW.siteName.value || '').trim();
      if (!v.siteName) return err('현장 이름을 써 주세요.');
      v.site = null;
    } else if (c === 'photo' || c === 'as') {
      const sid = fW.site ? fW.site.value : '';
      if (sid === '__direct') {
        v.site = null; v.siteName = (fW.siteDirect.value || '').trim() || null;
        if (!v.siteName) return err('발주처명(현장 이름)을 써 주세요.');
      } else if (sid.startsWith('n:')) { v.site = null; v.siteName = sid.slice(2).slice(0, 40); }
      else if (sid) { v.site = sid; v.siteName = (siteNameOf(sid) || (editing && editing.site === sid && editing.siteName) || '').slice(0, 40) || null; if (!v.siteName) v.site = null; }
      else { v.site = null; v.siteName = null; }
    } else { v.site = null; v.siteName = null; }
    if (c !== 'project' && editing && editing.cat === 'project') v.closed = null;
    v.text = form ? compose(c, f, v.siteName) : fW.text.value.trim();
    v.title = c === 'notice' || c === 'request' ? fW.title.value.trim() || null : null;
    if ((c === 'notice' || c === 'request') && !v.title) return err('제목을 써 주세요.');
    if (!v.text && !(picked.length || docs.length)) return err('내용을 써 주세요.');
    if (picked.some((x) => x.state === 'busy')) return err('사진을 줄이는 중이에요. 잠시 뒤에 다시 눌러 주세요.');
    $('#wSave').disabled = true;
    try {
      if (editing) {
        const same = (a, b) => JSON.stringify(a == null ? null : a) === JSON.stringify(b == null ? null : b);
        // 사진·파일: 새로 고른 것을 올리고, 뺀 것은 드라이브 휴지통으로 (글에서 먼저 빼지 않고 올리기부터 해서 실패해도 글은 그대로)
        const oldPh = phList(editing), oldDc = docList(editing);
        const phNow = picked.some((x) => x.state !== 'old') ? await uploadPicked(v.siteName) : picked.map((x) => ({ id: x.id, w: x.w, h: x.h, s: x.s }));
        const dcNow = docs.some((x) => x.state !== 'old') ? await uploadDocs(v.siteName) : docs.map((x) => ({ id: x.id, n: x.n, s: x.s }));
        const idsOf = (L) => L.map((x) => x.id).join(',');
        const phChg = idsOf(phNow) !== idsOf(oldPh), dcChg = idsOf(dcNow) !== idsOf(oldDc);
        const gone = [...oldPh, ...oldDc].map((x) => x.id).filter((id) => ![...phNow, ...dcNow].some((x) => x.id === id));
        if (gone.length) {
          const r = await fetch(`${API}/drive/trash-files`, { method: 'POST', headers: { Authorization: 'Bearer ' + (await idToken()), 'Content-Type': 'application/json' }, body: JSON.stringify({ post: editing.id, ids: gone }) });
          if (!r.ok) throw new Error('드라이브에서 파일을 지우지 못했어요 (' + (await r.text()).slice(0, 60) + ')');
        }
        if (phChg) v.photos = phNow.length ? phNow.map((x) => { const o = { id: x.id }; ['w', 'h', 's'].forEach((k) => x[k] != null && (o[k] = x[k])); return o; }) : null;
        if (dcChg) v.docs = dcNow.length ? dcNow.map((x) => { const o = { id: x.id, n: x.n }; if (x.s != null) o.s = x.s; return o; }) : null;
        if (Object.keys(v).some((k) => !same(editing[k], v[k]))) {
          if (c === 'as' && !editing.asState) v.asState = { status: 'new', by: me.name, at: Date.now() };
          if (c === 'request' && !editing.asState) v.asState = { status: 'new', by: me.name, at: Date.now() };
          if (c !== 'as' && c !== 'request' && editing.asState) v.asState = null;
          await db.ref('board/posts/' + editing.id).update({ ...v, editedAt: Date.now() });
        }
      } else {
        const now = Date.now();
        const photos = picked.length ? await uploadPicked(v.siteName) : null;
        const docsUp = docs.length ? await uploadDocs(v.siteName) : null;
        const post = { ...v, uid: me.uid, name: me.name, at: now, commentCount: 0, ...(photos ? { photos } : {}), ...(docsUp ? { docs: docsUp } : {}) };
        Object.keys(post).forEach((k) => post[k] == null && delete post[k]);
        if (c === 'request') post.asState = { status: 'new', by: me.name, at: now };
        if (c === 'as') {
          post.asState = { status: 'new', by: me.name, at: now };
          const o = [...fW.querySelectorAll('input[name=owner]:checked')].map((x) => x.value).join(', ');
          if (o) post.asState.owner = o.slice(0, 120);
        }
        const ref = db.ref('board/posts').push();
        await ref.set(post);
        notifyPush(ref.key);
        if (!site && cat && cat !== c) { cat = c; drawCats(); drawList(); }
      }
      dW.close();
    } catch (er) { err('저장하지 못했어요: ' + er.message); }
    finally { $('#wSave').disabled = false; $('#wSave').textContent = editing ? '저장' : '올리기'; }
  };

  // ---------- 글 보기 + 댓글 + A/S 상태 ----------
  const dP = $('#dlgPost'), fC = $('#fCmt');
  let cmts = [];
  function asBox(p) {
    if (p.cat === 'request') { // 업데이트 요청: 처리 상태는 관리자만 바꿈
      if (!me || !me.admin) return '';
      const st = asStatus(p), s = p.asState || {};
      return `<div class="bd-asbox"><div class="bd-asrow">${Object.entries(AS).map(([k, l]) => `<button type="button" class="bd-asbtn ${k} ${k === st ? 'on' : ''}" data-as="${k}">${k === st ? '✓ ' : ''}${l}</button>`).join('')}</div><div class="bd-asrow"><span class="bd-sub">${s.by ? `${esc(s.by)} · ${ago(s.at)} 바꿈` : ''}</span></div></div>`;
    }
    if (p.cat !== 'as') return '';
    const st = asStatus(p), s = p.asState || {};
    return `<div class="bd-asbox"><div class="bd-asrow">${Object.entries(AS).map(([k, l]) => `<button type="button" class="bd-asbtn ${k} ${k === st ? 'on' : ''}" data-as="${k}">${k === st ? '✓ ' : ''}${l}</button>`).join('')}</div>
      <div class="bd-asrow"><b>담당자</b><span class="bd-sub">${s.by ? `${esc(s.by)} · ${ago(s.at)} 바꿈` : ''}</span></div>
      ${ownerChips(ownersOf(p), 'asOwner')}</div>`;
  }
  const telLink = (s) => { const n = String(s || '').replace(/[^\d+]/g, ''); return n.length >= 8 ? `<a href="tel:${n}">${esc(s)}</a>` : esc(s); };
  // 글·댓글 안의 https 주소는 새 창으로, 전화번호는 전화 걸기로 연결한다
  const linkPhones = (s) => esc(s).replace(/(https?:\/\/(?:(?!&quot;|&#39;|&lt;|&gt;)[^\s<>"'])+)|(0\d{1,2}[- .]?\d{3,4}[- .]?\d{4})/g, (m, u, ph) => {
    if (ph) return `<a href="tel:${ph.replace(/\D/g, '')}">${ph}</a>`;
    const t = u.match(/[.,)\]!?;:]+$/); const url = t ? u.slice(0, -t[0].length) : u;
    return `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>${t ? t[0] : ''}`;
  });
  function formView(p) {
    const f = p.form || {};
    const rows = p.cat === 'project'
      ? [['발주처명', esc(f.client)], ['형태', esc(f.type)], ['위치(현장주소)', [f.address ? `<a href="https://map.naver.com/p/search/${encodeURIComponent(f.address)}" target="_blank" rel="noopener">${esc(f.address)}</a>` : '', esc(f.addr2)].filter(Boolean).join(' ')], ['평수', esc(f.area)], ['공사기간', esc(f.period)], ['발주처 담당자', [esc(f.contact), telLink(f.phone)].filter(Boolean).join(' ')], ['기타', esc(f.etc)]]
      : [['발주처명', esc(p.siteName)], ['A/S 형태', esc(f.kind)], ['A/S 예정일', esc(mdDay(f.plan))], ['접수일', esc(mdDay(f.recv))], ['발주처 담당자', [esc(f.contact), telLink(f.phone)].filter(Boolean).join(' ')], ['요청내용', esc(f.req)]];
    return `<dl class="bd-form">${rows.filter((r) => r[1]).map((r) => `<dt>${r[0]}</dt><dd>${r[1]}</dd>`).join('')}</dl>`;
  }
  // 글 아래 버튼: 익명 글은 수정 없이 삭제만 (이 기기에서 쓴 글이거나 관리자)
  function actionsHtml(p) {
    if (p.cat === 'anon') { // 수정은 쓴 사람(이 기기의 열쇠)만, 관리자는 삭제만
      const mine = !!anonGet('p:' + p.id);
      return mine || (me && me.admin) ? `<div class="bd-acts">${mine ? '<button class="btn" type="button" data-a="edit">수정</button>' : ''}<button class="btn danger" type="button" data-a="del">삭제${mine ? ' (내가 쓴 글)' : ''}</button></div>` : '';
    }
    return canEdit(p) ? '<div class="bd-acts"><button class="btn" type="button" data-a="edit">수정</button><button class="btn danger" type="button" data-a="del">삭제</button></div>' : '';
  }
  async function anonEdit(body) {
    const r = await fetch(API + '/anon/edit', { method: 'POST', headers: { Authorization: 'Bearer ' + (await idToken()), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error((await r.text()) || '고치지 못했어요');
  }
  async function anonDelete(body) {
    const r = await fetch(API + '/anon/delete', { method: 'POST', headers: { Authorization: 'Bearer ' + (await idToken()), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error((await r.text()) || '삭제하지 못했어요');
  }
  function drawPost(p) {
    $('#pCat').innerHTML = `<span class="bd-chip ${esc(p.cat)}">${catLabel(p.cat)}</span>`;
    $('#pBody').innerHTML = `
      <div class="bd-meta"><b>${esc(authorName(p))}</b><span>${ago(p.at)}${p.editedAt || p.edited ? ' · 수정됨' : ''}</span></div>
      ${p.cat === 'project' ? `<div class="bd-ptitle">${esc(p.siteName)}</div>` : p.title ? `<div class="bd-ptitle">${esc(p.title)}</div>` : siteChip(p) ? `<div class="bd-sitebar">${siteChip(p)}</div>` : p.siteName ? `<div class="bd-sitebar"><span class="bd-site plain">${ICON_PIN}${esc(p.siteName)}</span></div>` : ''}
      ${p.form ? formView(p) : bodyText(p) ? `<div class="bd-text">${linkPhones(bodyText(p))}</div>` : ''}
      ${phGrid(p, true)}
      ${docBox(p, true)}
      ${rxBox(p)}
      ${asBox(p)}
      ${actionsHtml(p)}
      <ul class="bd-cmts">${cmts.length ? cmts.map((c) => `<li data-cid="${esc(c.id)}"><div class="who"><b>${esc(c.name || '익명')}</b><span>${ago(c.at)}</span>${me && (c.uid === me.uid || me.admin || (p.cat === 'anon' && anonGet('c:' + p.id + '/' + c.id))) ? '<button type="button" data-a="cdel">삭제</button>' : ''}</div>${pinTag(p, c)}<div class="t">${linkPhones(c.text)}</div></li>`).join('') : '<li class="none">첫 댓글을 달아 보세요.</li>'}</ul>`;
    hydrate($('#pBody'));
    $('#pBody').querySelectorAll('input[name=asOwner]').forEach((x) => (x.onchange = () => {
      const o = [...$('#pBody').querySelectorAll('input[name=asOwner]:checked')].map((y) => y.value).join(', ');
      setAs(p, asStatus(p), o);
    }));
  }
  function setAs(p, status, owner) {
    if (p.asState && asStatus(p) === status && String(p.asState.owner || '') === String(owner || '')) return; // 같은 값은 다시 저장 안 함
    const v = { status, by: me.name, at: Date.now() };
    if (owner) v.owner = owner.slice(0, 120);
    return db.ref('board/posts/' + p.id + '/asState').set(v).catch((e) => alert('바꾸지 못했어요: ' + e.message));
  }
  function openPost(id) {
    const p = findPost(id); if (!p) return;
    openId = id; cmts = [];
    drawPost(p);
    // 내가 읽은 글 기록 ("새 글" 표시용, 처음 열 때 한 번)
    // 읽음 표시: 익명 글은 서버에 "누가 언제 읽었나"를 남기지 않고 이 기기에만 기억
    if (p.cat === 'anon') anonMarkRead(id);
    else if (!myReads[id]) { const now = Date.now(); myReads[id] = now; db.ref('board/myreads/' + me.uid + '/' + id).set(now).catch(() => {}); }
    if (window.SBPush && SBPush.clear) SBPush.clear([id]); // 같은 계정의 다른 기기(컴퓨터 등)에 남은 이 글 알림도 지움
    fC.text.value = '';
    if (cmtRef) cmtRef.off();
    cmtRef = db.ref('board/comments/' + id).orderByChild('at');
    cmtRef.on('value', (s) => {
      const out = []; s.forEach((c) => { out.push({ id: c.key, ...c.val() }); });
      out.sort((a, b) => (a.at - b.at) || ((a.n || 0) - (b.n || 0)));
      cmts = out;
      refreshOpen();
    });
    if (!dP.open) dP.showModal();
  }
  dP.addEventListener('close', () => { openId = null; if (cmtRef) { cmtRef.off(); cmtRef = null; } if (!site && !trash) drawList(); });
  $('#pBody').onclick = async (e) => {
    const rxe = e.target.closest('[data-rxe]'); if (rxe) return setReact(openId, rxe.dataset.rxe);
    const dcb = e.target.closest('[data-doc]'); if (dcb) return downloadDoc(dcb);
    const cp = e.target.closest('[data-cpin]');
    if (cp) { const pp = findPost(openId), c = cmts.find((x) => x.id === cp.dataset.cpin); if (pp && c && c.pin) { openLB(pp, phList(pp).findIndex((x) => x.id === c.pin.ph)); pinOn = c.id; drawPins(); } return; }
    const phb = e.target.closest('.bd-phi');
    if (phb) { const pp = findPost(openId); if (pp) openLB(pp, +phb.dataset.pi); return; }
    if (e.target.closest('a[href^="#site="]')) { dP.close(); return; }
    const b = e.target.closest('button[data-a], button[data-as]'); if (!b) return;
    const p = findPost(openId); if (!p) return;
    if (b.dataset.as) return setAs(p, b.dataset.as, ownersOf(p).join(', '));
    if (b.dataset.a === 'edit') { dP.close(); openWrite(p); }
    if (b.dataset.a === 'del') {
      const mine = p.cat === 'anon' ? anonGet('p:' + p.id) : '';
      if (mine) { // 익명 글을 이 기기에서 쓴 사람: 열쇠로 바로 삭제 (댓글까지, 되돌릴 수 없음)
        if (!confirm('내가 쓴 익명 글을 삭제할까요?\n댓글까지 바로 지워지고 되돌릴 수 없어요.')) return;
        try { await anonDelete({ kind: 'post', post: p.id, key: mine }); dP.close(); }
        catch (err) { alert('삭제하지 못했어요: ' + err.message); }
        return;
      }
      if (!confirm(p.cat === 'anon' ? '이 익명 글을 삭제할까요?\n삭제한 글은 휴지통에 30일 동안 보관돼요. (누가 썼는지는 알 수 없어요)' : '이 글을 삭제할까요?\n삭제한 글은 휴지통에 30일 동안 보관돼요.')) return;
      try { await db.ref('board/posts/' + p.id + '/deleted').set({ by: me.uid, name: me.name, at: Date.now() }); dP.close(); if (site === p.id) location.hash = ''; }
      catch (err) { alert('삭제하지 못했어요: ' + err.message); }
    }
    if (b.dataset.a === 'cdel') {
      const cid = b.closest('li').dataset.cid, mine = p.cat === 'anon' ? anonGet('c:' + p.id + '/' + cid) : '';
      if (!confirm('이 댓글을 삭제할까요?')) return;
      try {
        if (mine) await anonDelete({ kind: 'comment', post: p.id, cid, key: mine }); // 익명 댓글: 쓴 기기의 열쇠로
        else await db.ref('board/comments/' + p.id + '/' + cid).remove();
        db.ref('board/posts/' + p.id + '/commentCount').transaction((n) => Math.max(0, (n || 1) - 1));
      } catch (err) { alert('삭제하지 못했어요: ' + err.message); }
    }
  };
  fC.onsubmit = async (e) => {
    e.preventDefault();
    const text = fC.text.value.trim(); if (!text || !openId) return;
    const id = openId;
    fC.text.disabled = true;
    try {
      const pp = findPost(id);
      if (pp && pp.cat === 'anon') { // 익명 댓글: 쓴 사람 정보 없이, 시각은 분 단위로, 지울 열쇠는 이 기기에만
        const key = hexRand(16), cid = rid();
        anonSave('c:' + id + '/' + cid, key);
        await db.ref('board/comments/' + id + '/' + cid).set({ text, at: Math.floor(srvNow() / 60000) * 60000, n: cmts.length + 1, dh: await sha256hex(key) });
        db.ref('board/posts/' + id + '/commentCount').transaction((n) => (n || 0) + 1);
      } else {
        await addComment(id, text);
      }
      fC.text.value = '';
    } catch (err) { alert('댓글을 달지 못했어요: ' + err.message); }
    finally { fC.text.disabled = false; fC.text.focus(); }
  };
  document.querySelectorAll('.bd-dlg [data-close]').forEach((b) => (b.onclick = () => b.closest('dialog').close()));
  [dW, dP].forEach((d) => d.addEventListener('click', (e) => { if (e.target === d) d.close(); }));

  // ---------- 새 글 알림 (켜기/끄기, 글 올린 뒤 알림 보내기: worker/push.js) ----------
  async function drawBell() {
    const b = $('#bell'); if (!b) return;
    if (!window.SBPush || (!SBPush.supported() && !SBPush.ios)) { b.classList.add('hidden'); return; }
    const st = await SBPush.status().catch(() => 'off');
    b.dataset.on = st; b.textContent = st === 'on' ? '🔔 새 글 알림 켜짐' : '🔕 새 글 알림 켜기';
  }
  $('#bell').onclick = async () => {
    const b = $('#bell');
    try {
      if (b.dataset.on === 'on') { if (!confirm('이 기기에서 알림(새 글·새 일정)을 끌까요?')) return; await SBPush.disable(db, me.uid); }
      else { b.disabled = true; await SBPush.enable(db, me.uid); alert('이제 이 기기에서 새 글·새 일정 알림을 받아요.'); }
    } catch (e) { if (e.code === 'ios-install') SBPush.iosGuide(); else alert(e.message); }
    finally { b.disabled = false; drawBell(); }
  };
  async function notifyPush(id) {
    try {
      const api = String(window.SB_BAND_API || '').replace(/\/$/, ''); if (!api) return;
      const t = await firebase.auth().currentUser.getIdToken();
      fetch(api + '/push/notify', { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ post: id }) }).catch(() => {});
    } catch {}
  }

  // ---------- 시작 ----------
  // 홈의 "안 끝난 A/S" 링크: band.html#cat=as&open=1
  { const h = new URLSearchParams(location.hash.slice(1)); if (h.has('cat')) { cat = h.get('cat') || ''; asOpenOnly = h.get('open') === '1'; history.replaceState(null, '', location.pathname + location.search); } }
  drawCats();
  if (!window.SBAuth || !SBAuth.enabled()) {
    $('#write').classList.add('hidden');
    document.querySelector('.bd-head').classList.add('hidden');
    $('#list').innerHTML = `<div class="bd-empty"><b>Band 는 지금 시험 중이에요.</b><br>관리자에게 초대받은 분은 아래 버튼을 눌러<br>구글 계정으로 로그인해 주세요.<br><br><a class="btn primary" href="band.html?login=google">구글 로그인으로 들어가기</a></div>`;
    return;
  }
  SBAuth.start().then((a) => {
    me = a; db = firebase.database();
    $('#list').innerHTML = '<div class="bd-empty">불러오는 중…</div>';
    db.ref('.info/serverTimeOffset').on('value', (o) => { srvOff = o.val() || 0; });
    drawBell();
    checkDrive().then(() => { if (dW.open && !editing) showPhotoBox(null); });
    db.ref('board/myreads/' + a.uid).on('value', (s) => { myReads = s.val() || {}; if (!site && !trash && !openId) drawList(); });
    // A/S 담당자 목록 = 주간 스케줄 직원표 전 직원 (이름 + 직급)
    db.ref('spaces/' + a.spaceKey + '/data/members').once('value').then((s) => {
      const v = s.val(); staff = (Array.isArray(v) ? v : Object.values(v || {})).filter((m) => m && m.name).map((m) => ({ name: String(m.name).trim(), rank: String(m.rank || '').trim(), teamId: m.teamId || '' }));
    }).catch(() => {});
    db.ref('spaces/' + a.spaceKey + '/data/mteams').once('value').then((s) => {
      const v = s.val(); teams = (Array.isArray(v) ? v : Object.values(v || {})).filter((t) => t && t.name);
    }).catch(() => {});
    ['projects', 'groups'].forEach((k) => db.ref('spaces/' + a.spaceKey + '/data/' + k).on('value', (s) => { sched[k] = window.SBSite ? SBSite.list(s.val()) : []; if (dW.open) refreshSiteSel(); if (site) drawSiteHead(); }));
    listenProjects();
    listenPhotos();
    listen();
    route();
  });
})();
