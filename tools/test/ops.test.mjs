// 위클리 줄 옮기기(moveProj): 구분 안에서 바꾸기, 구분 넘어가기, 되돌리기. node tools/test/ops.test.mjs
import { createRequire } from 'module';
const { applyOp } = createRequire(import.meta.url)('../../public/ops.js');
let fails = 0; const log = (ok, m) => { if (!ok) fails++; console.log((ok ? '✓ ' : '✗ ') + m); };
const db = { groups: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], projects: [['1', 'a'], ['3', 'b'], ['2', 'a'], ['4', 'b']].map(([id, groupId]) => ({ id, groupId })), cells: { '3|2026-01-01': { t: '착공' } } };
const view = () => db.groups.map((g) => db.projects.filter((p) => p.groupId === g.id).map((p) => p.id).join('')).join('/');
const move = (id, dir) => applyOp(db, { k: 'moveProj', id, dir });
move('3', -1); log(view() === '123/4/', '아래 구분 맨 위에서 ▲ → 윗 구분 맨 아래');
log(db.cells['3|2026-01-01'].t === '착공', '일정 칸은 그대로');
move('3', 1); log(view() === '12/34/', '되돌리기(▼) → 원래 자리');
move('2', -1); log(view() === '21/34/', '구분 안에서는 자리만 바꿈');
move('4', 1); log(view() === '21/3/4', '빈 구분으로도 넘어감');
log(move('2', -1) === false && move('4', 1) === false, '맨 위·맨 아래 끝에서는 아무 일 없음');
console.log(fails ? `\n실패 ${fails}개` : '\n모두 통과'); process.exit(fails ? 1 : 0);
