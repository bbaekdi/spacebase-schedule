// 업데이트 안내 팝업: 내가 아직 못 본 "바뀐 내용"을 열 때 한 번 보여 주고, [확인]을 누르면 이 기기에서는 다시 안 떠요.
// 내용은 updates.js 에 있다. (웹사이트와 데스크톱 앱 화면 모두에서 같은 파일을 쓴다)
(function () {
  const KEY = 'sb_seen_updates';
  const MAX = 5; // 한 번에 보여 줄 최대 개수 (처음 쓰는 기기에서 너무 길어지지 않게)
  const list = Array.isArray(window.SB_UPDATES) ? window.SB_UPDATES : [];
  if (!list.length) return;
  const lsGet = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
  const lsSet = (a) => { try { localStorage.setItem(KEY, JSON.stringify(a.slice(-100))); } catch {} };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const css = document.createElement('style');
  css.textContent = `
  #sbWn{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(5,4,3,.45);font-family:"SB Noto Sans KR","Malgun Gothic","맑은 고딕","Apple SD Gothic Neo","Noto Sans KR",sans-serif;color:#050403}
  #sbWn *{box-sizing:border-box}
  #sbWn .wn{background:#fff;border:2px solid #050403;width:min(460px,100%);max-height:min(640px,calc(100vh - 32px));display:flex;flex-direction:column;box-shadow:6px 6px 0 rgba(5,4,3,.25)}
  #sbWn .wn-h{background:#f6bf26;border-bottom:2px solid #050403;padding:12px 14px;display:flex;align-items:center;gap:8px}
  #sbWn .wn-h b{font-size:16px;flex:1}
  #sbWn .wn-h button{border:0;background:none;font-size:18px;line-height:1;cursor:pointer;padding:4px 6px;color:#050403}
  #sbWn .wn-b{padding:14px 16px;overflow:auto;-webkit-overflow-scrolling:touch}
  #sbWn .wn-d{font-size:12px;font-weight:700;background:#050403;color:#f6bf26;display:inline-block;padding:2px 8px;margin:0 0 8px}
  #sbWn .wn-g+.wn-g{margin-top:16px;padding-top:14px;border-top:1px dashed #b9bcc2}
  #sbWn ul{list-style:none;margin:0;padding:0}
  #sbWn li{padding:8px 0 8px 22px;position:relative;font-size:14px;line-height:1.5}
  #sbWn li:before{content:"";position:absolute;left:3px;top:14px;width:9px;height:9px;background:#f6bf26;border:1.5px solid #050403}
  #sbWn li b{display:block;font-size:14.5px}
  #sbWn li span{color:#4a4d54;font-size:13.5px}
  #sbWn .wn-f{padding:12px 16px;border-top:2px solid #050403;display:flex;gap:8px;align-items:center;background:#f3f5f8}
  #sbWn .wn-f small{flex:1;color:#6b6f78;font-size:12px}
  #sbWn .wn-ok{border:2px solid #050403;background:#f6bf26;color:#050403;font:inherit;font-weight:700;font-size:15px;padding:9px 26px;cursor:pointer;min-height:42px}
  #sbWn .wn-ok:hover{background:#e6ab10}`;
  document.head.appendChild(css);

  function render(items, onDone) {
    const el = document.createElement('div');
    el.id = 'sbWn';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', '업데이트 안내');
    el.innerHTML = `<div class="wn">
      <div class="wn-h"><b>📢 업데이트 안내</b><button type="button" class="wn-x" aria-label="닫기">✕</button></div>
      <div class="wn-b">${items.map((u) => `<div class="wn-g"><div class="wn-d">${esc(u.date || '')}${u.title ? ' · ' + esc(u.title) : ''}</div><ul>${(u.items || []).map((i) => `<li><b>${esc(i.t)}</b>${i.d ? `<span>${esc(i.d)}</span>` : ''}</li>`).join('')}</ul></div>`).join('')}</div>
      <div class="wn-f"><small>화면이 이전 그대로면 Ctrl+F5 (폰은 새로고침)</small><button type="button" class="wn-ok">확인</button></div></div>`;
    const close = () => { document.removeEventListener('keydown', onKey); el.remove(); onDone && onDone(); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    el.querySelector('.wn-ok').onclick = close;
    el.querySelector('.wn-x').onclick = close;
    document.addEventListener('keydown', onKey);
    document.body.appendChild(el);
    el.querySelector('.wn-ok').focus();
  }

  // 로그인 칸(비밀번호 입력)이 떠 있거나 이미 팝업이 있으면 보여 주지 않는다. 다음에 열 때 다시 확인한다.
  function ready() {
    if (document.getElementById('sbWn')) return false;
    const gate = document.getElementById('gate');
    if (gate && !gate.classList.contains('hidden')) return false;
    if (document.querySelector('dialog[open]')) return false;
    return true;
  }
  function check() {
    const seen = lsGet();
    const fresh = list.filter((u) => u && u.id && !seen.includes(u.id)).slice(0, MAX);
    if (!fresh.length || !ready()) return;
    render(fresh, () => lsSet(seen.concat(fresh.map((u) => u.id))));
  }
  window.SBWhatsNew = { show: () => render(list.slice(0, MAX)), check };
  const go = () => setTimeout(check, 1200);
  if (document.readyState === 'complete') go(); else window.addEventListener('load', go);
})();
