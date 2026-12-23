# SPACEBASE 워크스페이스 — 작업 규칙

회사 주간 스케줄 + 홈 + 캘린더 + Band(게시판) + Site(공정표) 사내 웹사이트 (https://bbaekdi.github.io/spacebase-schedule/) 와 같은 화면의 데스크톱 앱.
- **프로그램 구조, 사용 기술, 결정한 내용은 `README.md`** 에 있다. 작업 전에 먼저 읽는다.
- **할 일과 계획 일정표는 `Doc/`** 에 있다 (`Doc/README.md` 참고).
- **바뀐 내용 기록은 `RELEASE-NOTES.md`** 에 있다.

## 일하는 순서 (계획형, MBTI J 처럼)
계획 → 확인 → 개발 → 검토 → 기록 → 배포 → 안내. 순서를 건너뛰지 않는다.
1. **기획서 먼저**: 개발 전에 `Doc/기획서-양식.md` 를 복사해 `Doc/Todo/할일이름.md` 에 기획서(목적, 범위, 화면, 바꿀 파일, 조심할 점, 확인 기준, 단계별 일정표)를 쓴다.
2. **사용자 확인**: 기획서를 짧게 요약해 보여 주고, 정할 것은 객관식으로 묻는다. 확인을 받은 뒤 개발을 시작한다.
3. **진행 표시**: 시작하면 파일을 `Doc/Doing/` 으로 옮기고, 단계가 끝날 때마다 체크(`- [x]`)와 진행 기록을 남긴다. 계획이 바뀌면 일정표부터 고친다.
4. **배포 전 검토**: 아래 "배포 전 검토"를 모두 통과해야 올린다.
5. **기록**: `RELEASE-NOTES.md` 맨 위에 적는다.
6. **마무리**: 배포 후 파일을 `Doc/Done/YYYY-MM-DD-할일이름.md` 로 옮기고, 사용자에게 결과를 짧게 + 스크린샷으로 알린다.
- 예외: 글자 하나 고치기 같은 아주 작은 수정은 기획서 없이 해도 되지만, 검토·릴리즈 노트는 똑같이 한다.
- 하다가 기획서에 없던 일을 발견하면 바로 하지 말고 `Doc/Todo/` 에 새 파일로 적어 둔다.

## 코드 작업은 포니테일로 (사용자 지시 2026-12-23)
- 코드를 쓰거나 고치기 전에 **항상 `ponytail` 스킬을 켠다** (`.claude/skills/ponytail`). 할 일을 다 해내는 가장 작은 변경, 읽기 쉬운 짧은 답.
- 그래도 위의 일하는 순서와 아래 검토·시험·릴리즈 노트는 빼지 않는다.

## 배포 전 검토 (올리기 전에 꼭)
1. `bash tools/check.sh` 통과 — JS 문법 오류, 비밀 값·회사 정보 의심 문자열, 버전과 릴리즈 노트가 맞는지.
2. `git diff` 를 처음부터 끝까지 다시 읽는다 — 의도하지 않은 변경, 회사 정보, 디버그용 코드가 없는지.
3. 화면을 바꿨으면 실제로 띄워서(`npm start` 또는 Playwright) 확인하고 스크린샷을 찍는다. 콘솔 오류가 없는지 본다.
4. 주간 스케줄 화면을 바꿨으면 웹(Firebase 에뮬레이터)과 데스크톱 방식(file:) 둘 다 확인한다.
5. 인쇄·레이아웃을 바꿨으면 PDF 로 뽑아 A4 가로 한 장, 선 굵기를 확인한다.
6. 데이터 저장 방식을 바꿨으면 에뮬레이터에서 기존 데이터가 지워지지 않는지, migrate 가 되는지 확인한다.
   - Firebase 규칙(`firebase/database.rules.json`)을 바꿨으면 `bash tools/test-rules.sh` 통과 + 막혀야 할 것/돼야 할 것 시험을 `firebase/rules.test.mjs` 에 추가한다.
   - 로그인·회원 화면을 바꿨으면 `tools/test/e2e-auth.cjs`, Band 를 바꿨으면 `tools/test/e2e-band.cjs`, Site 를 바꿨으면 `tools/test/e2e-site.cjs`, 구글 캘린더 수정은 `tools/test/e2e-gcal.cjs` 화면 시험을 돌린다. 알림(`worker/push.js`)을 바꿨으면 `tools/test/push.test.mjs`.
7. (선택) 한 번에 다 확인하려면 `bash tools/qa-run.sh 폴더` — 전체 시험(아이폰·안드로이드 흉내 `e2e-phone.cjs` 포함) + 쉬운 말 보고서. 매일 아침(07:00) `qa-daily.yml` 이 같은 걸 돌려 GitHub 이슈(`qa` 라벨)로 남긴다.
   - 새 화면 시험(`tools/test/e2e-*.cjs`)이나 서버 시험(`*.test.mjs`)을 만들면 `tools/qa-inner.sh` 목록과 `tools/qa-report.mjs` 이름표에도 넣는다. 화면이 바뀌어 시험의 기대값이 낡으면 시험을 고친다 (시험을 빼서 초록으로 만들지 않는다).
   - 알림 누르기(`public/sw.js` 의 `openFromNotification`, `public/pwa.js`)를 바꾸면 `node tools/test/sw-click.test.mjs` + `e2e-notify-click.cjs`.
8. 푸시 후 GitHub Actions(pages / release / worker 등)가 성공했는지 `gh api repos/bbaekdi/spacebase-schedule/actions/runs` 로 확인하고, 실패하면 바로 고친다.
- 검토에서 문제가 나오면 고친 뒤 처음부터 다시 검토한다. 통과하지 못한 채 올리지 않는다.

## 버전·릴리즈 노트
- 앱 버전(`package.json` 의 `version`)을 올리는 경우: 주간 스케줄 화면(`public/app.*`, `public/index.html`, `public/ops.js`, `public/holidays.js`, `public/default-data.js`), `server.js`, `desktop/` 등 데스크톱 앱에도 들어가는 변경. 끝자리를 1 올린다 (1.0.42 → 1.0.43).
- 웹사이트만 바뀌면 버전은 그대로 두고 릴리즈 노트에 `## 웹 — 날짜` 로 적는다.
- **사용자 지시(2026-12-22): 업데이트는 항상 앱과 웹에 같은 내용으로 함께 반영한다.** `public/` 의 화면 파일(캘린더·홈 등 포함)은 앱에도 들어가므로, 사용자가 보는 화면 변경은 웹만 따로 두지 말고 버전을 올려 앱까지 같이 낸다. 앱에 안 들어가는 것(`worker/`, `firebase/`, `tools/`, `Doc/` 등)만 `## 웹` 으로 적는다.
- 버전을 올릴 때 `public/app.js` 의 `APP_VER` 도 같은 값으로 고친다 (화면 위쪽에 작게 보임, `tools/check.sh` 가 맞는지 확인).
- 사용자가 눈으로 보는 새 기능·바뀐 점이면 `public/updates.js` 맨 위에도 안내를 한 개 추가한다 (쉬운 말, 새 `id`). 홈 화면을 열면 한 번 뜨는 "업데이트 안내" 팝업의 내용이다.
- `RELEASE-NOTES.md` 는 최신이 위, 쉬운 말로 한두 줄, 회사 정보는 쓰지 않는다.
- 사용자에게 알릴 때도 릴리즈 노트와 같은 말로: 무엇이 바뀌었나 + 버전 + "업데이트 후 Ctrl+F5".

## 소통
- 사용자는 개발자가 아니고 전문 용어를 잘 모른다. **초등학생~중학생도 알아들을 수 있게** 설명한다.
  - 전문 용어는 쓰지 않는다. 꼭 써야 하면 바로 옆에 쉬운 말로 풀어 쓴다. 예: "푸시(GitHub 에 올리기)", "배포(사이트에 반영)", "저장소(코드 보관함)", "Secret(GitHub 의 비밀 금고)".
  - 어려운 건 생활 속 비유로 설명한다. 예: "백업 = 사진을 다른 앨범에 한 장 더 복사해 두기".
  - 문장은 짧게, 한 번에 하나씩. 순서가 있으면 1, 2, 3 번호를 붙인다.
  - 코드·파일 이름·명령어는 꼭 필요할 때만 보여 주고, 그게 무엇인지 한 줄로 설명한다.
  - 눌러야 할 화면은 링크를 붙이고, 어떤 버튼을 누르는지 이름 그대로 적는다.
- 사용자가 원하는 설명 방식: **결과만 짧게 + 스크린샷**. (무엇이 바뀌었는지 + 버전 + "업데이트 후 Ctrl+F5")
- 질문할 일이 있으면 객관식으로 묻고, 답을 받으면 한 번에 작업한다.
- 작은 수정은 PR 을 만든 뒤 **머지까지** 해 준다 (머지가 막히면 직접 풀어서 끝낸다). 결과는 쉬운 말로 짧게.
- 사용자의 직함·역할을 짐작해서 부르지 않는다.

## 보안 (가장 중요)
- 이 저장소는 **공개(public)** 다. 실제 스케줄 데이터, 직원 이름, 프로젝트명, 공지 내용, 밴드 구독(iCal) 주소, 밴드 번호, 비밀번호·토큰은 **절대 커밋하지 않는다**. `seed-data.json` 은 빈 양식만. `Doc/` 에도 회사 정보는 쓰지 않는다.
- 비밀 값은 GitHub Secrets 에만 둔다. 사용자가 Secret 화면(Settings → Secrets and variables → Actions)에 직접 넣게 하고, 채팅에 붙여넣지 말라고 안내한다. 새 밴드 주소 같은 것도 Secret 으로 받아 `pages.yml` 이 빌드할 때 넣는다.
  (`public/firebase-config.js` 의 Firebase 웹 설정은 원래 공개용이라 예외.)
- 회사 비밀번호를 대신 입력하거나, 사용자 계정의 OAuth 동의·로그인을 대신 누르지 않는다.
- 구글·네이버웍스 토큰은 암호화해서 각자 브라우저 localStorage 에만 둔다. Firebase·서버에 개인 정보를 올리지 않는다 (개인 일정은 본인 화면에만).
  - 예외(사용자 허락, 2026-12-17): AI 비서 브리핑용 "내 할 일 복사본" `todos/<uid>` 에 할 일 제목·날짜·완료 여부만 올린다. 구글 열쇠·메모·이메일은 안 올리고, 본인만 쓰고 서버만 읽는다(`firebase/database.rules.json`). 이 밖의 개인 정보는 그대로 금지.
- 사용자 허락 없이 새 계정·저장소·외부 서비스를 만들거나 연결하지 않는다.

## 권한 규칙 (바꿀 때 화면 + Firebase 규칙 둘 다)
- 관리자: 회원 승인·초대, 모든 글·일정 삭제, 업데이트 요청 처리 상태 변경.
- 일정·글 삭제는 쓴 사람 본인 + 관리자만. 밴드(iCal) 일정은 못 지움.
- Site 공정표 고치기: 관리자 + 공무팀·시공팀 + 그 현장 소장 + 직접 등록 현장 만든 사람.
- 알림(`worker/push.js`)은 사람마다 설정(`push/prefs/<uid>`)을 확인하고 보낸다. 새 알림 종류를 만들면 설정 화면(`public/notify.html`)에도 넣는다.

## 데이터를 망가뜨리지 않기
- 실사용 데이터는 Firebase Realtime Database 에 있고, 여러 직원이 동시에 쓴다.
- 데이터를 통째로 덮어쓰지 말고 **바뀐 키만** 저장한다 (메모는 `memo/<k>` 별로). 예전에 통째 저장 때문에 공지가 사라졌다.
- 값이 그대로면 저장하지 않는다 (`_orig`, `_dirty` 규칙 유지).
- 데이터 구조를 바꿀 때는 기존 데이터를 옮기는 코드(migrate)를 함께 넣는다.
- 테스트는 실제 Firebase 가 아니라 **RTDB 에뮬레이터**나 테스트용 데이터로 한다 (컨테이너에서는 실제 Firebase 에 못 붙는다).

## 화면·인쇄 규칙
- 디자인은 밝은 V5 톤만 쓴다 (다크 모드 없음, 바탕 #f3f5f8, 노랑 #f6bf26, 각진 검은 테두리 버튼, Noto Sans KR). 새 화면도 `public/theme.css` 를 따른다. 인쇄 레이아웃(주간 스케줄 A4, Site 공정표 A3/A4)은 바꾸지 않는다.
- 화면 모양은 회사 엑셀 양식을 따른다. 인쇄는 **A4 가로 한 장**에 들어가야 한다.
- 인쇄 검은 선은 안쪽 회색 선보다 얇으면 안 된다.
- 인쇄·레이아웃을 바꾸면 PDF로 뽑아 한 장에 들어가는지, 선이 보이는지 확인한다.
- 화면을 바꾸면 스크린샷으로 보여 준다.

## 이 환경에서 일하는 요령 (배운 것)
- 클라우드 작업 환경이라 GitHub 는 `gh api` (REST)로만 쓴다. `gh pr create` / `gh pr merge` 같은 편한 명령은 막혀 있다. PR 만들기: `gh api -X POST repos/bbaekdi/spacebase-schedule/pulls -f title=… -f head=<가지> -f base=main -f body=…`, 머지: `gh api -X PUT repos/bbaekdi/spacebase-schedule/pulls/<번호>/merge -f merge_method=squash`. 머지 뒤 개발 가지는 `git checkout -B <가지> origin/main` 로 main 과 맞춘다.
- 배포가 끝나기를 기다릴 때는 `sleep` 를 길게 쓰지 말고 감시(Monitor)로 `gh api repos/…/actions/runs` 를 확인한다. 푸시 뒤 pages / worker / release / firebase-rules 가 모두 성공인지 본다.
- 시험은 에뮬레이터로: `/tmp/sb-rules-test` 같은 곳에 `firebase-tools` 를 깔아 `firebase emulators:exec --config firebase/firebase.json --only auth,database --project spacebase-schedule "<명령>"` 안에서 `tools/test/*.mjs` / `e2e-*.cjs`(Playwright) 를 돌린다. 규칙은 `bash tools/test-rules.sh`.
- 서버(`sbe-band.smbaek-1c4.workers.dev`)를 직접 부르려면 환경의 허용 주소에 들어 있어야 한다. 열쇠 값은 로그·채팅에 찍지 않는다 (열쇠 점검 단계는 HTTP 코드만 남긴다).
- 사용자가 "해줘"라고 한 작은 일은 계획·확인을 짧게 하고 끝까지(PR·머지·배포 확인) 한다. 정할 것이 있으면 객관식. 새 외부 서비스·규칙 풀기·개인 정보 서버 저장은 반드시 먼저 허락을 받는다.
- 스크린샷은 Playwright 로 직접 찍어 `SendUserFile` 로 보여 준다 (시험용 이름·글임을 밝힌다).
- 앱 버전은 웹만 바뀐 일에는 올리지 않는다. 서버·MCP·규칙을 바꿔도 `RELEASE-NOTES.md` 에 `## 웹 — 날짜` 로 적는다.

## 작업 방식·배포
- 작은 수정도 **PR 을 만들어 머지까지** 한다 (위 "소통"). 다른 작업이 합쳐지기도 하니 올리기 전에 `git pull --rebase origin main`.
- main 에 푸시하면 `pages.yml` 이 사이트를 배포한다. `pages.yml` 은 build/deploy 두 작업으로 나눠 둔다 (합치면 배포 실패).
- `worker/**` 를 바꾸면 `band-worker.yml` / `mail-worker.yml` 이 Cloudflare 에 배포한다. `mcp/**`(AI 비서 커넥터)는 `mcp-worker.yml`, `firebase/**` 는 `firebase-rules.yml`(시험 통과 후 규칙 반영).
- Secret 만 바꿨을 때는 `gh api -X POST repos/bbaekdi/spacebase-schedule/actions/workflows/pages.yml/dispatches -f ref=main` 으로 사이트를 다시 배포한다.
- 버전을 올려 main 에 푸시하면 `release.yml` 이 Release `vX.Y.Z` 를 만들고 앱이 자동 업데이트한다 (위 "버전·릴리즈 노트").
- 커밋 메시지는 영어 한 줄 요약 + 필요하면 설명. 회사 정보·비밀 값은 쓰지 않는다.
- 주간 스케줄 화면은 웹(Firebase)과 데스크톱 앱(file:)에서 같이 쓰인다. 한쪽만 깨지지 않게 둘 다 생각한다.
- makensis 는 `-INPUTCHARSET UTF8` 를 빼지 않는다 (바로가기 이름 깨짐).
- 설치 파일을 사람에게 직접 줄 때는 **zip** 으로 (.exe 다운로드는 막힌다).
- `.claude/`(작업 도우미 스킬·에이전트)는 외부에서 가져온 것이라 `tools/check.sh` 가 훑지 않는다.
- 화면은 vanilla JS + HTML/CSS (빌드 도구 없음). 리눅스에서 데스크톱 빌드할 때 wine 은 필요 없다.
