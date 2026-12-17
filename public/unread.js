// 홈 종 아이콘: 안 읽은 Band 새 글만 모아 보는 창. 안 읽음 규칙은 band.js 의 isNew 와 같게 유지한다.
(async function () {
  const bar = document.querySelector('.toplinks');
  if (!bar || !window.SBAuth || !SBAuth.enabled()) return;
  const me = await SBAuth.start(), db = firebase.database(), esc = WS.esc;
  const NEW_DAYS = 14, CAT = { photo: '현장 사진', as: 'A/S', project: '프로젝트', notice: '공지글', request: '업데이트 요청', anon: '익명게시판' };
  const ls = (k) => { try { return JSON.parse(localStorage.getItem(k) || '{}'); } catch { return {}; } };
  let posts = [], reads = {};
  const unread = () => {
    const anonRead = ls('bd_anon_read'), anonMine = ls('bd_anon');
    return posts.filter((p) => !p.deleted && CAT[p.cat] && Date.now() - p.at < NEW_DAYS * 864e5 && (p.cat === 'anon' ? !anonRead[p.id] && !anonMine['p:' + p.id] : !reads[p.id] && p.uid !== me.uid)).sort((a, b) => b.at - a.at);
  };
  const ago = (t) => { const s = (Date.now() - t) / 1000; return s < 60 ? '방금' : s < 3600 ? Math.floor(s / 60) + '분 전' : s < 86400 ? Math.floor(s / 3600) + '시간 전' : Math.floor(s / 86400) + '일 전'; };
  const first = (p) => String(p.cat === 'project' ? p.siteName : p.title || p.text || (p.photos ? '📷 사진' : '')).split('\n')[0].slice(0, 60);

  const btn = document.createElement('a');
  btn.href = '#'; btn.id = 'unreadBell'; btn.title = '안 읽은 새 글'; btn.setAttribute('aria-label', '안 읽은 새 글');
  btn.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 21h4"/></svg><b hidden></b>';
  bar.insertBefore(btn, bar.querySelector('a[href="notify.html"]'));
  const dlg = document.createElement('dialog'); dlg.id = 'unreadDlg'; document.body.appendChild(dlg);

  // 모두 읽음: 일반 글은 Band 가 글을 열 때 남기는 것과 같은 기록(board/myreads), 익명 글은 이 기기에만 기록
  const markAll = () => {
    const now = Date.now(), up = {}, anon = ls('bd_anon_read');
    const list = unread();
    list.forEach((p) => { if (p.cat === 'anon') anon[p.id] = 1; else up[p.id] = now; });
    try { localStorage.setItem('bd_anon_read', JSON.stringify(anon)); } catch {}
    if (window.SBPush && SBPush.clear) SBPush.clear(list.map((p) => p.id)); // 다른 기기 알림도 지움
    if (Object.keys(up).length) { Object.assign(reads, up); db.ref('board/myreads/' + me.uid).update(up).catch(() => {}); }
    draw();
  };
  const draw = () => {
    const list = unread(), n = list.length, b = btn.querySelector('b');
    b.hidden = !n; b.textContent = n > 99 ? '99+' : n;
    dlg.innerHTML = `<div class="un-head"><b>안 읽은 새 글 ${n}</b><span class="un-acts">${n ? '<button type="button" class="un-all">모두 읽음</button>' : ''}<button type="button" class="un-x" aria-label="닫기">✕</button></span></div>` +
      (n ? '<ul class="un-list">' + list.map((p) => `<li><a href="band.html#post=${encodeURIComponent(p.id)}"><span class="bd-chip ${esc(p.cat)}">${CAT[p.cat]}</span><span class="t">${p.siteName && p.cat !== 'project' ? `<b>${esc(p.siteName)}</b> · ` : ''}${esc(first(p))}</span><small>${p.cat === 'anon' ? '' : esc(p.name || '') + ' · '}${ago(p.at)}</small></a></li>`).join('') + '</ul>' : '<p class="un-empty">안 읽은 새 글이 없어요.</p>');
    dlg.querySelector('.un-x').onclick = () => dlg.close();
    const all = dlg.querySelector('.un-all'); if (all) all.onclick = markAll;
  };
  btn.onclick = (e) => { e.preventDefault(); draw(); dlg.showModal(); };
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  db.ref('board/posts').orderByChild('at').limitToLast(50).on('value', (s) => { posts = []; s.forEach((c) => { posts.push({ id: c.key, ...c.val() }); }); draw(); });
  db.ref('board/myreads/' + me.uid).on('value', (s) => { reads = s.val() || {}; draw(); });
  window.addEventListener('pageshow', draw); // 글을 읽고 뒤로 왔을 때 익명 글 읽음(이 기기 기록)도 반영
})();
