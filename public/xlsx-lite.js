// 엑셀(.xlsx) 공정표 읽기 (Site 공정표 "엑셀 올리기"용, 외부 도구 없이 브라우저에서 직접 읽음)
// - xlsx = 압축 파일(zip) 안의 XML. 글자·칸 색·합친 칸을 읽는다. 파일은 어디에도 올라가지 않고 이 화면에서만 읽는다.
// - parseGantt: 회사 공정표 양식 → [{cat, name, ranges:[[시작,끝]...]}]
//   머리줄에서 "공종" "공종 상세" 칸을 찾고, 그 오른쪽 날짜 칸(날짜 숫자 / 월·일 / 날짜 글자)을 읽고,
//   색이 칠해진(또는 글자가 들어간) 칸을 하는 날로 본다. 모든 줄에 깔린 요일·휴일 색은 배경으로 보고 뺀다.
(function (root) {
  'use strict';
  const td = new TextDecoder();
  const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, '');
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
  const MAX_ROW = 600, MAX_COL = 500;

  async function inflate(u8) {
    if (typeof DecompressionStream === 'undefined') throw new Error('이 브라우저는 엑셀을 읽을 수 없어요. 크롬·사파리 최신 버전으로 열어 주세요.');
    const ds = new DecompressionStream('deflate-raw'), w = ds.writable.getWriter();
    w.write(u8); w.close();
    return new Uint8Array(await new Response(ds.readable).arrayBuffer());
  }
  async function unzip(buf) {
    const u8 = new Uint8Array(buf), dv = new DataView(buf.buffer ? buf.buffer : buf);
    let e = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('엑셀(.xlsx) 파일이 아니에요.');
    const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true); const ent = {};
    for (let k = 0; k < n; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
      ent[td.decode(u8.subarray(p + 46, p + 46 + nl))] = { method, csize, off };
      p += 46 + nl + el + cl;
    }
    return {
      has: (name) => !!ent[name],
      async get(name) {
        const f = ent[name]; if (!f) return null;
        const nl = dv.getUint16(f.off + 26, true), el = dv.getUint16(f.off + 28, true), s = f.off + 30 + nl + el;
        const data = u8.subarray(s, s + f.csize);
        return td.decode(f.method === 0 ? data : await inflate(data));
      },
    };
  }
  const unesc = (s) => s.replace(/&(#x?[0-9a-fA-F]+|amp|lt|gt|quot|apos);/g, (m, g) => {
    if (g[0] === '#') return String.fromCodePoint(g[1] === 'x' || g[1] === 'X' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10));
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[g];
  });
  const attr = (s, k) => { const m = new RegExp('(?:^|[\\s])' + k + '="([^"]*)"').exec(s); return m ? unesc(m[1]) : null; };
  const colNum = (L) => { let n = 0; for (const ch of L) n = n * 26 + ch.charCodeAt(0) - 64; return n; };
  const ref = (a1) => { const m = /^([A-Z]+)(\d+)$/.exec(a1 || ''); return m ? { r: +m[2], c: colNum(m[1]) } : null; };
  const textOf = (xml) => { let out = ''; xml.replace(/<t\b[^>]*>([\s\S]*?)<\/t>/g, (m, t) => { out += unesc(t); return m; }); return out; };

  // 칸 색 이름: 채움이 없거나 흰색이면 '' (색 없음)
  function fillKeys(styles) {
    const fills = [];
    const fl = /<fills\b[\s\S]*?<\/fills>/.exec(styles);
    if (fl) fl[0].replace(/<fill>([\s\S]*?)<\/fill>/g, (m, f) => {
      const pf = /<patternFill\b([^>]*?)(?:\/>|>([\s\S]*?)<\/patternFill>)/.exec(f);
      let key = '';
      if (pf) {
        const type = attr(pf[1], 'patternType');
        const fg = pf[2] && /<fgColor\b([^>]*?)\/?>/.exec(pf[2]);
        if (type && type !== 'none' && type !== 'gray125' && fg) {
          const rgb = attr(fg[1], 'rgb'), th = attr(fg[1], 'theme'), ix = attr(fg[1], 'indexed'), tint = attr(fg[1], 'tint');
          if (rgb) key = /^(FF)?FFFFFF$/i.test(rgb) ? '' : 'rgb:' + rgb.toUpperCase();
          else if (th != null) key = th === '0' && !(+tint < -0.02) ? '' : 'th:' + th + ':' + (tint || 0);
          else if (ix != null) key = ix === '9' || ix === '64' ? '' : 'ix:' + ix;
        }
      }
      fills.push(key); return m;
    });
    const xfs = [];
    const cx = /<cellXfs\b[\s\S]*?<\/cellXfs>/.exec(styles);
    if (cx) cx[0].replace(/<xf\b([^>]*?)(?:\/>|>[\s\S]*?<\/xf>)/g, (m, a) => { const id = attr(a, 'fillId'); xfs.push(id == null ? '' : fills[+id] || ''); return m; });
    return xfs;
  }

  // 한 시트 → {name, cells: Map("r,c" → {v, f}), merges: [{r1,c1,r2,c2}]}
  function readSheet(xml, name, sst, xfFill) {
    const cells = new Map(), merges = [];
    xml.replace(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, (m, a, inner) => {
      const p = ref(attr(a, 'r')); if (!p || p.r > MAX_ROW || p.c > MAX_COL) return m;
      const t = attr(a, 't'), s = attr(a, 's'), f = s == null ? '' : xfFill[+s] || '';
      let v = '';
      if (inner) {
        if (t === 'inlineStr') v = textOf(inner);
        else { const vm = /<v>([\s\S]*?)<\/v>/.exec(inner); if (vm) v = t === 's' ? sst[+vm[1]] || '' : t === 'str' || t === 'e' ? unesc(vm[1]) : t === 'b' ? (vm[1] === '1' ? 'TRUE' : 'FALSE') : vm[1]; }
      }
      const num = t == null || t === 'n' ? (v !== '' && !isNaN(+v) ? +v : null) : null;
      if (v !== '' || f) cells.set(p.r + ',' + p.c, { v, n: num, f });
      return m;
    });
    xml.replace(/<mergeCell\b[^>]*?ref="([^"]+)"/g, (m, r) => {
      const [a, b] = r.split(':'), x = ref(a), y = ref(b || a);
      if (x && y) merges.push({ r1: x.r, c1: x.c, r2: y.r, c2: y.c });
      return m;
    });
    return { name, cells, merges };
  }
  async function readBook(buf) {
    const z = await unzip(buf);
    const wb = await z.get('xl/workbook.xml');
    if (!wb) throw new Error('엑셀(.xlsx) 파일이 아니에요.');
    const rels = (await z.get('xl/_rels/workbook.xml.rels')) || '';
    const target = {};
    rels.replace(/<Relationship\b([^>]*?)\/?>/g, (m, a) => { target[attr(a, 'Id')] = attr(a, 'Target'); return m; });
    const sstXml = (await z.get('xl/sharedStrings.xml')) || '';
    const sst = []; sstXml.replace(/<si\b[^>]*>([\s\S]*?)<\/si>/g, (m, si) => { sst.push(textOf(si.replace(/<rPh\b[\s\S]*?<\/rPh>/g, ''))); return m; });
    const xfFill = fillKeys((await z.get('xl/styles.xml')) || '');
    const sheets = [];
    const list = []; wb.replace(/<sheet\b([^>]*?)\/?>/g, (m, a) => { list.push({ name: attr(a, 'name'), rid: attr(a, 'r:id') }); return m; });
    for (const sh of list) {
      let t = target[sh.rid]; if (!t) continue;
      t = t.replace(/^\//, ''); if (!t.startsWith('xl/')) t = 'xl/' + t;
      const xml = await z.get(t); if (xml) sheets.push(readSheet(xml, sh.name, sst, xfFill));
    }
    return { sheets };
  }

  // ---------- 공정표 양식 읽기 ----------
  const WD1 = '일월화수목금토';
  const serialToYmd = (n) => { const d = new Date(Math.round((n - 25569) * 864e5)); return ymd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()); };
  const dayOf = (s) => new Date(s + 'T00:00:00Z').getUTCDay();
  const addDay = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

  // opts.ref: 기준 날짜(그 현장 착공일 또는 오늘, 'YYYY-MM-DD') — 연도를 모를 때 가장 가까운 해로 정함
  function parseGantt(sheet, opts = {}) {
    const C = (r, c) => sheet.cells.get(r + ',' + c);
    const T = (r, c) => { const x = C(r, c); return x ? String(x.v).trim() : ''; };
    const warn = [];
    // 합친 칸: 안쪽 칸의 글자는 맨 위 왼쪽 칸 것을 쓴다
    const mergeAt = (r, c) => sheet.merges.find((m) => r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2);
    const TM = (r, c) => { const m = mergeAt(r, c); return m ? T(m.r1, m.c1) : T(r, c); };
    // 1) 머리줄: "공종" 칸
    let r0 = 0, catCol = 0;
    for (let r = 1; r <= 40 && !r0; r++) for (let c = 1; c <= 12; c++) if (norm(T(r, c)) === '공종') { r0 = r; catCol = c; break; }
    if (!r0) return null;
    let nameCol = 0;
    for (let c = catCol + 1; c <= catCol + 8 && !nameCol; c++) for (let r = r0; r <= r0 + 2; r++) if (/상세|공정|작업|내용/.test(norm(TM(r, c)))) { nameCol = c; break; }
    if (!nameCol) nameCol = catCol + 1;
    let maxC = 0; sheet.cells.forEach((x, k) => { const c = +k.split(',')[1]; if (c > maxC) maxC = c; });
    // 2) 날짜 줄
    const rows = []; for (let r = Math.max(1, r0 - 3); r <= r0 + 6; r++) rows.push(r);
    const dateRe = /(\d{4})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})/, mdRe = /^(\d{1,2})\s*[/.\-월]\s*(\d{1,2})\s*일?$/;
    let dayRow = 0, kind = '', best = 0;
    const lo = nameCol + 1;
    for (const r of rows) {
      let ser = 0, txt = 0, mdc = 0, seq = 0, prev = null, nums = 0;
      for (let c = lo; c <= maxC; c++) {
        const x = C(r, c); if (!x) { prev = null; continue; }
        if (x.n != null && x.n > 40000 && x.n < 80000) ser++;
        else if (dateRe.test(x.v)) txt++;
        else if (mdRe.test(x.v.trim())) mdc++;
        else if (x.n != null && Number.isInteger(x.n) && x.n >= 1 && x.n <= 31) { nums++; if (prev != null && (x.n === prev + 1 || (x.n === 1 && prev >= 28))) seq++; prev = x.n; continue; }
        prev = null;
      }
      const cand = [['serial', ser], ['text', txt], ['md', mdc], ['day', seq >= 4 ? seq : 0]];
      for (const [k, s] of cand) if (s >= 4 && s > best) { best = s; kind = k; dayRow = r; }
    }
    if (!dayRow) return { error: '날짜 줄을 못 찾았어요. 날짜(1, 2, 3 …)가 들어 있는 줄이 "공종" 머리줄 근처에 있어야 해요.' };
    // 3) 열마다 날짜
    const colDate = new Map(); // 열 → 'YYYY-MM-DD'
    const refD = opts.ref || new Date().toISOString().slice(0, 10), refY = +refD.slice(0, 4);
    const refT = new Date(refD + 'T00:00:00Z').getTime();
    if (kind === 'serial') { for (let c = lo; c <= maxC; c++) { const x = C(dayRow, c); if (x && x.n > 40000 && x.n < 80000) colDate.set(c, serialToYmd(x.n)); } }
    else if (kind === 'text') { for (let c = lo; c <= maxC; c++) { const m = dateRe.exec(T(dayRow, c)); if (m) colDate.set(c, ymd(+m[1], +m[2], +m[3])); } }
    else {
      // 월·일 → 연도는 요일 줄·기준 날짜로 정함
      const md = [];
      if (kind === 'md') { for (let c = lo; c <= maxC; c++) { const m = mdRe.exec(T(dayRow, c)); if (m) md.push([c, +m[1], +m[2]]); } }
      else {
        // 월 줄 찾기 ("11월", "2026년 11월")
        const labels = []; let year = 0;
        for (const r of rows) { if (r === dayRow) continue; const got = []; for (let c = lo; c <= maxC; c++) { const t = T(r, c), m = /^(?:(\d{4})\s*년\s*)?(\d{1,2})\s*월$/.exec(t.replace(/\s+/g, ' ')); if (m) got.push([c, +m[2], m[1] ? +m[1] : 0]); } if (got.length > labels.length) { labels.length = 0; labels.push(...got); } }
        if (labels.some((l) => l[2])) year = labels.find((l) => l[2])[2];
        const dayCols = []; for (let c = lo; c <= maxC; c++) { const x = C(dayRow, c); if (x && x.n != null && Number.isInteger(x.n) && x.n >= 1 && x.n <= 31) dayCols.push([c, x.n]); }
        if (!dayCols.length) return { error: '날짜 숫자를 못 읽었어요.' };
        let m0;
        const [fc, fd] = dayCols[0];
        const left = labels.filter((l) => l[0] <= fc);
        if (left.length) m0 = left[left.length - 1][1];
        else if (labels.length) m0 = fd > 15 ? (labels[0][1] + 10) % 12 + 1 : labels[0][1];
        else m0 = +refD.slice(5, 7);
        let m = m0, prev = null;
        for (const [c, d] of dayCols) { if (prev != null && d < prev) m = m % 12 + 1; md.push([c, m, d]); prev = d; }
        if (year) md.year = year;
      }
      // 연도: 월이 12→1 로 넘어가면 +1. 시작 연도는 요일 줄이 맞는 해, 없으면 기준 날짜와 가장 가까운 해
      let wdRow = 0;
      for (const r of rows) { let k = 0; for (let c = lo; c <= maxC; c++) if (T(r, c).length === 1 && WD1.includes(T(r, c))) k++; if (k >= 5) { wdRow = r; break; } }
      const build = (y0) => { let y = y0, pm = null; const out = new Map(); for (const [c, m, d] of md) { if (pm != null && m < pm) y++; pm = m; out.set(c, ymd(y, m, d)); } return out; };
      let years = md.year ? [md.year] : [refY, refY - 1, refY + 1];
      let pick = null;
      if (wdRow) {
        let bestOk = -1;
        for (const y of years) { const mp = build(y); let ok = 0; mp.forEach((d, c) => { const w = T(wdRow, c); if (w && WD1[dayOf(d)] === w) ok++; }); if (ok > bestOk) { bestOk = ok; pick = mp; } }
      }
      if (!pick) {
        let bestDist = Infinity;
        for (const y of years) { const mp = build(y), first = [...mp.values()][0]; const dist = Math.abs(new Date(first + 'T00:00:00Z').getTime() - refT); if (dist < bestDist) { bestDist = dist; pick = mp; } }
      }
      pick.forEach((d, c) => colDate.set(c, d));
    }
    // 날짜가 건너뛰거나 되돌아가는 열은 뺀다 (요약 칸 등)
    const cols = [...colDate.keys()].sort((a, b) => a - b);
    if (cols.length < 3) return { error: '날짜 칸을 3개 이상 찾지 못했어요.' };
    // 4) 본문 줄
    let hdrEnd = Math.max(r0, dayRow);
    for (const r of rows) { if (r > hdrEnd && r <= hdrEnd + 3) { let k = 0, w = 0; for (const c of cols) { const t = T(r, c); if (t) { k++; if (t.length === 1 && WD1.includes(t)) w++; else if (/^\d+$/.test(t)) w++; } } if (k >= cols.length * 0.5 && w >= k * 0.8 && !T(r, nameCol)) hdrEnd = r; } }
    const body = [];
    let cat = '';
    for (let r = hdrEnd + 1; r <= MAX_ROW; r++) {
      const ct = norm(TM(r, catCol)), nm = TM(r, nameCol).replace(/\s+/g, ' ').trim();
      if (/^비고|^※/.test(ct) || /^비고|^※/.test(norm(nm))) break;
      const catV = TM(r, catCol).replace(/\s+/g, ' ').trim();
      if (catV) cat = catV;
      if (!nm) continue;
      body.push({ r, cat, name: nm });
    }
    if (!body.length) return { error: '공종 상세(공정 이름)가 적힌 줄을 못 찾았어요.' };
    // 배경색(요일·휴일 색): 그 열의 대부분 줄이 같은 색이면 배경
    const bg = new Map();
    if (body.length >= 5) for (const c of cols) { const cnt = {}; for (const b of body) { const x = C(b.r, c); const k = x && x.f ? x.f : ''; cnt[k] = (cnt[k] || 0) + 1; } for (const [k, n] of Object.entries(cnt)) if (k && n >= body.length * 0.6) bg.set(c, k); }
    const filled = (r, c) => { const x = C(r, c); if (!x) return false; if (x.f && x.f !== bg.get(c)) return true; return !!String(x.v).trim() && !/^[-–.\s]*$/.test(x.v) && !(x.f && x.f === bg.get(c)); };
    const tasks = [];
    for (const b of body) {
      const ranges = []; let cur = null, prevC = null;
      for (const c of cols) {
        if (filled(b.r, c)) {
          const d = colDate.get(c);
          if (cur && prevC === c - 1 && cur[1] === addDay(d, -1)) cur[1] = d; else { cur = [d, d]; ranges.push(cur); }
          prevC = c;
        } else { cur = null; prevC = null; }
      }
      tasks.push({ cat: b.cat, name: b.name, ranges });
    }
    const dates = [...colDate.values()];
    return { tasks, first: dates[0], last: dates[dates.length - 1], warn };
  }

  const api = { readBook, parseGantt };
  root.SBXlsx = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
