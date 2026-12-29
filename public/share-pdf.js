// PDF 로 공유: 휴대폰·태블릿에서 표를 인쇄 모양 그대로 PDF 파일로 만들어 "공유" 창(굿노트 등)으로 보낸다.
// 쓰는 곳: Site 공정표, 주간 스케줄. 도구(html2canvas, jsPDF)는 버튼을 처음 누를 때만 불러온다 (public/vendor, MIT 라이선스).
// PDF 를 다 만들면 바로 공유 창을 연다. 브라우저가 "누른 지 오래됐다"며 막을 때만 "공유하기" 버튼을 한 번 더 누르게 한다.
// 빨리 만들도록 도구는 버튼이 보일 때 미리 불러 둔다 (preload).
(function () {
  const load = (src) => new Promise((ok, no) => {
    if (document.querySelector(`script[data-sp="${src}"]`)) return ok();
    const s = document.createElement('script'); s.src = src; s.dataset.sp = src; s.onload = ok; s.onerror = () => no(new Error('불러오기 실패: ' + src)); document.head.append(s);
  });
  // 파일 공유가 되는 브라우저인지 (휴대폰·태블릿 사파리·크롬). 데스크톱 앱(file:)에서는 보통 안 됨 → 버튼을 숨긴다.
  function canShareFiles() {
    try { return !!(navigator.canShare && navigator.canShare({ files: [new File(['x'], 'a.pdf', { type: 'application/pdf' })] })); } catch { return false; }
  }
  const PAPER = { A3: [420, 297], A4: [297, 210] };
  function overlay() {
    const o = document.createElement('div'); o.className = 'sp-ov'; o.setAttribute('data-html2canvas-ignore', '');
    o.innerHTML = '<div class="sp-box"><b class="sp-msg">PDF 만드는 중…</b><div class="sp-acts"></div></div>';
    o.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:16px;';
    o.firstChild.style.cssText = 'background:#fff;color:#111;padding:20px;min-width:240px;max-width:100%;text-align:center;font:600 15px/1.5 sans-serif;border:1px solid #000;';
    document.body.append(o);
    return o;
  }
  const btn = (t, primary) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.style.cssText = `margin:12px 4px 0;padding:9px 16px;font:700 14px sans-serif;border:1px solid #000;background:${primary ? '#f6bf26' : '#fff'};color:#000;cursor:pointer;`; return b; };
  // opts: { name: 파일 이름(확장자 없이), paper: 'A3'|'A4', prepare(): 찍을 요소를 돌려줌, cleanup(), scale, title }
  async function sharePdf(opts) {
    const o = overlay(), msg = o.querySelector('.sp-msg'), acts = o.querySelector('.sp-acts');
    const close = () => o.remove();
    let el = null;
    try {
      await Promise.all([load('vendor/html2canvas.min.js'), load('vendor/jspdf.umd.min.js')]);
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      el = await opts.prepare();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const canvas = await window.html2canvas(el, { scale: opts.scale || 2, backgroundColor: '#ffffff', logging: false, useCORS: true,
        windowWidth: Math.max(document.documentElement.clientWidth, el.scrollWidth), windowHeight: Math.max(document.documentElement.clientHeight, el.scrollHeight),
        onclone: opts.onclone });
      if (opts.cleanup) opts.cleanup(); el = null;
      const [pw, ph] = PAPER[opts.paper] || PAPER.A4;
      const pdf = new window.jspdf.jsPDF({ orientation: 'landscape', unit: 'mm', format: (opts.paper || 'A4').toLowerCase(), compress: true });
      // 종이 안에 비율 그대로 (opts.fill = 위쪽부터 채움)
      const m = opts.margin || 0, aw = pw - 2 * m, ah = ph - 2 * m; // opts.margin = 종이 여백(mm)
      let w = aw, h = (canvas.height / canvas.width) * aw;
      if (h > ah) { h = ah; w = (canvas.width / canvas.height) * ah; }
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', (pw - w) / 2, opts.fill ? m : (ph - h) / 2, w, h, undefined, 'FAST');
      const file = new File([pdf.output('blob')], (opts.name || 'SPACEBASE').replace(/[\\/:*?"<>|]/g, '_') + '.pdf', { type: 'application/pdf' });
      // 바로 공유 창 열기. 만드는 시간이 길어 브라우저가 막으면(NotAllowedError) 아래 "공유하기" 버튼 창으로 대신함
      if (canShareFiles() && !opts.ask) { // ask: PC 도 쓰는 곳은 공유·저장을 고르게
        try { await navigator.share({ files: [file], title: opts.title || file.name }); return close(); }
        catch (e) { if (e && e.name === 'AbortError') return close(); }
      }
      msg.textContent = 'PDF 가 준비됐어요.';
      const go = btn('공유하기', true), save = btn('저장'), no = btn('닫기');
      go.onclick = async () => { try { await navigator.share({ files: [file], title: opts.title || file.name }); close(); } catch (e) { if (e && e.name !== 'AbortError') msg.textContent = '공유가 안 돼요. "저장"을 눌러 주세요.'; } };
      save.onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000); };
      no.onclick = close;
      if (canShareFiles()) acts.append(go);
      acts.append(save, no);
    } catch (e) {
      if (el && opts.cleanup) opts.cleanup();
      msg.textContent = 'PDF 를 만들지 못했어요. 잠시 뒤 다시 해 주세요.';
      const no = btn('닫기'); no.onclick = close; acts.append(no);
      console.warn('[share-pdf]', e);
    }
  }
  const preload = () => setTimeout(() => { load('vendor/html2canvas.min.js').catch(() => {}); load('vendor/jspdf.umd.min.js').catch(() => {}); }, 3000);
  window.SBSharePdf = { sharePdf, canShareFiles, preload };
})();
