// 자동 점검 보고서 만들기: node tools/qa-report.mjs <결과 폴더>
// results.tsv(시험별 결과)와 logs/ 를 읽어 쉬운 말 report.md 를 쓴다. 이슈 제목(title.txt)과 전체 결과(status.txt: ok/fail)도 같이 남긴다.
// 회사 정보는 쓰지 않는다 (시험은 가짜 이름·가짜 글만 쓴다).
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.resolve(process.argv[2] || 'qa-out');
const NAMES = {
  check: ['올리기 전 검사', '글자 오류, 비밀 값, 버전·릴리즈 노트가 맞는지'],
  'sw-click': ['알림을 눌렀을 때 (알림 담당 프로그램)', '열린 창을 그 글로 옮기는지, 일부 단계가 멈춰도 이동하는지'],
  rules: ['Firebase 규칙', '누가 읽고 쓸 수 있는지'],
  'e2e-auth': ['로그인·회원 관리', ''],
  'e2e-calendar': ['캘린더 일정 추가·수정', '30분 단위 시간, 저장, 다른 회원 화면'],
  'e2e-notify': ['알림 설정 화면', ''],
  'e2e-notify-click': ['알림을 누르면 그 글로 열리는지', '홈이 아니라 그 글·일정으로 가는지'],
  'e2e-band': ['Band 게시판', ''],
  'e2e-anon': ['익명게시판', ''],
  'e2e-bandfile': ['Band 엑셀 파일 첨부', ''],
  'e2e-folder': ['Band 현장 사진 앨범', ''],
  'e2e-photo': ['Band 사진 올리기·보기', ''],
  'e2e-react': ['반응 이모티콘', ''],
  'e2e-request': ['업데이트 요청 게시판', ''],
  'e2e-unread': ['안 읽은 새 글 창', ''],
  'e2e-site': ['Site 공정표', ''],
  'e2e-gcal': ['구글 캘린더 수정', ''],
  'e2e-todo': ['TO DO LIST', ''],
  'e2e-memo': ['주간 스케줄 메모', ''],
  'e2e-mobile': ['휴대폰 화면', ''],
  'e2e-phone': ['아이폰·안드로이드 흉내 점검', ''],
  'e2e-print': ['인쇄 (A4 가로 한 장)', ''],
  ops: ['위클리 줄 옮기기', ''],
  push: ['알림 보내기 서버', ''],
  calwatch: ['사이트 밖에서 등록한 일정 알림', ''],
  agent: ['AI 비서 연결', ''],
  anon: ['익명게시판 삭제 서버', ''],
  drive: ['사진 보관 서버', ''],
};
const label = (id) => (NAMES[id] ? NAMES[id][0] : id);

const rows = fs.existsSync(path.join(OUT, 'results.tsv'))
  ? fs.readFileSync(path.join(OUT, 'results.tsv'), 'utf8').split('\n').filter(Boolean).map((l) => { const [id, st, ok, bad, sec] = l.split('\t'); return { id, st, ok: +ok, bad: +bad, sec: +sec }; })
  : [];
const read = (id) => { try { return fs.readFileSync(path.join(OUT, 'logs', id + '.log'), 'utf8'); } catch { return ''; } };
const bads = rows.filter((r) => r.st !== '통과');
const okAll = rows.length > 0 && bads.length === 0;

// 한국 시간 날짜
const now = new Date();
const kst = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' }).formatToParts(now).reduce((o, p) => ({ ...o, [p.type]: p.value }), {});
const ymd = `${kst.year}-${kst.month}-${kst.day}`;
const startedAt = Number(fs.existsSync(path.join(OUT, 'started')) ? fs.readFileSync(path.join(OUT, 'started'), 'utf8') : 0);
const finishedAt = Number(fs.existsSync(path.join(OUT, 'finished')) ? fs.readFileSync(path.join(OUT, 'finished'), 'utf8') : 0);
const mins = startedAt && finishedAt ? Math.max(1, Math.round((finishedAt - startedAt) / 60)) : null;
const total = rows.reduce((a, r) => a + r.ok, 0);

const L = [];
L.push(`# 자동 점검 보고서 — ${ymd} (${kst.weekday})`, '');
if (!rows.length) {
  L.push('**❌ 점검 결과가 없어요.** 점검 프로그램이 시작도 못 했을 수 있어요. 아래 "자세한 기록" 링크를 열어 보세요.', '');
} else if (okAll) {
  L.push(`**✅ 모두 정상이에요.** 시험 ${rows.length}가지, 확인 항목 ${total}개가 전부 통과했어요.${mins ? ` (걸린 시간 약 ${mins}분)` : ''}`, '');
} else {
  L.push(`**❌ 확인이 필요한 시험이 ${bads.length}개 있어요.** (전체 ${rows.length}가지 중)${mins ? ` 걸린 시간 약 ${mins}분.` : ''}`, '');
  for (const r of bads) L.push(`- ${label(r.id)} — ${r.st === '멈춤' ? '시간 안에 끝나지 않았어요' : r.bad > 0 ? `확인 항목 ${r.bad}개가 안 맞았어요` : '시험이 오류로 끝났어요'}`);
  L.push('');
  L.push('## 무엇이 안 맞았나', '');
  for (const r of bads) {
    L.push(`### ${label(r.id)} (\`${r.id}\`)`);
    const log = read(r.id);
    const fails = log.split('\n').filter((l) => l.startsWith('✗')).slice(0, 8);
    if (fails.length) for (const f of fails) L.push(`- ${f.replace(/^✗\s*/, '')}`);
    else if (r.st === '멈춤') L.push('- 정해진 시간 안에 끝나지 않았어요. 화면이 멈췄거나 시험 도구가 느렸을 수 있어요.');
    else {
      const clean = (t) => t.replace(/\x1b\[[0-9;]*m/g, '').replace(/\[\d+m/g, '');
      const lines = log.split('\n').map((l) => clean(l).trim()).filter((l) => l && !/EAFNOSUPPORT|MOTD|MetadataLookup|agent-proxy|trace-warnings|^\^+$/.test(l));
      // 오류 메시지가 있는 줄을 먼저(앞뒤 1줄 포함), 없으면 마지막 줄들
      const hit = lines.findIndex((l) => /Error|오류|시험 중단|Timeout|ENOENT|expect|⚠|실패/.test(l));
      const pick = hit >= 0 ? lines.slice(Math.max(0, hit - 1), hit + 7) : lines.slice(-6);
      L.push('- 시험이 오류로 끝났어요. 오류 내용:'); for (const t of pick) L.push(`  - \`${t.slice(0, 170).replace(/`/g, "'")}\``);
    }
    L.push('');
  }
}
if (rows.length) {
  L.push('## 한눈에 보기', '', '| 점검한 것 | 결과 | 통과 | 안 맞음 |', '|---|---|---|---|');
  for (const r of rows) L.push(`| ${label(r.id)} | ${r.st === '통과' ? '✅' : '❌ ' + r.st} | ${r.ok || '-'} | ${r.bad || '-'} |`);
  L.push('');
}
L.push('## 이 점검이 보지 못하는 것', '',
  '- 진짜 폰으로 오는 알림 (알림을 누르는 동작은 가짜로 흉내 내서 확인해요)',
  '- 진짜 회사 데이터와 진짜 로그인 (시험용 가짜 이름·글·연습용 Firebase 만 써요)',
  '- 폰 기종마다 다른 동작 (아이폰 홈 화면 앱 등)', '');
const repo = process.env.GITHUB_REPOSITORY, run = process.env.GITHUB_RUN_ID, srv = process.env.GITHUB_SERVER_URL || 'https://github.com';
if (repo && run) L.push(`자세한 기록과 화면 스크린샷: [점검 실행 기록](${srv}/${repo}/actions/runs/${run}) → 맨 아래 Artifacts → \`qa-result\``, '');

fs.writeFileSync(path.join(OUT, 'report.md'), L.join('\n'));
fs.writeFileSync(path.join(OUT, 'status.txt'), okAll ? 'ok' : 'fail');
fs.writeFileSync(path.join(OUT, 'title.txt'), `자동 점검 ${ymd} ${okAll ? '✅ 정상' : '❌ 확인 필요'}`);
console.log(`보고서 ${okAll ? '정상' : '확인 필요'}: ${rows.length}가지 시험, 안 맞음 ${bads.length}`);
