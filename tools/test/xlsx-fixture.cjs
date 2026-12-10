// 시험용 가짜 공정표 엑셀(.xlsx) 만들기 (회사 자료 아님, 외부 도구 없이 직접 만듦)
// buildXlsx(착공일 'YYYY-MM-DD') → Buffer: 공종·공종 상세·월/일/요일 머리 + 회색 칸 막대 + 토·일 연한 색 배경 + 합친 공종 칸
const zlib = require('zlib');
// [공종, 공종 상세, 하는 날(착공 1일째부터 [시작, 끝])]
const STD = [
    ['보양,철거공사', '보양작업', [[1, 1]]], ['보양,철거공사', '천정 및 양개도어 철거', [[1, 1]]], ['보양,철거공사', '기계,조명,소방설비철거', [[1, 2]]],
    ['목공사', '먹메김', [[3, 3]]], ['목공사', '벽체 합판 보강 및 목재틀 작업', [[8, 11]]], ['목공사', '벽체 MDF 마감판넬 작업', [[10, 14]]], ['목공사', '천정 MDF보드 작업', [[15, 16]]],
    ['경량공사', '벽체 경량철골틀 설치작업', [[4, 6]]], ['경량공사', '벽체 석고보드 취부작업', [[6, 10]]], ['경량공사', '천장 경량철골틀 설치작업', [[11, 11]]], ['경량공사', '천장 석고보드 취부작업', [[11, 15]]], ['경량공사', '천정 등기구 외 타공 및 점검구 설치', [[15, 17]]],
    ['금속공사', '프레임 설치 작업', [[10, 14]]], ['금속공사', '천정 등박스 외 구조틀 설치 작업', [[7, 11]]], ['금속공사', '벽체 금속보강구조틀 설치 작업', [[10, 16]]], ['금속공사', '몰딩 외 마감 설치작업', [[11, 15]]],
    ['도장공사', '벽,천정 퍼티 및 샌딩작업', [[18, 26]]], ['도장공사', '벽, 천정 도장 마감작업', [[25, 28]]],
    ['유리공사', '강화유리 설치', [[29, 30]]], ['유리공사', '백페인트글라스 설치', [[29, 30]]], ['유리공사', '마감코킹 작업', [[31, 31]]],
    ['창호공사', '강화도어 힌지 설치작업', [[17, 19]]], ['창호공사', '강화도어 설치작업', [[29, 31]]], ['창호공사', '목문 설치 작업', [[22, 23]]],
    ['수장공사', '인테리어필름, 타일 마감', [[28, 31]]], ['수장공사', '바닥 마감 공사', [[28, 30]]], ['수장공사', '블라인드,커튼 설치', [[31, 32]]],
    ['사인공사', '사인물 설치', [[32, 32]]],
    ['설비공사', '위생 설비 공사', [[8, 14], [31, 32]]], ['설비공사', '소방 설비 공사', [[12, 17], [31, 31]]],
    ['전기공사', '전열,전등라인 배선 배관', [[2, 20]]], ['전기공사', '등기구 설치', [[25, 29]]], ['전기공사', '콘센트 외 기구 설치', [[28, 30]]],
    ['가구집기셋팅', '제작가구 셋팅작업', [[31, 32]]], ['가구집기셋팅', '이동가구 셋팅작업', [[32, 33]]],
    ['기타공사', '잔손보기', [[33, 35]]], ['준공청소', '준공 청소', [[34, 35]]],
  ];
const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function zip(files) {
  const parts = [], cen = []; let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const nb = Buffer.from(name), raw = Buffer.from(text), def = zlib.deflateRawSync(raw), c = crc(raw);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(8, 8); h.writeUInt32LE(c, 14); h.writeUInt32LE(def.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(nb.length, 26);
    const ce = Buffer.alloc(46); ce.writeUInt32LE(0x02014b50, 0); ce.writeUInt16LE(20, 4); ce.writeUInt16LE(20, 6); ce.writeUInt16LE(8, 10); ce.writeUInt32LE(c, 16); ce.writeUInt32LE(def.length, 20); ce.writeUInt32LE(raw.length, 24); ce.writeUInt16LE(nb.length, 28); ce.writeUInt32LE(off, 42);
    parts.push(h, nb, def); cen.push(ce, nb); off += 30 + nb.length + def.length;
  }
  const cb = Buffer.concat(cen), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(cen.length / 2, 8); e.writeUInt16LE(cen.length / 2, 10); e.writeUInt32LE(cb.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cb, e]);
}
const L = (n) => { let s = ''; while (n > 0) { s = String.fromCharCode(65 + ((n - 1) % 26)) + s; n = Math.floor((n - 1) / 26); } return s; };
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
function buildXlsx(start, days = 45) {
  const D = (i) => new Date(new Date(start + 'T00:00:00Z').getTime() + i * 864e5);
  const c = (r, col, v, s) => (v === '' ? `<c r="${L(col)}${r}" s="${s || 0}"/>` : typeof v === 'number' ? `<c r="${L(col)}${r}" s="${s || 0}"><v>${v}</v></c>` : `<c r="${L(col)}${r}" s="${s || 0}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`);
  const rows = [];
  rows.push(`<row r="1">${c(1, 1, 'INTERIOR PROGRESS SCHEDULE')}</row>`);
  const mo = []; for (let i = 0; i < days; i++) { const d = D(i); if (i === 0 || d.getUTCDate() === 1) mo.push([3 + i, d.getUTCMonth() + 1]); }
  rows.push(`<row r="3">${c(3, 1, '공 종')}${c(3, 2, '공종 상세')}${mo.map(([col, m]) => c(3, col, m + '월')).join('')}</row>`);
  rows.push(`<row r="4">${Array.from({ length: days }, (_, i) => c(4, 3 + i, D(i).getUTCDate())).join('')}</row>`);
  rows.push(`<row r="5">${Array.from({ length: days }, (_, i) => c(5, 3 + i, '일월화수목금토'[D(i).getUTCDay()])).join('')}</row>`);
  const merges = []; let r = 6, lastCat = '', catStart = 6;
  STD.forEach(([cat, name, rg], idx) => {
    if (cat !== lastCat) { if (lastCat && r - 1 > catStart) merges.push(`A${catStart}:A${r - 1}`); catStart = r; }
    const on = new Set(); rg.forEach(([a, b]) => { for (let n = a; n <= b; n++) on.add(n - 1); });
    let cells = (cat !== lastCat ? c(r, 1, cat) : c(r, 1, '')) + c(r, 2, name);
    for (let i = 0; i < days; i++) { const wk = D(i).getUTCDay(); cells += c(r, 3 + i, '', on.has(i) ? 1 : wk === 0 || wk === 6 ? 2 : 0); }
    rows.push(`<row r="${r}">${cells}</row>`); lastCat = cat; r++;
  });
  if (r - 1 > catStart) merges.push(`A${catStart}:A${r - 1}`);
  rows.push(`<row r="${r}">${c(r, 1, '비 고')}${c(r, 3, '※ 자재수급 및 현장 조건에 따라 일정의 변화가 있을 수 있습니다.')}</row>`);
  const sheet = `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.join('')}</sheetData><mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells></worksheet>`;
  const styles = `<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFA6A6A6"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFBE5E5"/></patternFill></fill></fills><cellXfs count="3"><xf fillId="0"/><xf fillId="2"/><xf fillId="3"/></cellXfs></styleSheet>`;
  return zip({
    '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>',
    'xl/workbook.xml': '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="공정표" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/styles.xml': styles,
    'xl/worksheets/sheet1.xml': sheet,
  });
}
module.exports = { buildXlsx, STD };
