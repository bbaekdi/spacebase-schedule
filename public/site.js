// Site: 현장 공정 스케줄표 + 출근 (구글 로그인 회원만)
// 현장 목록·소장은 주간 스케줄에서 읽기만 한다. 공정·출근은 Firebase site/<현장id>/... (site-core.js)
// 화면: 왼쪽 = 현장 목록, 오른쪽 = 현장 머리 + 회사 공정표 양식 표(공종 · 공종 상세 · 공사기간 날짜 칸, 하는 날은 회색 칸) + 아래 3주 캘린더.
// 캘린더(공정표 위, 지난주·이번 주·다음 주): 막대는 "공종 며칠" 만(그 공종 공정이 하나라도 있는 날). 이번 주만 색을 채우고 지난주·다음 주는 속이 빈 점선.
//   PC 에서 막대를 끌면 그 공종의 모든 공정이 같이 옮겨짐. 넣기·늘리기·지우기·그날 쉬기는 공정표에서만 (같은 기능은 한 가지 방법).
// 표: PC 빈 칸 끌기 = 일정 넣기(일정 없는 공정), 회색 칸 끌기 = 옮기기, 끝 손잡이 = 늘리기·줄이기, 이름 옆 ✕ = 지우기, 칸 누르기 = 그날 켜고 끄기. 휴대폰은 칸 누르기.
// 착공·준공 고치기 = 주간 스케줄 공사기간(period 글자)도 같이 바뀜. 일정 등록 = 회사 캘린더(calendar/items/site-<현장id>-<YYYYMMDD>)에 현장 이름으로 오늘 하루(종일) 한 건.
// 현장 직접 등록(수주 전): site/m-<번호>/info {name, st, en, boss, uid, by, at} — 주간 스케줄에는 안 넣음. 회원 누구나 등록, 고치기·삭제·옮기기는 만든 사람·관리자.
//   삭제 = 현장 이름을 그대로 써야 지워짐(info + 공정 + 캘린더 일정). 수주되면 "주간 스케줄 현장으로 옮기기" = 공정을 그 현장으로 옮기고 직접 등록 현장은 정리.
(function () {
  const S = SBSite, esc = WS.esc;
  // Design 메뉴(design.html) = 같은 화면을 설계팀 스케줄로 씀. 저장 자리만 site/<id>/design (시공 공정 tasks 와 따로)
  const DESIGN = document.body.dataset.page === 'design', NODE = DESIGN ? 'design' : 'tasks';
  const CAL = DESIGN ? '설계 캘린더' : '공정 캘린더';
  const PRESET = [['수주 전', ['실측 및 미팅', '도면 및 이미지', '3D', '제안서', '견적']], ['수주 후', ['킥오프 미팅', '평면 수정', '3D 수정', '수정안 제출', '견적 수정', '제안서', '평면류', '입면류', '도면 최종', '마감재 선정', '마감재 리스트', '먹미팅', '제작 가구 도면', '제작 가구 미팅', '기성가구·조명·하드웨어 제안서', '기성가구 미팅', '사인 작업', '사인 미팅', '착공', '준공']]];
  const $ = (s) => document.querySelector(s);
  const WD = ['일', '월', '화', '수', '목', '금', '토'];
  const H = () => window.SB_HOLIDAYS || {};
  const sundayOf = (d) => S.addDays(d, -S.parse(d).getDay());
  let me = null, db = null, base = null, sched = { projects: [], groups: [], members: [], mteams: [] }, siteData = {}, cur = null, projKeys = {};
  let perOpen = false, calOpen = false, newOpen = false, moveOpen = false, scrolledFor = null, focusSel = null, rowDrag = null;
  const home = () => S.addDays(sundayOf(S.today()), -7); // 지난주 일요일부터 3주
  let weekBase = home();
  const canDrag = () => matchMedia('(pointer: fine)').matches && innerWidth > 900;
  let preview = null; // 끄는 동안 바뀐 모습 {tasks: {공정id: {start,end,plus,minus}}} (표는 공정 하나, 캘린더는 공종 통째)
  const withPreview = (tl) => (preview ? tl.map((t) => (preview.tasks[t.id] ? { ...t, ...preview.tasks[t.id], id: t.id } : t)) : tl);
  const isLive = (id) => !!(preview && preview.tasks[id]);

  // 공정표 고치기: 관리자 + 공무팀·시공팀(구성원 표의 팀) + 그 현장 소장 + 직접 등록 현장 만든 사람. 나머지는 보기만
  const canEdit = (site) => (DESIGN ? S.canEditDesign : S.canEditSite)(site, sched.members, sched.mteams, me);
  // 직접 등록 현장의 정보 고치기·삭제·옮기기: 만든 사람 + 관리자 (규칙도 같음)
  const canManage = (site) => !DESIGN && !!me && !!site && site.manual && (me.admin || site.uid === me.uid);
  const canCreate = () => !DESIGN && !!me;
  const tasksOf = (id) => (siteData[id] && siteData[id][NODE]) || {};
  const dayCls = (d) => { const w = S.parse(d).getDay(); return w === 0 || H()[d] ? 'red' : w === 6 ? 'blue' : ''; };
  // 파스텔 그라데이션 (노랑 → 연두 → 초록 → 민트 → 하늘 → 파랑) 14칸. 옆 공종끼리 색이 멀도록 5칸씩 건너 고름
  const PAL = Array.from({ length: 14 }, (_, i) => { const h = Math.round(48 + i * (170 / 13)); return { fill: `hsl(${h} 70% 76%)`, line: `hsl(${h} 48% 36%)` }; });
  const lists = () => {
    const L = S.sites(sched, undefined, siteData, DESIGN);
    if (!DESIGN) return L;
    // Design 은 주간 스케줄과 똑같이: PROJECT(수주) + 수주 전, 적힌 순서대로. Site 에서 직접 등록한 현장은 안 보임
    L.all.forEach((s) => { s.st = s.en = null; });
    const won = L.all.filter((s) => !s.manual && !L.bid.includes(s));
    return { active: won, bid: L.bid, undated: [], past: [], manual: [], all: won.concat(L.bid) };
  };
  const flash = (msg) => { const d = document.createElement('div'); d.className = 'st-flash'; d.textContent = msg; document.body.append(d); setTimeout(() => d.remove(), 3500); };
  const catOf = (t) => String(t.cat || '').trim() || '기타';
  const bigDate = (d) => (d ? `${d.slice(2, 4)}.${d.slice(5, 7)}.${d.slice(8)}<em>${WD[S.parse(d).getDay()]}</em>` : '<em class="no">미정</em>');

  // ---------- 왼쪽: 현장 목록 ----------
  function sitesHtml() {
    const L = lists();
    const item = (s) => `<a href="#s=${encodeURIComponent(s.id)}" class="${cur && cur.id === s.id ? 'on' : ''}"><span class="dot"></span><span class="nm">${esc(s.name)}</span>${DESIGN ? '' : `<span class="pc">${S.progress(tasksOf(s.id))}%</span>`}</a>`;
    return `<h3>${DESIGN ? 'PROJECT (수주)' : '진행 현장'}</h3>${L.active.length ? L.active.map(item).join('') : `<div class="st-none">${DESIGN ? '수주한 현장이 없어요.' : '지금 공사기간인 현장이 없어요.'}</div>`}
      ${L.bid.length ? `<h3 style="margin-top:14px">수주 전</h3>${L.bid.map(item).join('')}` : ''}
      ${L.undated.length ? `<h3 style="margin-top:14px">준비 · 기간 미정</h3>${L.undated.map(item).join('')}` : ''}
      ${L.past.length ? `<details><summary>지난 현장 (${L.past.length})</summary>${L.past.map(item).join('')}</details>` : ''}
      ${L.manual.length ? `<h3 style="margin-top:14px">수주 전 · 직접 등록</h3>${L.manual.map(item).join('')}` : ''}
      ${canCreate() ? `<button type="button" class="btn st-new" data-newsite>＋ 현장 직접 등록</button>` : ''}`;
  }
  function drawSide() { $('#side').innerHTML = sitesHtml(); }
  function pickHtml() {
    const L = lists();
    const opt = (s) => `<option value="${esc(s.id)}" ${cur && cur.id === s.id ? 'selected' : ''}>${esc(s.name)}</option>`;
    return `<select class="st-pick" id="pick" aria-label="현장 고르기">${L.active.length ? `<optgroup label="${DESIGN ? 'PROJECT (수주)' : '진행 현장'}">${L.active.map(opt).join('')}</optgroup>` : ''}${L.bid.length ? `<optgroup label="수주 전">${L.bid.map(opt).join('')}</optgroup>` : ''}${L.undated.length ? `<optgroup label="준비 · 기간 미정">${L.undated.map(opt).join('')}</optgroup>` : ''}${L.past.length ? `<optgroup label="지난 현장">${L.past.map(opt).join('')}</optgroup>` : ''}${L.manual.length ? `<optgroup label="수주 전 · 직접 등록">${L.manual.map(opt).join('')}</optgroup>` : ''}</select>${canCreate() ? '<button type="button" class="btn st-newm" data-newsite>＋ 현장 직접 등록</button>' : ''}`;
  }

  // ---------- 오른쪽: 현장 머리 + 공정표 ----------
  function drawMain() {
    const L = lists();
    if (newOpen && canCreate()) { if ($('.st-newf')) return; $('#main').innerHTML = newForm(); const f = $('.st-newf input[name=name]'); if (f && !f.value) f.focus(); return; }
    if (!cur) {
      $('#main').innerHTML = (L.all.length ? '<div class="st-empty">왼쪽에서 현장을 골라 주세요.</div>'
        : '<div class="st-empty">주간 스케줄 <b>PROJECT</b> 구분에 현장이 없어요.<br>주간 스케줄에 현장과 공사기간을 넣으면 여기에 나와요.<br>수주 전 현장은 "＋ 현장 직접 등록"으로 만들 수 있어요.</div>') + (canCreate() ? '<div style="text-align:center"><button type="button" class="btn st-newm" data-newsite style="display:inline-block">＋ 현장 직접 등록</button></div>' : '');
      return;
    }
    const keep = $('.gt-scroll'), sl = keep ? keep.scrollLeft : null;
    const s = cur, day = S.today(), tasks = tasksOf(s.id), tl = S.taskList(tasks);
    const mg = S.managers(s, sched.members);
    const pc = S.progress(tasks), nowT = S.todayTasks(tasks, day), nx = S.nextTask(tasks, day);
    const state = s.en && s.en < day ? ['end', '끝남'] : s.st && s.st > day ? ['soon', '준비 중'] : ['', '진행 중'];
    const wk0 = sundayOf(day), weekDays = [...Array(7)].map((_, i) => S.addDays(wk0, i));
    const weekCount = tl.filter((t) => weekDays.some((d) => S.activeOn(t, d))).length;
    $('#main').innerHTML = `${pickHtml()}
      <div class="st-head card">
        <div class="tt"><h1>${esc(s.name)}${s.manual ? '<span class="st-mtag" title="주간 스케줄에 없는, Site 에서 직접 등록한 현장이에요">수주 전 · 직접 등록</span>' : ''}</h1>
          <div class="st-per">${DESIGN ? `<span class="pt">공사기간: ${esc(s.period || '미정')}</span>` : `<span class="pd"><small>착공</small><b>${bigDate(s.st)}</b></span><span class="pa">→</span><span class="pd"><small>준공</small><b>${bigDate(s.en)}</b></span>${!s.st && !s.en ? `<span class="pt">공사기간: ${esc(s.period || '미정')}</span>` : ''}`}${!DESIGN && (s.manual ? canManage(s) : canEdit(s)) ? '<button type="button" class="btn st-peredit" data-per>수정</button>' : ''}</div>
          <div class="sub">${DESIGN ? '설계 담당: ' + esc((s.p && s.p.design) || '아직 없어요') : '소장: ' + (mg.length ? mg.map((m) => esc((m.name + ' ' + m.rank).trim())).join(', ') : s.manual ? '아직 안 정했어요' : '주간 스케줄 "시공 담당"이 비어 있어요')}</div>
          ${perOpen && (s.manual ? canManage(s) : canEdit(s)) ? (s.manual ? infoForm(s) : perForm(s)) : ''}
          ${moveOpen && canManage(s) ? moveForm(s) : ''}
          ${calOpen && canEdit(s) ? calForm(s) : ''}</div>
        <div class="st-attend">${DESIGN ? '' : `<span class="st-badge ${state[0]}">${state[1]}</span>`}
          ${!DESIGN && canEdit(s) ? '<button class="btn primary" type="button" data-calreg title="회사 캘린더에 현장 이름으로 오늘 하루(종일) 일정과 오늘 공정 내용을 올려요">일정 등록</button>' : ''}
          ${canManage(s) ? '<span class="st-mbtns"><button class="btn" type="button" data-movesite title="수주되어 주간 스케줄에 현장이 생기면, 이 공정표를 그 현장으로 옮겨요">주간 스케줄로 옮기기</button><button class="btn danger" type="button" data-delsite title="이 현장과 공정표를 모두 지워요">현장 삭제</button></span>' : ''}</div>
      </div>
      ${DESIGN ? '' : `<div class="st-stats">
        <div class="st-stat"><div class="k">진행 현장</div><div class="v">${L.active.length}</div><div class="s">공사기간 안 (착공 7일 전부터)</div></div>
        <div class="st-stat"><div class="k">오늘 공정</div><div class="v">${nowT.length}<small> 개</small></div><div class="s">${nowT.length ? nowT.map((t) => esc(t.name)).join(', ') : '오늘은 공정이 없어요'}</div></div>
        <div class="st-stat"><div class="k">이번 주 공정</div><div class="v">${weekCount}<small> / ${tl.length}</small></div><div class="s">${S.md(weekDays[0])} ~ ${S.md(weekDays[6])}</div></div>
        <div class="st-stat"><div class="k">진행률</div><div class="v">${pc}<small>%</small></div><div class="st-bar"><i style="width:${pc}%"></i></div><div class="s">공정 일정이 지난 만큼 · 완료 ${tl.filter((t) => t.done).length} / ${tl.length}</div></div>
      </div>
      `}
      ${calCard(s, withPreview(tl), canEdit(s))}
      ${DESIGN ? '' : gtCard(s, tl, canEdit(s))}`;
    fitHol();
    if (focusSel) { const el = $(focusSel); if (el) { el.focus(); if (el.select) el.select(); focusSel = null; } }
    const pick = $('#pick'); if (pick) pick.onchange = () => { location.hash = 's=' + encodeURIComponent(pick.value); };
    // 옆으로 밀어 둔 자리 유지, 처음 열 때는 오늘이 보이게
    const sc = $('.gt-scroll');
    if (sc) {
      if (sl !== null && scrolledFor === s.id) sc.scrollLeft = sl;
      else { scrolledFor = s.id; const td = sc.querySelector('thead th.td'); if (td) { const fx = (sc.querySelector('th.nm') || {}).offsetLeft + (sc.querySelector('th.nm') || {}).offsetWidth || 0; sc.scrollLeft = Math.max(0, td.offsetLeft - fx - (sc.clientWidth - fx) / 2); } }
    }
  }

  // 공휴일 세로 글씨 높이 = 표 몸통 높이
  const fitHol = () => document.querySelectorAll('table.gt').forEach((t) => { const b = t.querySelector('tbody'); if (b) t.style.setProperty('--tbh', b.offsetHeight + 'px'); });
  // 표에 보일 날짜: 공사기간 전체 (공정이 기간 밖에 있으면 그만큼 넓힘)
  function daysRange(s, tl) {
    const ds = tl.flatMap((t) => S.daysOf(t)).sort();
    let a = s.st || ds[0] || S.today(), b = s.en || ds[ds.length - 1] || S.addDays(a, 34);
    if (ds.length) { if (ds[0] < a) a = ds[0]; if (ds[ds.length - 1] > b) b = ds[ds.length - 1]; }
    if (b < a) b = a;
    if (S.diffDays(a, b) > 240) b = S.addDays(a, 240);
    const out = []; for (let d = a; d <= b; d = S.addDays(d, 1)) out.push(d);
    return out;
  }
  // 공종별로 묶기 (공정 순서대로, 공종이 처음 나온 자리에)
  function groupsOf(tl, key = catOf) {
    const m = new Map();
    tl.forEach((t) => { const c = key(t); if (!m.has(c)) m.set(c, []); m.get(c).push(t); });
    return [...m];
  }

  function gtCard(s, tlRaw, edit) {
    const tl = tlRaw, drag = edit && canDrag();
    const help = !edit ? '보기만 (수정: 공무팀·시공팀·소장님·관리자)' : drag ? '빈 칸을 마우스로 끌어 칠하면 일정이 돼요(다른 날도 또 칠할 수 있어요) · 회색 칸을 끌면 옮기기 · 끝을 끌면 늘리기 · 줄에 마우스를 올리면 ＋ － (줄 추가·삭제) · 이름은 눌러서 바로 수정 · ⋮⋮ 를 끌면 줄 순서 · Ctrl+Z = 되돌리기' : '칸을 눌러 그날 켜고 끄기 · 이름 옆 ✕ = 일정 지우기';
    return `<div class="card gt-card"><div class="card-h"><h2>공정표</h2><span class="st-ro">${help}</span>
        <span class="gt-btns">${edit ? `<button type="button" class="btn" data-xlsx title="회사에서 작업한 공정표 엑셀 파일(.xlsx)로 이 현장 공정표를 채워요">엑셀 올리기</button><input type="file" data-xlsxfile accept=".xlsx" hidden>${tl.length ? '<button type="button" class="btn danger" data-clearall title="이 현장의 공정을 모두 지워요 (Ctrl+Z 로 되돌려요)">전체 삭제</button>' : ''}` : ''}<button type="button" class="btn" data-print>인쇄</button>${shareOk() ? '<button type="button" class="btn" data-share title="PDF 파일로 만들어 굿노트 등 다른 앱으로 보내요">PDF 공유</button>' : ''}</span></div>
      <div class="gt-pc">PC에서 확인해 주세요${shareOk() ? '<br><button type="button" class="btn" data-share title="PDF 공유" aria-label="PDF 공유" style="margin-top:12px;padding:7px 11px;line-height:0"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3"/><path d="M8 7l4-4 4 4"/><path d="M5 12v8h14v-8"/></svg></button>' : ''}</div>
      ${gpSheet(s, tl)}
      <div class="gt-scroll">${gtTable(s, withPreview(tl), edit)}</div>
      ${edit && drag ? catList(tl) : ''}
      ${edit && !tl.length ? '<button type="button" class="btn" data-addfirst style="margin-top:10px">+ 첫 공정 줄 추가</button>' : ''}
      ${!tl.length ? `<div class="st-none" style="margin-top:10px">아직 공정이 없어요. ${edit ? '"엑셀 올리기"를 누르고 회사 공정표 엑셀 파일(.xlsx)을 고르면 공종·공정·일정이 그대로 들어가요.' : ''}</div>` : ''}
    </div>`;
  }
  // ---------- 인쇄 전용 공정표 (회사 엑셀 공정표 PDF 와 같은 모양) ----------
  // 화면에서는 숨기고 인쇄할 때만 보인다. 회사 PDF(A3 가로)의 크기를 pt 그대로 쓰고, 6.25배 크게 그린 뒤 줄여서
  // 1px 선 = 0.12pt(점선), 2px = 0.24pt(가는 검은 선), 4px = 0.48pt(굵은 선)이 되게 한다. 인쇄는 종이 너비에 맞춤(A3 = 회사 파일과 같은 크기, A4 = 70.7%).
  // PDF 공유 버튼: 손가락으로 쓰는 기기(휴대폰·태블릿) + 파일 공유가 되는 브라우저에서만
  const shareOk = () => !!window.SBSharePdf && SBSharePdf.canShareFiles() && (matchMedia('(any-pointer: coarse)').matches || navigator.maxTouchPoints > 0);
  function sharePdf() {
    if (!cur) return;
    SBSharePdf.sharePdf({ name: '공정표_' + cur.name, title: cur.name + ' 공정표', paper: 'A3', scale: 0.45, fill: true,
      prepare: () => { document.documentElement.classList.add('gp-cap'); return document.querySelector('.gp-in'); },
      cleanup: () => document.documentElement.classList.remove('gp-cap') });
  }
  if (shareOk()) SBSharePdf.preload();
  const MO_FILL = ['#d9e1f2', '#b4c6e7', '#8eaadb'];
  // 글자 폭 어림 (한글 1, 영문·숫자 0.56): 칸보다 길면 글씨를 한 단계 작게 (엑셀 "셀에 맞춤"처럼)
  const textW = (t) => [...String(t)].reduce((w, c) => w + (/[\u3131-\uD79D]/.test(c) ? 1 : c === ' ' ? 0.3 : 0.56), 0);
  function gpSheet(s, tl) {
    const days = daysRange(s, tl), jg = s.en, n0 = s.st;
    const groups = groupsOf(tl), nRows = Math.max(1, tl.length);
    const months = []; days.forEach((d) => { const m = +d.slice(5, 7); if (!months.length || months[months.length - 1].m !== m) months.push({ m, n: 0 }); months[months.length - 1].n++; });
    const moStart = new Set(months.reduce((a, m, i) => { a.push(i ? a[i - 1] + months[i - 1].n : 0); return a; }, []).map((i) => days[i]));
    const dc = (d) => [dayCls(d), moStart.has(d) ? 'ms' : '', d === jg ? 'jg' : ''].join(' ');
    const head = `<tr class="h1"><th rowspan="4" class="cat hb">공 종</th><th rowspan="4" class="nm hb">공종 상세</th><th class="lb">월</th>${months.map((m, i) => `<th colspan="${m.n}" class="mo ms" style="background:${MO_FILL[i % 3]}">${m.m}월</th>`).join('')}<th rowspan="4" class="bg hb">비 고</th></tr>
      <tr class="h2"><th class="lb">일</th>${days.map((d) => `<th class="${dc(d)}">${+d.slice(8)}</th>`).join('')}</tr>
      <tr class="h3"><th class="lb">요일</th>${days.map((d) => `<th class="${dc(d)}">${WD[S.parse(d).getDay()]}</th>`).join('')}</tr>
      <tr class="h4"><th class="lb">기간</th>${days.map((d) => { const n = n0 ? S.diffDays(n0, d) + 1 : 0; return `<th class="${dc(d).replace(/red|blue/, '')}">${n > 0 ? n : ''}</th>`; }).join('')}</tr>`;
    let first = true;
    const rows = groups.map(([cat, ts]) => ts.map((t, k) => {
      const isFirst = first; first = false;
      const cells = days.map((d) => {
        let tx = '';
        if (isFirst && d === jg) tx = '<div class="vw"><span class="vt jgt"><i>준</i><i>공</i></span></div>';
        else if (isFirst && H()[d]) tx = `<div class="vw"><span class="vt hol">${[...H()[d]].filter((c) => c.trim()).map((c) => `<i>${esc(c)}</i>`).join('')}</span></div>`;
        return `<td class="d ${S.activeOn(t, d) ? 'on' : ''} ${moStart.has(d) ? 'ms' : ''} ${d === jg ? 'jg' : ''}">${tx}</td>`;
      }).join('');
      const nmSm = textW(t.name) > 18.5 ? ' sm' : '', catSm = textW(cat) > 8.5 ? ' sm' : '';
      return `<tr class="${k === 0 ? 'g1' : ''}">${k === 0 ? `<td class="cat${catSm}" rowspan="${ts.length}">${esc(cat)}</td>` : ''}<td class="nm${nmSm}">${esc(t.name)}</td><td class="lb"></td>${cells}<td class="bg"></td></tr>`;
    }).join('')).join('');
    const foot = `<tr class="ft"><td colspan="3" class="hb">비 &nbsp;고</td><td colspan="${days.length}" class="note">※ 자재수급 및 현장 조건에 따라 일정의 변화가 있을 수 있습니다.</td><td class="bg"></td></tr>`;
    return `<div class="gp" aria-hidden="true"><div class="gp-in" style="--r:${nRows}"><h1 class="gp-t">INTERIOR PROGRESS SCHEDULE</h1><div class="gp-n">공 사 명 : &nbsp;${esc(s.name)}</div>
      <div class="gp-tw"><table class="gpt"><colgroup><col class="c-cat"><col class="c-nm"><col class="c-lb">${days.map(() => '<col>').join('')}<col class="c-bg"></colgroup><thead>${head}</thead><tbody>${rows || `<tr class="g1"><td class="cat"></td><td class="nm"></td><td class="lb"></td>${days.map((d) => `<td class="d ${moStart.has(d) ? 'ms' : ''}"></td>`).join('')}<td class="bg"></td></tr>`}</tbody><tfoot>${foot}</tfoot></table><div class="gp-f"><span>SPACEBASE SCHEDULE</span><span>스페이스베이스</span></div></div></div></div>`;
  }
  // 공종 이름 후보 (공종 칸 입력 자동완성)
  const catList = (tl) => `<datalist id="gtCats">${[...new Set(tl.map(catOf))].map((c) => `<option value="${esc(c)}">`).join('')}</datalist>`;

  function gtTable(s, tl, edit) {
    const day = S.today(), days = daysRange(s, tl), drag = edit && canDrag();
    const jg = s.en, n0 = s.st; // 준공일 (빨간 줄), 기간 번호는 착공일부터
    const colCls = (d) => [d === day ? 'td' : '', d === jg ? 'jg' : '', S.parse(d).getDay() === 0 ? 'wk' : ''].join(' ');
    // 머리: 월 / 일 / 요일 / 기간
    const months = []; days.forEach((d) => { const m = +d.slice(5, 7); if (!months.length || months[months.length - 1].m !== m) months.push({ m, n: 0 }); months[months.length - 1].n++; });
    const head = `<thead><tr><th rowspan="4" class="cat">공종</th><th rowspan="4" class="nm">공종 상세</th>${months.map((m) => `<th colspan="${m.n}" class="mo">${m.m}월</th>`).join('')}</tr>
      <tr>${days.map((d) => `<th class="dn ${dayCls(d)} ${colCls(d)}">${+d.slice(8)}</th>`).join('')}</tr>
      <tr>${days.map((d) => `<th class="dw ${dayCls(d)} ${colCls(d)}">${WD[S.parse(d).getDay()]}</th>`).join('')}</tr>
      <tr>${days.map((d) => { const n = n0 ? S.diffDays(n0, d) + 1 : 0; return `<th class="dp ${colCls(d)}">${d === jg ? '준공' : n > 0 ? n : ''}</th>`; }).join('')}</tr></thead>`;
    const groups = groupsOf(tl);
    let firstRow = true; // 공휴일·명절 이름은 첫 줄 칸에 세로로 길게 (칸은 합치지 않음)
    const rows = groups.map(([cat, ts]) => ts.map((t, k) => {
      const isFirst = firstRow; firstRow = false;
      const ds = S.daysOf(t);
      const cells = days.map((d) => {
        const on = S.activeOn(t, d);
        const hl = drag && on && d === t.start ? '<i class="hl" data-edge="start"></i>' : '';
        const hr = drag && on && d === (t.end || t.start) ? '<i class="hr" data-edge="end"></i>' : '';
        const hv = isFirst && H()[d] ? `<span class="holv" title="${esc(H()[d])}">${[...H()[d]].filter((c) => c.trim()).map((c) => `<i>${esc(c)}</i>`).join('')}</span>` : '';
        return `<td class="d ${on ? 'on' : ''} ${colCls(d)}" data-day="${d}">${hv}${hl}${hr}</td>`;
      }).join('');
      // 공종 칸: PC 는 바로 고치는 글자칸 (합쳐진 칸 = 그 공종 전체 이름 바꾸기) + 마우스를 올리면 ＋(아래에 새 공종)
      const catCell = k !== 0 ? '' : drag
        ? `<td class="cat" rowspan="${ts.length}"><div class="catw"><input type="text" class="catc" value="${esc(cat === '기타' && !ts.some((x) => x.cat) ? '' : cat)}" list="gtCats" maxlength="20" placeholder="기타" aria-label="공종 (눌러서 바로 수정)" title="눌러서 공종 이름 바로 수정"><button type="button" class="pm" data-addcat title="이 공종 아래에 새 공종 추가">＋공종</button></div></td>`
        : `<td class="cat" rowspan="${ts.length}">${esc(cat)}</td>`;
      // 공종 상세 칸: PC 는 바로 고치는 글자칸 + ⋮⋮(끌어서 순서) + 마우스를 올리면 ✕ ＋ －, 휴대폰은 글자만 (✕ 는 누를 수 있음)
      const nmCell = drag
        ? `<td class="nm"><div class="nmw"><span class="rgrip" title="끌어서 줄 순서 바꾸기 (또는 Alt+↑/↓)">⋮⋮</span><input type="checkbox" class="chk" ${t.done ? 'checked' : ''} aria-label="${esc(t.name)} 완료" title="완료"><input type="text" class="nmc" value="${esc(t.name)}" maxlength="30" aria-label="공종 상세 (눌러서 바로 수정)"><span class="acts">${ds.length ? '<button type="button" class="pm clr" data-clear title="일정 지우기 (이름은 남아요)">✕</button>' : ''}<button type="button" class="pm" data-ins="1" title="이 줄 아래에 줄 추가">＋</button><button type="button" class="pm del" data-del title="이 줄 삭제 (Ctrl+Z 로 되돌려요)">－</button></span></div></td>`
        : `<td class="nm"><div class="nmw">${edit ? `<input type="checkbox" class="chk" ${t.done ? 'checked' : ''} aria-label="${esc(t.name)} 완료" title="완료">` : t.done ? '<span class="ok">✓</span>' : ''}<span class="nmt" title="${esc(t.name)}">${esc(t.name)}</span>${edit && ds.length ? '<button type="button" class="pm clr" data-clear title="일정 지우기 (공정 이름은 남아요)">✕</button>' : ''}</div></td>`;
      return `<tr class="${k === 0 ? 'g1' : ''} ${k === ts.length - 1 ? 'gl' : ''} ${t.done ? 'done' : ''} ${isLive(t.id) ? 'live' : ''}" data-t="${esc(t.id)}">${catCell}${nmCell}${cells}</tr>`;
    }).join('')).join('');
    return `<table class="gt ${drag ? 'drag' : ''} ${edit ? 'edit' : ''}" style="--n:${days.length}"><colgroup><col class="c-cat"><col class="c-nm">${days.map(() => '<col class="c-d">').join('')}</colgroup>${head}<tbody>${rows}</tbody></table>`;
  }

  // 현장 직접 등록 칸 (수주 전 현장)
  const bossList = () => `<datalist id="stBoss">${S.list(sched.members).map((m) => `<option value="${esc(String(m.name || '').trim())}">`).join('')}</datalist>`;
  function newForm() {
    return `<form class="card st-newf"><h2>현장 직접 등록 <small>수주 전 프로젝트도 공정표를 만들 수 있어요 (주간 스케줄에는 안 나와요)</small></h2>
      <label>현장 이름 <input type="text" name="name" maxlength="40" required placeholder="예: 강남_OO오피스"></label>
      <label>착공일 <input type="date" name="st"></label><label>준공일 <input type="date" name="en"></label>
      <label>소장 <input type="text" name="boss" maxlength="40" list="stBoss" placeholder="이름 (비워 둬도 돼요)"></label>${bossList()}
      <div class="bt"><button class="btn primary" type="submit">등록</button><button class="btn" type="button" data-newclose>취소</button></div></form>`;
  }
  // 직접 등록 현장 정보 고치기 (이름·착공·준공·소장)
  function infoForm(s) {
    return `<form class="gt-per st-infof"><label>현장 이름 <input type="text" name="name" maxlength="40" value="${esc(s.name)}" required></label><label>착공일 <input type="date" name="st" value="${esc(s.st || '')}"></label><label>준공일 <input type="date" name="en" value="${esc(s.en || '')}"></label>
      <label>소장 <input type="text" name="boss" maxlength="40" list="stBoss" value="${esc(s.build || '')}"></label>${bossList()}
      <button class="btn primary" type="submit">저장</button><button class="btn" type="button" data-perclose>취소</button></form>`;
  }
  // 수주되면: 주간 스케줄 현장으로 공정표 옮기기
  function moveForm(s) {
    const L = lists(), opt = (x) => `<option value="${esc(x.id)}">${esc(x.name)}${S.taskList(tasksOf(x.id)).length ? ` (공정 ${S.taskList(tasksOf(x.id)).length}개 있음)` : ''}</option>`;
    const groups = [['진행 현장', L.active], ['준비 · 기간 미정', L.undated], ['지난 현장', L.past]].filter(([, a]) => a.length);
    return `<form class="gt-per st-movef"><label>옮길 현장 <select name="to" required><option value="">주간 스케줄 현장 고르기</option>${groups.map(([n, a]) => `<optgroup label="${n}">${a.map(opt).join('')}</optgroup>`).join('')}</select></label>
      <button class="btn primary" type="submit">옮기기</button><button class="btn" type="button" data-moveclose>취소</button>
      <span class="st-ro">공정표가 고른 현장으로 옮겨지고, 이 직접 등록 현장은 목록에서 없어져요. 주간 스케줄에 현장이 아직 없으면 먼저 넣어 주세요.</span></form>`;
  }
  // 일정 등록 글칸: 오늘 공정 내용 (공정표에 오늘 잡힌 공정으로 미리 채움, 고쳐 쓸 수 있음)
  function calForm(s) {
    const note = S.dayNote(tasksOf(s.id));
    return `<form class="gt-per st-calf"><label class="st-calnote">오늘(${S.md(S.today())}) 공정 내용<textarea name="note" maxlength="2000" rows="3" placeholder="예) 목공사 - 벽체 합판 보강">${esc(note)}</textarea></label>
      <button class="btn primary" type="submit">캘린더에 등록</button><button class="btn" type="button" data-calclose>취소</button>
      <span class="st-ro">회사 캘린더 오늘 칸에 "${esc(s.name)}" 종일 일정으로 올라가고, 누르면 이 내용이 보여요. 같은 날 다시 등록하면 내용만 바뀌어요.</span></form>`;
  }
  function perForm(s) {
    return `<form class="gt-per"><label>착공일 <input type="date" name="st" value="${esc(s.st || '')}" required></label><label>준공일 <input type="date" name="en" value="${esc(s.en || '')}"></label>
      <button class="btn primary" type="submit">저장</button><button class="btn" type="button" data-perclose>취소</button>
      <span class="st-ro">주간 스케줄의 공사기간도 같이 바뀌어요. 준공일은 비워 둬도 돼요.</span></form>`;
  }

  // ---------- 3주 캘린더 (지난주 · 이번 주 · 다음 주): 공종별 막대 ----------
  // 이름이 바뀐 항목: 예전 이름으로 저장된 일정도 새 이름으로 묶어 보여 줌
  const RENAMED = { '수주 후 · 평면': '수주 후 · 평면 수정', '수주 후 · 3D': '수주 후 · 3D 수정' };
  const barOf = (t) => { if (!DESIGN) return catOf(t); const k = catOf(t) + ' · ' + t.name; return RENAMED[k] || k; };
  const catColor = (tl, cat) => PAL[(Math.max(0, groupsOf(tl, barOf).findIndex(([c]) => c === cat)) * 5) % PAL.length];
  // ---------- 설계: 처음 일정 ~ 준공 (전체 보기 · PDF 흐름표) ----------
  let calAll = false;
  // 시작 = 처음 넣은 일정, 끝 = 준공 일정(없으면 공사기간 끝). 그 뒤에 넣은 일정이 있으면 거기까지
  function fullRange(s) {
    const tl = S.taskList(tasksOf(s.id)), days = tl.flatMap((t) => S.daysOf(t)).sort();
    if (!days.length) return null;
    const done = tl.filter((t) => t.name === '준공').flatMap((t) => S.daysOf(t)).sort().pop();
    const end = done || s.en || '', last = days[days.length - 1];
    return { a: days[0], b: end > last ? end : last };
  }
  // 흐름표: 항목마다 한 줄, A4 가로 한 장
  function flowSheet(s) {
    const tl = S.taskList(tasksOf(s.id)), r = fullRange(s), a = sundayOf(r.a), n = Math.round((S.diffDays(a, sundayOf(r.b)) + 7)), pc = (d) => (S.diffDays(a, d) / n) * 100;
    const order = PRESET.flatMap(([c, ns]) => ns.map((x) => c + ' · ' + x));
    const rows = groupsOf(tl, barOf).map(([key, ts]) => ({ key, days: [...new Set(ts.flatMap((t) => S.daysOf(t)))].sort() })).filter((g) => g.days.length)
      .sort((x, y) => x.days[0].localeCompare(y.days[0]) || order.indexOf(x.key) - order.indexOf(y.key));
    const step = Math.ceil(n / 7 / 20), weeks = [...Array(n / 7).keys()].map((k) => S.addDays(a, k * 7));
    const grid = weeks.map((w, k) => `<i style="left:${pc(w)}%">${k % step ? '' : S.md(w)}</i>`).join('');
    const bars = (g) => {
      const out = [];
      for (let i = 0; i < g.days.length;) { let j = i; while (j + 1 < g.days.length && S.addDays(g.days[j], 1) === g.days[j + 1]) j++; out.push([g.days[i], g.days[j]]); i = j + 1; }
      return out.map(([x, y]) => `<b style="left:${pc(x)}%;width:${pc(S.addDays(y, 1)) - pc(x)}%;background:${catColor(tl, g.key).fill}"></b>`).join('');
    };
    const span = (g) => (g.days.length > 1 ? `${S.md(g.days[0])} ~ ${S.md(g.days[g.days.length - 1])}` : S.md(g.days[0]));
    const el = document.createElement('div'); el.className = 'st-flow';
    el.innerHTML = `<h1>${esc(s.name)} <small>설계 일정 흐름표</small></h1><p>${S.md(r.a)} ~ ${S.md(r.b)} (${r.a.slice(0, 4)}~${r.b.slice(0, 4)}) · 공사기간 ${esc(s.period || '미정')} · 설계 담당 ${esc((s.p && s.p.design) || '-')}</p>
      <div class="fl-row fl-head"><span>항목</span><em>날짜</em><div>${grid}</div></div>
      ${rows.map((g) => `<div class="fl-row"><span>${esc(g.key)}</span><em>${span(g)}</em><div>${weeks.map((w) => `<i style="left:${pc(w)}%"></i>`).join('')}${bars(g)}</div></div>`).join('')}
      <footer><span>SPACEBASE SCHEDULE</span><span>스페이스베이스</span></footer>`;
    return el;
  }
  function shareDesign() {
    if (!fullRange(cur)) return alert('먼저 일정을 넣어 주세요.');
    let el = null;
    SBSharePdf.sharePdf({ name: '설계일정_' + cur.name, title: cur.name + ' 설계 일정', paper: 'A4', margin: 8, fill: true, ask: true,
      prepare: () => { el = flowSheet(cur); document.body.append(el); return el; }, cleanup: () => el.remove() });
  }
  function calCard(s, tl, edit) {
    const day = S.today(), thisWeek = sundayOf(day), drag = edit && canDrag();
    // 범위는 저장된 일정으로 (끄는 중 미리보기로 정하면 칸이 밀림). shortcut: 2년까지만, 더 긴 현장이 생기면 늘리기
    const full = DESIGN && calAll && fullRange(s), from = full ? sundayOf(full.a) : weekBase;
    const n = full ? Math.min(104, S.diffDays(from, sundayOf(full.b)) / 7 + 1) : DESIGN ? 5 : 3;
    const weeks = [...Array(n).keys()].map((k) => [...Array(7)].map((_, i) => S.addDays(from, k * 7 + i)));
    // 공종마다: 일이 있는 날(그 공종 공정이 하나라도 있는 날)과 이어진 날 수
    const cats = groupsOf(tl, barOf).map(([cat, ts]) => {
      const set = new Set(ts.flatMap((t) => S.daysOf(t))), run = new Map(), ds = [...set].sort();
      for (let i = 0; i < ds.length;) { let j = i; while (j + 1 < ds.length && S.addDays(ds[j], 1) === ds[j + 1]) j++; for (let k = i; k <= j; k++) run.set(ds[k], j - i + 1); i = j + 1; }
      return { cat, set, run, col: catColor(tl, cat) };
    }).filter((c) => c.set.size);
    const rows = weeks.map((w) => {
      const isNow = w[0] === thisWeek, segs = [];
      cats.forEach((c) => {
        let st = -1;
        for (let i = 0; i <= 7; i++) {
          const on = i < 7 && c.set.has(w[i]);
          if (on && st < 0) st = i;
          if (!on && st >= 0) { segs.push({ c, a: st, b: i, n: c.run.get(w[st]) }); st = -1; }
        }
      });
      const lanes = [];
      segs.forEach((g) => { let l = lanes.findIndex((end) => end <= g.a); if (l < 0) { l = lanes.length; lanes.push(0); } lanes[l] = g.b; g.l = l; });
      const cells = w.map((d) => `<div class="st-day ${d === day ? 'today' : ''}" data-day="${d}"><span class="n ${dayCls(d)}">${+d.slice(8) === 1 || d === w[0] ? `${+d.slice(5, 7)}/${+d.slice(8)}` : +d.slice(8)}</span>${H()[d] ? `<span class="hol" title="${esc(H()[d])}">${esc(H()[d])}</span>` : ''}</div>`).join('');
      const bars = segs.map((g) => {
        const live = ts_live(tl, g.c.cat);
        const fill = isNow ? `background:${g.c.col.fill};color:#2b2b28;` : `background:#fff;color:${g.c.col.line};border:1.5px dashed ${g.c.col.line};line-height:17px;`;
        return `<span class="st-seg ${isNow ? 'now' : 'off'} ${live ? 'live' : ''} ${drag ? 'drag' : ''}" data-cat="${esc(g.c.cat)}" data-d="${w[g.a]}" style="left:calc(${(g.a / 7) * 100}% + 3px);width:calc(${((g.b - g.a) / 7) * 100}% - 6px);top:${32 + g.l * 24}px;${fill}" title="${esc(g.c.cat)} ${g.n}일">${esc(g.c.cat)} ${g.n}일</span>`;
      }).join('');
      return `<div class="st-wk ${isNow ? 'now' : ''}" style="min-height:${Math.max(84, 38 + lanes.length * 24)}px">${cells}${bars}</div>`;
    }).join('');
    const a = weeks[0][0], b = weeks[weeks.length - 1][6];
    const help = DESIGN ? (!edit ? '보기만 (수정: 설계팀·설계 담당·관리자)' : drag ? (full ? '첫 일정부터 준공까지' : '지난주부터 5주') + ' · 날짜를 누르거나 끌면 일정 넣기 · 막대를 누르면 고치기·삭제, 끌면 옮기기 · Ctrl+Z = 되돌리기' : '날짜를 누르면 일정 넣기 · 막대를 누르면 고치기·삭제')
      : drag ? '막대를 끌면 그 공종의 공정이 모두 같이 옮겨져요 · 이번 주는 색, 지난주·다음 주는 점선' : '이번 주는 색, 지난주·다음 주는 점선';
    const nav = (h) => (full ? '' : `<div class="st-nav" style="margin-left:0">${h}</div>`);
    return `<div class="card st-calcard"><div class="card-h">${nav('<button type="button" data-wk="-7" aria-label="한 주 앞">‹</button>')}
      <h2>${S.md(a)} ~ ${S.md(b)} ${CAL}</h2>${nav('<button type="button" data-wk="7" aria-label="한 주 뒤">›</button><button type="button" data-wk="0">이번 주</button>')}
      ${DESIGN ? `<div class="st-nav" style="margin-left:0"><button type="button" data-all>${calAll ? '5주 보기' : '전체 보기'}</button><button type="button" data-flow>PDF 공유·저장</button></div>` : ''}
      <span class="st-ro" style="margin-left:auto">${help}</span>${DESIGN && edit ? '<button type="button" class="btn primary" data-entry>＋ 일정 추가</button>' : ''}</div>
      <div class="st-scroll"><div class="st-month ${DESIGN && edit ? 'pick' : ''}"><div class="st-wh">${WD.map((d, i) => `<span class="${i === 0 ? 'red' : i === 6 ? 'blue' : ''}">${d}</span>`).join('')}</div>${rows}</div></div></div>`;
  }
  const ts_live = (tl, cat) => !!preview && tl.some((t) => barOf(t) === cat && isLive(t.id));

  // ---------- Design: 캘린더에서 일정 넣기·고치기 (저장 모양은 공정과 같음: 항목마다 한 줄) ----------
  const range = (a, b) => { const out = []; for (let d = a; d <= b && out.length < 400; d = S.addDays(d, 1)) out.push(d); return out; };
  const fromDays = (set) => {
    const ds = [...set].sort(); let i = 0; while (i + 1 < ds.length && S.addDays(ds[i], 1) === ds[i + 1]) i++;
    const rest = ds.slice(i + 1);
    return { start: ds[0] || null, end: ds[i] || null, plus: rest.length ? Object.fromEntries(rest.map((d) => [d, true])) : null, minus: null };
  };
  // 그 날이 들어 있는 이어진 기간 (막대 한 개)
  function runOf(key, day) {
    const set = new Set(S.taskList(tasksOf(cur.id)).filter((t) => barOf(t) === key).flatMap((t) => S.daysOf(t)));
    let a = day, b = day; while (set.has(S.addDays(a, -1))) a = S.addDays(a, -1); while (set.has(S.addDays(b, 1))) b = S.addDays(b, 1);
    return [a, b];
  }
  // old 기간을 빼고 next 기간을 넣을 때 바뀌는 줄들 {줄id: 날짜칸} + 처음 쓰는 항목이면 새 줄
  function changes(old, next) {
    const rows = S.taskList(tasksOf(cur.id)), sets = new Map(rows.map((t) => [t.id, new Set(S.daysOf(t))])), touched = new Set();
    let added = null;
    if (old) rows.filter((t) => barOf(t) === old.key).forEach((t) => range(old.a, old.b).forEach((d) => { if (sets.get(t.id).delete(d)) touched.add(t.id); }));
    if (next) {
      const t = rows.find((x) => barOf(x) === next.key);
      if (t) { range(next.a, next.b).forEach((d) => sets.get(t.id).add(d)); touched.add(t.id); }
      else { const [cat, ...name] = next.key.split(' · '); added = { cat, name: name.join(' · '), order: rows.reduce((m, x) => Math.max(m, x.order || 0), 0) + 1, ...fromDays(range(next.a, next.b)) }; }
    }
    return { rows: Object.fromEntries([...touched].map((id) => [id, fromDays(sets.get(id))])), added };
  }
  function saveEntry(old, next, label) {
    const c = changes(old, next), up = {};
    Object.entries(c.rows).forEach(([id, f]) => {
      if (!f.start) up[id] = null;
      else Object.entries({ ...f, ...stamp() }).forEach(([k, v]) => { up[id + '/' + k] = v; });
    });
    if (c.added) up[db.ref().push().key] = { ...c.added, ...stamp() };
    if (Object.keys(up).length) return write(up, label);
  }
  const entry = document.createElement('dialog'); entry.className = 'st-entry'; document.body.append(entry);
  function openEntry(key, from, to) {
    if (!cur || !canEdit(cur)) return;
    const old = key ? (([a, b]) => ({ key, a, b }))(runOf(key, from)) : null;
    const keys = [...new Set(PRESET.flatMap(([c, ns]) => ns.map((n) => c + ' · ' + n)).concat(S.taskList(tasksOf(cur.id)).map(barOf)))];
    const groups = [...new Set(keys.map((k) => k.split(' · ')[0]))];
    const a = old ? old.a : from || S.today(), b = old ? old.b : to || a, pid = cur.id;
    entry.innerHTML = `<form><h3>${old ? '일정 고치기' : '일정 넣기'}</h3>
      <label>항목 <select name="item" required><option value="">골라 주세요</option>${groups.map((g) => `<optgroup label="${esc(g)}">${keys.filter((k) => k.split(' · ')[0] === g).map((k) => `<option value="${esc(k)}" ${k === key ? 'selected' : ''}>${esc(k.slice(g.length + 3))}</option>`).join('')}</optgroup>`).join('')}<option value="_own">직접 입력…</option></select></label>
      <div class="own" hidden><label>단계 <select name="phase"><option>수주 전</option><option selected>수주 후</option></select></label><label>항목 이름 <input type="text" name="own" maxlength="30" autocomplete="off"></label></div>
      <label>시작 <input type="date" name="st" value="${a}" required></label><label>끝 <input type="date" name="en" value="${b}" required></label>
      <div class="bt">${old ? '<button type="button" class="btn danger" data-x="del">삭제</button>' : ''}<button type="button" class="btn" data-x="close">취소</button><button type="submit" class="btn primary">저장</button></div></form>`;
    const fm = entry.querySelector('form');
    fm.item.onchange = () => { const own = fm.item.value === '_own'; fm.querySelector('.own').hidden = !own; fm.own.required = own; if (own) fm.own.focus(); };
    fm.onsubmit = (e) => {
      e.preventDefault();
      const f = e.target, name = f.own.value.trim(), next = { key: f.item.value === '_own' ? name && f.phase.value + ' · ' + name : f.item.value, a: f.st.value, b: f.en.value };
      if (!next.key) return alert('항목 이름을 써 주세요.');
      if (next.b < next.a) return alert('끝나는 날이 시작보다 빨라요.');
      if (S.diffDays(next.a, next.b) > 365) return alert('한 번에 1년까지만 넣을 수 있어요.');
      entry.close(); if (cur && cur.id === pid) saveEntry(old, next, old ? '일정 고치기' : '일정 넣기');
    };
    entry.onclick = (e) => {
      const x = e.target.dataset.x; if (!x) return;
      entry.close(); if (x === 'del' && cur && cur.id === pid) { saveEntry(old, null, '일정 삭제'); flash('지웠어요. 잘못 지웠으면 Ctrl+Z'); }
    };
    entry.showModal();
  }

  // ---------- 저장 ----------
  const tRef = (id) => db.ref('site/' + cur.id + '/' + NODE + '/' + id);
  // 되돌리기(Ctrl+Z) · 다시 하기(Ctrl+Shift+Z / Ctrl+Y): 공정 쓰기는 모두 write() 를 거쳐 "바꾸기 전 값"을 기억함 (이 화면을 열어 둔 동안만, 현장을 바꾸면 비움)
  let undoStack = [], redoStack = [];
  const clone = (v) => (v === undefined || v === null ? null : JSON.parse(JSON.stringify(v)));
  const getAt = (o, path) => path.split('/').reduce((x, k) => (x && typeof x === 'object' ? x[k] : undefined), o);
  const setAt = (o, path, val) => { const seg = path.split('/'); let x = o; seg.slice(0, -1).forEach((k) => { if (!x[k] || typeof x[k] !== 'object') x[k] = {}; x = x[k]; }); if (val === null || val === undefined) delete x[seg[seg.length - 1]]; else x[seg[seg.length - 1]] = val; };
  let fresh = null; // 방금 만든 새 줄 {key, entry}: 그 줄을 이어서 고치는 일(이름·날짜 칠하기 …)은 "줄 추가"와 한 단계로 묶음 → Ctrl+Z 한 번이면 줄 통째로 사라짐
  function write(up, label, opts = {}) {
    const pid = cur.id, T = tasksOf(pid);
    if (fresh && fresh.entry.pid === pid && undoStack[undoStack.length - 1] === fresh.entry && Object.keys(up).every((k) => k.split('/')[0] === fresh.key && k.includes('/'))) {
      const obj = fresh.entry.after[fresh.key];
      if (obj && typeof obj === 'object') { Object.entries(clone(up)).forEach(([k, v]) => setAt(obj, k.slice(fresh.key.length + 1), v)); redoStack = []; return db.ref('site/' + pid + '/' + NODE).update(up).catch(fail); }
    }
    fresh = null;
    const before = {};
    Object.keys(up).forEach((k) => { before[k] = clone(getAt(T, k)); });
    const entry = { pid, label, before, after: clone(up) || {} };
    undoStack.push(entry); if (undoStack.length > 60) undoStack.shift(); redoStack = [];
    if (opts.fresh) fresh = { key: opts.fresh, entry };
    return db.ref('site/' + pid + '/' + NODE).update(up).catch(fail);
  }
  const writeTask = (id, obj, label) => write(Object.fromEntries(Object.entries(obj).map(([k, v]) => [id + '/' + k, v === undefined ? null : v])), label);
  // 되돌릴 때는 쓴 사람 표시(by/at)를 지금 사람으로 새로 찍음 (규칙: by 는 내 이름이어야 함)
  function restoreMap(m) {
    const up = {}, ids = new Set();
    Object.entries(m).forEach(([k, v]) => {
      const seg = k.split('/');
      if (seg.length === 2 && (seg[1] === 'by' || seg[1] === 'at')) return;
      if (seg.length === 1) { up[k] = v ? { ...v, by: me.name, at: Date.now() } : null; return; }
      up[k] = v; ids.add(seg[0]);
    });
    ids.forEach((id) => { if (!(id in up)) { up[id + '/by'] = me.name; up[id + '/at'] = Date.now(); } });
    return up;
  }
  function undoRedo(redo) {
    const from = redo ? redoStack : undoStack, e = from.pop();
    if (!e || !cur || cur.id !== e.pid) { if (e) from.length = 0; return flash(redo ? '다시 할 게 없어요.' : '되돌릴 게 없어요.'); }
    (redo ? undoStack : redoStack).push(e);
    return db.ref('site/' + e.pid + '/' + NODE).update(restoreMap(redo ? e.after : e.before)).then(() => flash((redo ? '다시 했어요: ' : '되돌렸어요: ') + e.label)).catch(fail);
  }
  // 글자를 쓰는 중(바꾼 글자가 있는 입력칸)에는 글자 되돌리기, 아니면 공정표 되돌리기
  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = String(e.key).toLowerCase(); if (k !== 'z' && k !== 'y') return;
    const ae = document.activeElement;
    if (ae && ae.matches('input[type=text], input[type=date], textarea') && ae.value !== ae.defaultValue) return;
    if (!cur || !canEdit(cur) || entry.open || !document.querySelector('.gt, .st-calcard')) return;
    e.preventDefault();
    undoRedo(k === 'y' || e.shiftKey);
  });
  const stamp = () => ({ by: me.name, at: Date.now() });
  const fail = (e) => alert('저장하지 못했어요: ' + e.message);
  const shiftMap = (m, n) => { if (!m) return null; const o = {}; Object.keys(m).forEach((d) => { o[S.addDays(d, n)] = true; }); return Object.keys(o).length ? o : null; };
  // 공정 전체를 n일 옮긴 모습 (쉬는 날·더한 날도 같이)
  const shifted = (t, n) => ({ start: t.start ? S.addDays(t.start, n) : null, end: t.end ? S.addDays(t.end, n) : null, plus: shiftMap(t.plus, n), minus: shiftMap(t.minus, n) });
  // 일정 지우기 (공정 이름은 표에 남음)
  function clearSchedule(id) {
    const t = tasksOf(cur.id)[id]; if (!t) return;
    if (!confirm(`"${t.name}" 일정을 지울까요?\n공정은 표에 그대로 남아요.`)) return;
    return writeTask(id, { start: null, end: null, plus: null, minus: null, ...stamp() }, '일정 지우기');
  }
  // 끝 잡아 늘리기/줄이기한 모습 (기간 밖의 쉬는 날은 정리, 기간 밖에 따로 더한 날은 그대로)
  function resized(t, edge, day) {
    let st = t.start || day, en = t.end || t.start || day;
    if (edge === 'end') en = day < st ? st : day; else st = day > en ? en : day;
    const keepIn = (m) => { if (!m) return null; const o = {}; Object.keys(m).forEach((d) => { if (d >= st && d <= en) o[d] = true; }); return Object.keys(o).length ? o : null; };
    const plus = {}; Object.keys(t.plus || {}).forEach((d) => { if (d < st || d > en) plus[d] = true; });
    return { start: st, end: en, plus: Object.keys(plus).length ? plus : null, minus: keepIn(t.minus) };
  }
  // 칠한 모습 (일정 없는 공정: from~to)
  const painted = (a, b) => (a <= b ? { start: a, end: b } : { start: b, end: a });
  // 이미 일정이 있는 공정의 빈 칸을 끌면 그 구간이 더해짐 (기간 밖은 "더한 날", 쉬는 날로 꺼 둔 날은 다시 켬)
  function paintedMore(t, a, b) {
    const lo = a <= b ? a : b, hi = a <= b ? b : a, plus = { ...(t.plus || {}) }, minus = { ...(t.minus || {}) };
    for (let d = lo, i = 0; d <= hi && i < 400; d = S.addDays(d, 1), i++) { if (S.activeOn(t, d)) continue; if (minus[d]) delete minus[d]; else plus[d] = true; }
    return { start: t.start || null, end: t.end || null, plus: Object.keys(plus).length ? plus : null, minus: Object.keys(minus).length ? minus : null };
  }
  // 칸 누르기: 그날 켜고 끄기 (일정 없는 공정은 그날 하루로 시작)
  function toggleDay(id, d) {
    const t = tasksOf(cur.id)[id]; if (!t) return;
    const up = { ...stamp() };
    if (!S.daysOf(t).length) { up.start = d; up.end = d; up.plus = null; up.minus = null; }
    else if (S.activeOn(t, d)) { if (t.plus && t.plus[d]) up['plus/' + d] = null; else up['minus/' + d] = true; }
    else { if (t.minus && t.minus[d]) up['minus/' + d] = null; else up['plus/' + d] = true; }
    return writeTask(id, up, '칸 누르기');
  }
  // 착공·준공 고치기: 주간 스케줄 공사기간(period 글자)만 바꿔 저장 (다른 칸은 안 건드림)
  function savePeriod(st, en) {
    const key = projKeys[cur.id];
    if (key == null) return alert('주간 스케줄에서 이 현장을 찾지 못했어요.');
    if (!st) return alert('착공일을 넣어 주세요.');
    if (en && en < st) return alert('준공일이 착공일보다 빨라요.');
    const dot = (d) => d.replace(/-/g, '.');
    perOpen = false;
    return base.child('projects/' + key + '/period').set(dot(st) + '-' + (en ? dot(en) : '')).then(() => flash('공사기간을 바꿨어요.')).catch(fail);
  }
  // ---------- 현장 직접 등록 · 고치기 · 삭제 · 옮기기 (수주 전 현장) ----------
  const iRef = (id) => db.ref('site/' + id + '/info');
  const calItems = () => 'spaces/' + me.spaceKey + '/calendar/items';
  const calId = S.calId;
  const calKey = (id, day) => S.calKey(me.spaceKey, id, day);
  // 이 현장의 캘린더 일정 모두 지우기 (예전 공사기간 한 건 + 날짜별 하루 일정들)
  function removeCal(id) {
    db.ref(calKey(id)).remove().catch(() => {});
    const pre = calId(id) + '-';
    db.ref(calItems()).orderByKey().startAt(pre).endAt(pre + '\uf8ff').once('value').then((snap) => {
      const up = {}; snap.forEach((c) => { if (/^\d{8}$/.test(c.key.slice(pre.length))) up[c.key] = null; });
      if (Object.keys(up).length) return db.ref(calItems()).update(up);
    }).catch(() => {});
  }
  function infoOf(f) {
    const name = f.name.value.trim().slice(0, 40), st = f.st.value || null, en = f.en.value || null, boss = f.boss.value.trim().slice(0, 40) || null;
    if (!name) { alert('현장 이름을 넣어 주세요.'); return null; }
    if (st && en && en < st) { alert('준공일이 착공일보다 빨라요.'); return null; }
    return { name, st, en, boss };
  }
  function createSite(f) {
    const v = infoOf(f); if (!v) return;
    if (lists().all.some((x) => S.norm(x.name) === S.norm(v.name)) && !confirm(`"${v.name}" 이름의 현장이 이미 있어요.\n그래도 새로 등록할까요?`)) return;
    const id = 'm-' + db.ref().push().key;
    return iRef(id).set({ ...v, uid: me.uid, by: me.name, at: Date.now() }).then(() => {
      newOpen = false; flash(`"${v.name}" 현장을 등록했어요. "엑셀 올리기"로 공정표를 만들어 보세요.`);
      siteData[id] = { ...(siteData[id] || {}), info: { ...v, uid: me.uid } };
      location.hash = 's=' + encodeURIComponent(id);
    }).catch(fail);
  }
  function saveInfo(f) {
    const v = infoOf(f); if (!v || !cur) return;
    perOpen = false;
    return iRef(cur.id).update({ ...v, by: me.name, at: Date.now() }).then(() => flash('현장 정보를 바꿨어요.')).catch(fail);
  }
  function deleteSite() {
    const s = cur; if (!canManage(s)) return;
    const n = S.taskList(tasksOf(s.id)).length;
    const typed = prompt(`"${s.name}" 현장을 지울까요?\n공정 ${n}개와 이 현장의 캘린더 일정도 함께 지워지고, 되돌릴 수 없어요.\n\n지우려면 현장 이름을 그대로 써 주세요.`);
    if (typed === null) return;
    if (S.norm(typed) !== S.norm(s.name)) return alert('현장 이름이 달라서 지우지 않았어요.');
    const up = { ['site/' + s.id + '/info']: null };
    ['tasks', 'design'].forEach((n) => Object.keys((siteData[s.id] || {})[n] || {}).forEach((t) => { up['site/' + s.id + '/' + n + '/' + t] = null; }));
    return db.ref().update(up).then(() => {
      removeCal(s.id); // 캘린더 일정(있으면)도 정리
      undoStack = []; redoStack = []; fresh = null;
      flash(`"${s.name}" 현장을 지웠어요.`); location.hash = '';
    }).catch(fail);
  }
  function moveSite(to) {
    const s = cur, L = lists(), tg = L.all.find((x) => x.id === to && !x.manual);
    if (!canManage(s) || !tg) return;
    const src = S.taskList(tasksOf(s.id)), dst = S.taskList(tasksOf(tg.id));
    if (!confirm(`"${s.name}" 공정 ${src.length}개를 주간 스케줄 현장 "${tg.name}"(으)로 옮길까요?${dst.length ? `\n"${tg.name}"에 이미 공정 ${dst.length}개가 있어요. 지우지 않고 그 아래에 붙여요.` : ''}\n옮긴 뒤 이 직접 등록 현장은 목록에서 없어져요.`)) return;
    const base0 = dst.reduce((m, t) => Math.max(m, t.order || 0), 0), up = {};
    src.forEach((t) => { const { id, ...v } = t; up['site/' + tg.id + '/tasks/' + id] = { ...v, order: base0 + (t.order || 0), by: me.name, at: Date.now() }; up['site/' + s.id + '/tasks/' + id] = null; });
    const d0 = Object.values((siteData[tg.id] || {}).design || {}).reduce((m, t) => Math.max(m, t.order || 0), 0);
    Object.entries((siteData[s.id] || {}).design || {}).forEach(([id, v]) => { up['site/' + tg.id + '/design/' + id] = { ...v, order: d0 + (v.order || 0), by: me.name, at: Date.now() }; up['site/' + s.id + '/design/' + id] = null; });
    up['site/' + s.id + '/info'] = null;
    return db.ref().update(up).then(() => {
      removeCal(s.id);
      undoStack = []; redoStack = []; fresh = null; moveOpen = false;
      flash(`공정표를 "${tg.name}"(으)로 옮겼어요. 캘린더 일정은 거기서 "일정 등록"을 다시 눌러 주세요.`);
      location.hash = 's=' + encodeURIComponent(tg.id);
    }).catch(fail);
  }
  // 일정 등록: 회사 캘린더(직접 추가한 일정, 모두에게 공유)에 현장 이름으로 오늘 하루(종일) 한 건 + 오늘 공정 내용(메모). 같은 날 다시 등록하면 내용만 고침
  async function registerCal(note) {
    const s = cur, day = S.today();
    try {
      const r = await S.registerCal(db, me.spaceKey, s, note, me.name, day);
      calOpen = false; drawMain();
      flash(r === 'new' ? `캘린더에 오늘(${S.md(day)}) "${s.name}" 일정을 등록했어요.` : r === 'updated' ? `오늘(${S.md(day)}) "${s.name}" 일정의 공정 내용을 고쳤어요.` : `오늘(${S.md(day)}) "${s.name}" 일정은 이미 같은 내용으로 캘린더에 있어요.`);
    } catch (e) { fail(e); }
  }
  // 줄 넣기(＋): 고른 줄 아래에 같은 공종의 새 줄 ("새 공정") — 만들자마자 이름 칸에 커서
  function insertRow(id, dir) {
    const tl = S.taskList(tasksOf(cur.id)), t = id ? tl.find((x) => x.id === id) : null;
    if (id && !t) return;
    const at = t ? (dir < 0 ? t.order || 0 : (t.order || 0) + 1) : 1;
    const up = {}; tl.forEach((x) => { if ((x.order || 0) >= at) up[x.id + '/order'] = (x.order || 0) + 1; });
    const key = db.ref().push().key;
    up[key] = { name: '새 공정', order: at, ...(t && t.cat ? { cat: t.cat } : {}), ...stamp() };
    focusSel = `tr[data-t="${key}"] input.nmc`;
    return write(up, '줄 추가', { fresh: key });
  }
  // ＋공종: 이 공종 맨 아래에 새 공종 한 줄 ("새 공종" / "새 공정") — 만들자마자 공종 칸에 커서
  function addCat(id) {
    const tl = S.taskList(tasksOf(cur.id)), t = tl.find((x) => x.id === id); if (!t) return;
    const grp = tl.filter((x) => catOf(x) === catOf(t)), at = Math.max(...grp.map((x) => x.order || 0)) + 1;
    const up = {}; tl.forEach((x) => { if ((x.order || 0) >= at) up[x.id + '/order'] = (x.order || 0) + 1; });
    const key = db.ref().push().key;
    up[key] = { name: '새 공정', cat: '새 공종', order: at, ...stamp() };
    focusSel = `tr[data-t="${key}"] input.catc`;
    return write(up, '공종 추가', { fresh: key });
  }
  // 보이는 순서 (공종끼리 묶인 모습)
  const displayList = (tl) => groupsOf(tl).flatMap(([, ts]) => ts);
  // 줄 옮기기 (끌기 · Alt+↑/↓): 다른 공종 줄 사이로 놓으면 그 공종이 됨. 바뀐 순서·공종 칸만 저장
  function moveRow(id, targetId, after) {
    const tl = S.taskList(tasksOf(cur.id)), disp = displayList(tl), t = disp.find((x) => x.id === id), tg = disp.find((x) => x.id === targetId);
    if (!t || !tg || t.id === tg.id) return;
    const rest = disp.filter((x) => x.id !== id), idx = rest.findIndex((x) => x.id === targetId) + (after ? 1 : 0);
    rest.splice(idx, 0, t);
    const up = {}; rest.forEach((x, k) => { if ((x.order || 0) !== k + 1) up[x.id + '/order'] = k + 1; });
    if (catOf(tg) !== catOf(t)) { up[id + '/cat'] = tg.cat || null; up[id + '/by'] = me.name; up[id + '/at'] = Date.now(); }
    if (!Object.keys(up).length) return;
    focusSel = `tr[data-t="${id}"] input.nmc`;
    return write(up, '줄 순서 바꾸기');
  }
  // 이 현장의 공정 전체 삭제 (Ctrl+Z 로 한 번에 되돌림)
  function clearAll() {
    const tl = S.taskList(tasksOf(cur.id)); if (!tl.length) return;
    if (!confirm(`"${cur.name}" 공정 ${tl.length}개를 모두 지울까요?\n(잘못 지웠으면 바로 Ctrl+Z 로 되돌릴 수 있어요)`)) return;
    flash(`공정 ${tl.length}개를 모두 지웠어요. 잘못 지웠으면 Ctrl+Z`);
    return write(Object.fromEntries(tl.map((t) => [t.id, null])), '공정 전체 삭제');
  }
  // 엑셀 올리기: 회사 공정표 엑셀(.xlsx) → 이 현장 공정표. 이름이 같은 공정은 그 줄을 살려 날짜만 바꾸고(완료 표시 유지),
  // 엑셀에 없는 기존 공정은 지움. 기존 공정이 있으면 먼저 확인창 + 바꾸기 전 내용을 파일(백업)로 내려받음, Ctrl+Z 로도 되돌림
  const tsvOf = (tl) => ['공종\t공종 상세\t시작\t끝\t추가한 날'].concat(tl.map((t) => [t.cat || '', t.name || '', t.start || '', t.end || '', Object.keys(t.plus || {}).sort().join(',')].join('\t'))).join('\n');
  function backupFile(site, tl) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + tsvOf(tl)], { type: 'text/tab-separated-values;charset=utf-8' }));
    a.download = `공정표-백업-${site.name}-${S.today().replace(/-/g, '')}.tsv`;
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  async function importXlsx(file) {
    if (!file) return;
    if (!/\.xlsx$/i.test(file.name)) return alert('엑셀 파일(.xlsx)만 올릴 수 있어요.\n(.xls 파일이면 엑셀에서 "다른 이름으로 저장 → Excel 통합 문서(.xlsx)"로 저장해 주세요)');
    if (file.size > 8 * 1024 * 1024) return alert('파일이 너무 커요. (8MB 이하)');
    let g;
    try {
      const book = await SBXlsx.readBook(await file.arrayBuffer());
      for (const sh of book.sheets) { const r = SBXlsx.parseGantt(sh, { ref: cur.st || S.today() }); if (r && !r.error) { g = r; break; } g = g || r; }
    } catch (e) { return alert(e.message || '엑셀 파일을 읽지 못했어요.'); }
    if (!g) return alert('공정표 양식을 못 찾았어요.\n엑셀 첫 줄 근처에 "공종", "공종 상세" 칸이 있어야 해요.');
    if (g.error) return alert(g.error);
    if (!g.tasks.length) return alert('공정을 하나도 못 찾았어요.');
    const tl = S.taskList(tasksOf(cur.id)), n = g.tasks.length, dated = g.tasks.filter((t) => t.ranges.length).length;
    const msg = `"${file.name}" 에서 공정 ${n}개를 찾았어요. (일정이 있는 공정 ${dated}개, ${g.first} ~ ${g.last})\n`;
    if (tl.length) {
      if (!confirm(msg + `\n지금 이 현장 공정표(${tl.length}개)를 엑셀 내용으로 바꿀까요?\n· 바꾸기 전 내용은 백업 파일로 내려받아요.\n· 잘못되면 Ctrl+Z 로 되돌릴 수 있어요.`)) return;
      backupFile(cur, tl);
    } else if (!confirm(msg + '\n이 내용으로 공정표를 만들까요?')) return;
    const byName = new Map(tl.map((t) => [S.norm(t.name), t])), used = new Set(), up = {};
    g.tasks.forEach((t, i) => {
      const cat = t.cat.slice(0, 20), name = t.name.slice(0, 30), r = t.ranges, ex = byName.get(S.norm(name));
      const plus = {}; r.slice(1).forEach(([a, b]) => { for (let d = a; d <= b; d = S.addDays(d, 1)) plus[d] = true; });
      if (ex && !used.has(ex.id)) {
        used.add(ex.id);
        Object.assign(up, { [ex.id + '/cat']: cat || null, [ex.id + '/order']: i + 1, [ex.id + '/start']: r.length ? r[0][0] : null, [ex.id + '/end']: r.length ? r[0][1] : null, [ex.id + '/plus']: Object.keys(plus).length ? plus : null, [ex.id + '/minus']: null, [ex.id + '/by']: me.name, [ex.id + '/at']: Date.now() });
      } else up[db.ref().push().key] = { ...(cat ? { cat } : {}), name, order: i + 1, ...(r.length ? { start: r[0][0], end: r[0][1] } : {}), ...(Object.keys(plus).length ? { plus } : {}), ...stamp() };
    });
    tl.forEach((t) => { if (!used.has(t.id)) up[t.id] = null; });
    flash(`엑셀에서 공정 ${n}개를 넣었어요. 잘못됐으면 Ctrl+Z`);
    return write(up, '엑셀 올리기');
  }

  // ---------- 누르기 ----------
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#side, #main')) return;
    if (e.target.closest('[data-print]')) return window.print();
    if (e.target.closest('[data-share]')) return sharePdf();
    const wk = e.target.closest('[data-wk]');
    if (wk) { weekBase = +wk.dataset.wk ? S.addDays(weekBase, +wk.dataset.wk) : home(); return renderCal(); }
    if (e.target.closest('[data-all]')) { if (!calAll && !fullRange(cur)) return alert('먼저 일정을 넣어 주세요.'); calAll = !calAll; return renderCal(); }
    if (e.target.closest('[data-flow]')) return shareDesign();
    if (e.target.closest('[data-newsite]') && canCreate()) { newOpen = true; return drawMain(); }
    if (e.target.closest('[data-newclose]')) { newOpen = false; return drawMain(); }
    if (cur && canManage(cur)) {
      if (e.target.closest('[data-delsite]')) return deleteSite();
      if (e.target.closest('[data-movesite]')) { moveOpen = !moveOpen; perOpen = false; return drawMain(); }
      if (e.target.closest('[data-moveclose]')) { moveOpen = false; return drawMain(); }
      if (e.target.closest('[data-per]')) { perOpen = !perOpen; moveOpen = false; return drawMain(); }
    }
    if (!cur || !canEdit(cur)) return;
    if (DESIGN) {
      if (e.target.closest('[data-entry]')) return openEntry();
      if (canDrag()) return; // PC 는 아래 끌기에서 처리
      const seg = e.target.closest('.st-seg'), day = e.target.closest('.st-month .st-day');
      if (seg) return openEntry(seg.dataset.cat, seg.dataset.d);
      if (day) return openEntry(null, day.dataset.day);
      return;
    }
    const tasks = tasksOf(cur.id);
    if (e.target.closest('[data-calreg]')) { calOpen = !calOpen; return drawMain(); }
    if (e.target.closest('[data-calclose]')) { calOpen = false; return drawMain(); }
    if (e.target.closest('[data-per]')) { perOpen = !perOpen; return drawMain(); }
    if (e.target.closest('[data-perclose]')) { perOpen = false; return drawMain(); }
    if (e.target.closest('[data-clearall]')) return clearAll();
    if (e.target.closest('[data-xlsx]')) { const f = $('[data-xlsxfile]'); if (f) { f.value = ''; f.click(); } return; }
    if (e.target.closest('[data-addfirst]')) return insertRow(null, 1);
    const tr = e.target.closest('tr[data-t]');
    const clr = e.target.closest('[data-clear]');
    if (clr) { const host = clr.closest('[data-t]'); if (host) clearSchedule(host.dataset.t); return; }
    if (tr && e.target.closest('[data-del]')) { if (tasks[tr.dataset.t]) { flash('줄을 지웠어요. 잘못 지웠으면 Ctrl+Z'); write({ [tr.dataset.t]: null }, '줄 삭제'); } return; }
    const ac = e.target.closest('[data-addcat]'); if (tr && ac) return addCat(tr.dataset.t);
    const ins = e.target.closest('[data-ins]');
    if (tr && ins) return insertRow(tr.dataset.t, +ins.dataset.ins);
    // 휴대폰: 칸 누르기 (PC 는 아래 끌기에서 처리)
    const td = e.target.closest('table.gt.edit td.d[data-day]');
    if (td && tr && !canDrag()) return toggleDay(tr.dataset.t, td.dataset.day);
  });
  document.addEventListener('submit', (e) => {
    const nf = e.target.closest('.st-newf');
    if (nf) { e.preventDefault(); if (canCreate()) createSite(nf); return; }
    const inf = e.target.closest('.st-infof');
    if (inf) { e.preventDefault(); if (canManage(cur)) saveInfo(inf); return; }
    const mf = e.target.closest('.st-movef');
    if (mf) { e.preventDefault(); if (canManage(cur) && mf.to.value) moveSite(mf.to.value); return; }
    const cf = e.target.closest('.st-calf');
    if (cf) { e.preventDefault(); if (cur && canEdit(cur)) registerCal(cf.note.value); return; }
    const per = e.target.closest('.gt-per');
    if (per) { e.preventDefault(); if (cur && canEdit(cur)) savePeriod(per.st.value, per.en.value); return; }
  });
  document.addEventListener('change', (e) => {
    if (!cur || !canEdit(cur)) return;
    if (e.target.matches('[data-xlsxfile]')) { importXlsx(e.target.files[0]); return; }
    const tr = e.target.closest('tr[data-t]'); if (!tr) return;
    const t = tasksOf(cur.id)[tr.dataset.t]; if (!t) return;
    if (e.target.classList.contains('chk')) writeTask(tr.dataset.t, { done: e.target.checked, ...stamp() }, '완료 체크');
    if (e.target.classList.contains('nmc')) { const v = e.target.value.trim().slice(0, 30); if (v && v !== t.name) writeTask(tr.dataset.t, { name: v, ...stamp() }, '이름 고치기'); else e.target.value = t.name; }
    if (e.target.classList.contains('catc')) { // 합쳐진 공종 칸: 그 공종 전체 이름 바꾸기
      const v = e.target.value.trim().slice(0, 20), c0 = catOf(t);
      if ((v || '기타') === c0) return;
      const up = {}; S.taskList(tasksOf(cur.id)).filter((x) => catOf(x) === c0).forEach((x) => { up[x.id + '/cat'] = v || null; up[x.id + '/by'] = me.name; up[x.id + '/at'] = Date.now(); });
      write(up, '공종 이름 고치기');
    }
  });

  // ---------- 끌기 (PC) ----------
  // 마우스 아래 날짜 (어느 줄이든 그 열의 날짜)
  const dayAt = (x, y) => { const el = document.elementsFromPoint(x, y).find((n) => n.matches && n.matches('table.gt td[data-day], .st-month .st-day[data-day]')); return el ? el.dataset.day : null; };
  // 표만 다시 그림 (끄는 동안)
  const renderTable = () => { const sc = $('.gt-scroll'); if (!sc || !cur) return; const l = sc.scrollLeft; sc.innerHTML = gtTable(cur, withPreview(S.taskList(tasksOf(cur.id))), canEdit(cur)); sc.scrollLeft = l; fitHol(); };
  const renderCal = () => { const el = document.querySelector('.st-calcard'); if (el && cur) el.outerHTML = calCard(cur, withPreview(S.taskList(tasksOf(cur.id))), canEdit(cur)); };
  const renderLive = () => { renderTable(); renderCal(); };
  let drag = null;
  const moved = (g) => { const [a, b] = g.run, n = S.diffDays(g.from, g.to); return [{ key: g.cat, a, b }, { key: g.cat, a: S.addDays(a, n), b: S.addDays(b, n) }]; };
  document.addEventListener('pointerdown', (e) => {
    const seg = e.target.closest && e.target.closest('.st-seg.drag');
    if (seg && e.button === 0 && cur) { // 캘린더 막대: 그 공종의 공정을 모두 같이 옮기기
      const day = dayAt(e.clientX, e.clientY); if (!day) return;
      const ts = S.taskList(tasksOf(cur.id)).filter((t) => barOf(t) === seg.dataset.cat && S.daysOf(t).length);
      if (!ts.length) return;
      e.preventDefault();
      drag = { src: 'cal', mode: 'move', cat: seg.dataset.cat, ts, from: day, to: day, run: DESIGN && runOf(seg.dataset.cat, seg.dataset.d) };
      document.body.classList.add('st-dragging');
      return;
    }
    const cell = DESIGN && e.target.closest && e.target.closest('.st-month.pick .st-day');
    if (cell && e.button === 0 && canDrag()) { e.preventDefault(); drag = { src: 'new', from: cell.dataset.day, to: cell.dataset.day }; document.body.classList.add('st-dragging'); return; }
    const td = e.target.closest && e.target.closest('table.gt.drag td.d[data-day]'); if (!td || e.button !== 0 || !cur || e.target.closest('[data-clear]')) return;
    const tr = td.closest('tr[data-t]'); if (!tr) return;
    const t = tasksOf(cur.id)[tr.dataset.t]; if (!t) return;
    e.preventDefault();
    const day = td.dataset.day, edge = (e.target.dataset && e.target.dataset.edge) || null;
    const has = S.daysOf(t).length > 0;
    // 끝 손잡이 = 늘리기, 회색 칸 = 옮기기, 일정 없는 공정의 빈 칸 = 칠하기, 그 밖의 빈 칸 = 누르기만
    const mode = edge ? 'resize' : td.classList.contains('on') ? 'move' : 'paint';
    drag = { src: 'table', id: tr.dataset.t, mode, edge, from: day, to: day, t, has };
    document.body.classList.add('st-dragging');
  });
  document.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const d = dayAt(e.clientX, e.clientY); if (!d || d === drag.to) return;
    drag.to = d;
    if (drag.src === 'new') { const [a, b] = [drag.from, d].sort(); document.querySelectorAll('.st-month .st-day').forEach((n) => n.classList.toggle('sel', n.dataset.day >= a && n.dataset.day <= b)); return; }
    if (drag.run) { preview = { tasks: changes(...moved(drag)).rows }; }
    else if (drag.src === 'cal') { const n = S.diffDays(drag.from, d); preview = { tasks: Object.fromEntries(drag.ts.map((t) => [t.id, shifted(t, n)])) }; }
    else {
      const next = drag.mode === 'resize' ? resized(drag.t, drag.edge, d) : drag.mode === 'paint' ? (drag.has ? paintedMore(drag.t, drag.from, d) : painted(drag.from, d)) : shifted(drag.t, S.diffDays(drag.from, d));
      preview = { tasks: { [drag.id]: next } };
    }
    renderLive();
  });
  document.addEventListener('pointerup', () => {
    if (!drag) return;
    const g = drag; drag = null; document.body.classList.remove('st-dragging');
    const commit = preview; preview = null;
    if (g.src === 'new') { document.querySelectorAll('.st-day.sel').forEach((n) => n.classList.remove('sel')); const [a, b] = [g.from, g.to].sort(); return openEntry(null, a, b); }
    if (g.run) { if (g.to === g.from) return openEntry(g.cat, g.from); saveEntry(...moved(g), '일정 옮기기'); return renderCal(); }
    if (g.to === g.from || !commit) { // 움직이지 않았으면: 표 = 칸 누르기, 캘린더 = 아무 일 없음
      renderLive();
      if (g.src === 'table') return toggleDay(g.id, g.from);
      return;
    }
    const up = {};
    Object.entries(commit.tasks).forEach(([id, t]) => { up[id + '/start'] = t.start || null; up[id + '/end'] = t.end || null; up[id + '/plus'] = t.plus || null; up[id + '/minus'] = t.minus || null; up[id + '/by'] = me.name; up[id + '/at'] = Date.now(); });
    write(up, g.src === 'cal' ? '공종 옮기기' : g.mode === 'paint' ? '일정 넣기' : g.mode === 'resize' ? '일정 늘리기·줄이기' : '일정 옮기기');
    renderLive();
  });

  // ---------- 줄 순서 (⋮⋮ 끌기 · Alt+↑/↓) · Enter 로 저장 ----------
  document.addEventListener('keydown', (e) => {
    const t = e.target; if (!t.matches || !t.matches('input.nmc, input.catc') || !cur || !canEdit(cur)) return;
    if (e.key === 'Enter') { e.preventDefault(); t.blur(); return; }
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && t.matches('input.nmc')) {
      e.preventDefault();
      const id = t.closest('tr[data-t]').dataset.t, up = e.key === 'ArrowUp';
      if (t.value !== t.defaultValue) t.blur();
      setTimeout(() => { const disp = displayList(S.taskList(tasksOf(cur.id))), i = disp.findIndex((x) => x.id === id), nb = disp[i + (up ? -1 : 1)]; if (nb) moveRow(id, nb.id, !up); }, 40);
    }
  });
  const clearDrop = () => document.querySelectorAll('tr.rowdrag, tr.drop-before, tr.drop-after').forEach((n) => n.classList.remove('rowdrag', 'drop-before', 'drop-after'));
  document.addEventListener('pointerdown', (e) => {
    const g = e.target.closest && e.target.closest('.rgrip'); if (!g || e.button !== 0 || !cur || !canEdit(cur)) return;
    const tr = g.closest('tr[data-t]'); if (!tr) return;
    e.preventDefault();
    rowDrag = { id: tr.dataset.t, tg: null, after: false };
    tr.classList.add('rowdrag'); document.body.classList.add('st-dragging');
  });
  document.addEventListener('pointermove', (e) => {
    if (!rowDrag) return;
    document.querySelectorAll('tr.drop-before, tr.drop-after').forEach((n) => n.classList.remove('drop-before', 'drop-after'));
    const cellEl = document.elementsFromPoint(e.clientX, e.clientY).find((n) => n.matches && n.matches('table.gt tbody td')), el = cellEl && cellEl.closest('tr[data-t]');
    if (!el || el.dataset.t === rowDrag.id) { rowDrag.tg = null; return; }
    const r = el.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2;
    rowDrag.tg = el.dataset.t; rowDrag.after = after; el.classList.add(after ? 'drop-after' : 'drop-before');
  });
  document.addEventListener('pointerup', () => {
    if (!rowDrag) return;
    const g = rowDrag; rowDrag = null; document.body.classList.remove('st-dragging'); clearDrop();
    if (g.tg) moveRow(g.id, g.tg, g.after);
  });

  // ---------- 시작 ----------
  function route() {
    const id = new URLSearchParams(location.hash.slice(1)).get('s');
    const L = lists();
    const prev = cur && cur.id;
    cur = L.all.find((s) => s.id === id) || (id ? null : L.active[0] || L.undated[0] || null);
    if (id) newOpen = false;
    if ((cur && cur.id) !== prev) { perOpen = false; calOpen = false; moveOpen = false; undoStack = []; redoStack = []; fresh = null; }
    drawSide(); drawMain();
  }
  window.addEventListener('hashchange', route);
  // 이름을 쓰는 중이거나 끄는 중이면 다 끝날 때까지 화면을 다시 그리지 않음
  let pending = false;
  function redraw(full) {
    const ae = document.activeElement;
    if (drag || rowDrag || (ae && ae.matches('.gt-card input[type=text], .gt-card input[type=date], .gt-per input, .gt-per textarea, .st-newf input') && ae.value !== ae.defaultValue)) { pending = true; return; }
    pending = false;
    if (cur) cur = lists().all.find((s) => s.id === cur.id) || cur;
    full ? route() : (drawSide(), drawMain());
  }
  document.addEventListener('focusout', () => setTimeout(() => { if (pending) redraw(true); }, 0));
  document.addEventListener('pointerup', () => setTimeout(() => { if (pending && !drag && !rowDrag) redraw(true); }, 50));
  if (!window.SBAuth || !SBAuth.enabled()) {
    $('#side').style.display = 'none';
    $('#main').innerHTML = `<div class="st-empty"><b>${DESIGN ? 'Design' : 'Site'} 는 지금 시험 중이에요.</b><br>관리자에게 초대받은 분은 아래 버튼을 눌러<br>구글 계정으로 로그인해 주세요.<br><br><a class="btn primary" href="${DESIGN ? 'design' : 'site'}.html?login=google">구글 로그인으로 들어가기</a></div>`;
    return;
  }
  SBAuth.start().then((a) => {
    me = a; db = firebase.database();
    base = db.ref('spaces/' + a.spaceKey + '/data');
    const got = new Set();
    ['projects', 'groups', 'members', 'mteams'].forEach((k) => base.child(k).on('value', (s) => { sched[k] = S.list(s.val()); if (k === 'projects') { projKeys = {}; s.forEach((c) => { const v = c.val(); if (v && v.id) projKeys[v.id] = c.key; }); } got.add(k); if (got.size === 4) redraw(true); }));
    db.ref('site').on('value', (s) => { siteData = s.val() || {}; if (got.size === 4) redraw(true); }, (e) => { $('#main').innerHTML = `<div class="st-empty">불러오지 못했어요: ${esc(e.message)}</div>`; });
  });
})();
