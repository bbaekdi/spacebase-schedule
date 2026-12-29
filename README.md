# SPACEBASE 워크스페이스 (주간 스케줄 + 홈 + 캘린더)

> 2026-12-23 정리. 앱 버전은 `package.json`, 바뀐 내용은 `RELEASE-NOTES.md` 맨 위. 작업 규칙은 `CLAUDE.md`, 할 일과 계획은 `Doc/` 에 있다.

회사(SPACEBASE)가 매주 엑셀로 관리하던 **주간 스케줄표**를 대체하는 사내 프로그램으로 시작해,
지금은 홈·회사 캘린더·할 일까지 있는 **워크스페이스**(네이버웍스 같은 모양)가 되었다.
PC, 태블릿, 휴대폰에서 같은 주소로 쓰고, 여러 직원이 동시에 고치며 다른 사람이 선택한 칸이 이름표와 함께 보인다.

- 사이트: https://bbaekdi.github.io/spacebase-schedule/ (GitHub Pages + Firebase, 켜 둘 회사 PC 필요 없음)
  - 홈 `/` (`public/portal.html`), 주간 스케줄 `schedule.html` (원본 `public/index.html`), 캘린더 `calendar.html`
  - 팀원용 안내서 `guide.html`, 개인정보 처리방침 `privacy.html`
- 로그인: 지금은 **회사 비밀번호 + 이름** (localStorage `sb_cred` 에 기억).
  - 새 방식(시험 중): **구글 로그인 + 관리자가 받아 준 사람만** (`public/auth.js`, 회원 관리 `members.html`). 전 직원 초대 뒤 `auth.js` 의 `SB_GOOGLE_AUTH = true` 로 켠다. 시험은 주소 뒤 `?login=google` (끄기 `?login=password`), 초대 링크 `?invite=코드` 로 열면 자동으로 켜짐.
  - 데스크톱 앱(file:)은 계속 회사 비밀번호 (나중에 안 쓸 예정).
- 직원들은 웹사이트(PC·태블릿·휴대폰)로 쓰는 쪽으로 옮겨 가는 중이고, 데스크톱 앱(주간 스케줄)도 계속 동작한다 (`Doc/Todo`).
- 별도 프로그램: 회사 공유 폴더에 있던 데스크톱 앱 **"회사 밴드 캘린더"**(다른 사람이 만든 것, 코드는 이 저장소에 없음)를 아직 쓰고 있다. 그 기능(밴드 게시글 수집, 사진 글자 인식 등)을 웹으로 옮기는 것이 할 일에 있다.

## 0-1. Claude 계정을 옮길 때 (2026-12-21)
이 저장소(`CLAUDE.md` 작업 규칙 + 이 README + `Doc/`)에 규칙과 결정이 다 들어 있어서, 새 계정의 Claude 는 저장소만 열면 이어서 일할 수 있다. 계정에 묶여 있어 **저장소와 같이 안 따라오는 것**은 새 계정에서 다시 해 준다.
1. **GitHub 연결**: 새 Claude 계정에서 GitHub 를 연결하고 이 저장소(`bbaekdi/spacebase-schedule`)를 쓰게 한다. 작업은 `claude/…` 가지에서 하고 PR 을 만들어 머지한다. (이 환경에서는 `gh pr` 같은 편한 명령이 막혀 있어 `gh api` 로 PR 만들기·머지를 한다.)
2. **클라우드 환경**: 새 계정의 환경에서 바깥으로 나가는 주소(네트워크 허용)에 사이트 서버 `sbe-band.smbaek-1c4.workers.dev` 를 넣어야 서버를 직접 불러 시험할 수 있다.
3. **개인 선호**: Claude 설정의 "내 선호"에는 `내가 질문하면 객관식으로 물어보고 작업` 을 다시 적는다 (`CLAUDE.md` 에도 같은 규칙이 있다). 설정 → 내 Claude → 지침.
4. **연결(커넥터)·플러그인**: 계정마다 따로다. 쓰던 것: 구글 캘린더·드라이브·Gmail, 네이버웍스(MCP). 말투 줄이기(caveman) 같은 스킬은 선택 사항이라 필요하면 다시 설치.
5. **GitHub Secrets·Cloudflare 는 그대로**: 비밀 값(열쇠·토큰)은 GitHub 의 Secret 화면(Settings → Secrets and variables → Actions)에 있고 계정을 옮겨도 남아 있다. 새 Claude 에게 값을 붙여넣지 않는다. 이름만 `## 4` 에 있다.
6. **AI 비서(클로드 듀엣) 연결**: 스베 MCP(`mcp/`, 배포 `mcp-worker.yml`)는 서버에 이미 떠 있어서 계정과 상관없다. 새로 연결할 때는 승인 화면에서 이름을 사이트 회원 이름과 똑같이 적는다.
7. **데스크톱 "회사 밴드 캘린더" 프로그램**은 다른 사람이 만든 것이라 코드가 없다. 서버 쪽 `worker/calwatch.js` 가 그 일정의 알림을 대신 보낸다.
8. **옮긴 뒤 먼저 할 일**: ① `CLAUDE.md` 와 이 README 읽기 ② `bash tools/check.sh` 로 상태 확인 ③ `Doc/Todo/` 의 남은 일 보기.

## 0-2. 최근 만든 것 (2026-12-14 이후, 자세한 건 `## 3` 과 `RELEASE-NOTES.md`)
- **일정 시간 30분 단위**, 목록은 `09:00` 처럼 24시간 숫자만 (1.0.87~1.0.88).
- **알림 누르면 그 글로 열기 고침** (1.0.89): `public/sw.js`·`public/pwa.js`. 진짜 폰에서는 시험 못 함.
- **매일 아침 자동 점검**: `qa-daily.yml` (한국 시간 매일 07:00) → GitHub 이슈 `qa` 라벨. 정상이면 닫아 두고, 문제가 있으면 열어 둠.
- **작업 도우미**: `.claude/skills`(58개), `.claude/agents`(4개). 외부 공개 저장소에서 가져온 것.
- **외부 AI 비서**: 서버 길 `worker/agent.js`(헤더 열쇠, 읽기·쓰기 열쇠 따로)와 스베 MCP(`mcp/`: `list_events`, `list_sites`, `list_todos`, `create_event`, `create_notice`, `create_as_post`, `create_project_post`). 글·일정을 AI 가 등록하고 알림도 간다. 삭제는 없다.
- **일정 알림**: 데스크톱 프로그램 등 사이트 밖에서 올린 일정도 서버 감시기(`worker/calwatch.js`, 1분마다)가 알림을 보낸다. 글·일정을 한 기기에서 읽으면 같은 계정의 다른 기기 알림도 지운다(`/push/clear`).
- **담당자 칸**(캘린더 일정), **반응 스티커 3개**(`public/reactions/`), **내 할 일 복사본**(AI 비서 브리핑용, 사용자 허락한 예외).
- 취소한 것: 네이버웍스 연차 자동 등록(관리자 앱 등록이 필요해서 하지 않기로 함).

## 0. 새 Claude Code 세션이 먼저 알아야 할 것 (2026-12-14)
채팅(Claude 웹 프로젝트)에서 하던 작업을 Claude Code 세션으로 이어받을 때 보는 요약이다. 자세한 규칙은 `CLAUDE.md`.
- **저장소는 공개**다. 회사 데이터·직원 이름·밴드 주소/번호·비밀 값은 절대 커밋하지 않는다 (비밀은 GitHub Secrets 에만).
- **메뉴**: Home / Weekly Schedule / Calendar / Band(회사 게시판) / Site(현장 공정표). 알림 설정은 홈 위쪽 톱니 아이콘(`notify.html`).
- **권한 규칙**
  - 관리자(`ws/admins`): 회원 승인·초대(`members.html`), 모든 글·일정 삭제, 업데이트 요청 처리 상태 변경.
  - 일정·글 삭제: 쓴 사람 본인 + 관리자만 (캘린더 일정, 밴드 글·프로젝트). 화면에서 버튼을 가리고 Firebase 규칙에서도 막음. 밴드(iCal) 일정은 못 지움. 삭제가 막히면 이유를 알려 줌. 캘린더·홈 일정 창 둘 다 "삭제"·"수정" 버튼.
  - Site 공정표 고치기: 관리자 + 공무팀·시공팀(모든 현장) + 그 현장 소장 + 직접 등록 현장 만든 사람. 나머지는 보기·인쇄만 (화면에서만 막음).
  - 익명게시판은 글쓴이를 저장하지 않음 (아래 Band 설명 참고).
- **알림(푸시)**: `worker/push.js` 가 보냄. 사람마다 설정 `push/prefs/<uid>` (종류별 켜기/끄기, 차단 시간, 일시 정지, 소리·진동), 앱 아이콘 배지, 알림을 누르면 그 글을 바로 열기. 알림음 4개 `public/sounds/` (앱이 열려 있을 때만 울림, 앱이 닫혔을 땐 폰이 정한 소리; 아이폰 진동 끄기는 불가). 시험 `tools/test/push.test.mjs`, `e2e-notify.cjs`.
- **업데이트 안내 팝업**: 눈에 보이는 새 기능이면 `public/updates.js` 맨 위에 항목 추가(새 `id`, 쉬운 말). 홈을 열면 기기마다 한 번 뜸 (`public/whatsnew.js`).
- **디자인**: 모든 화면은 밝은 V5 톤만 (다크 모드 없음). 바탕 #f3f5f8, 글씨 #050403, 노랑 #f6bf26, 각진 검은 테두리 버튼, 글꼴 Noto Sans KR(`public/fonts`, `theme.css`/`theme-weekly.css` 는 화면용만). **인쇄 레이아웃(주간 스케줄 A4, Site 공정표 A3/A4 회사 엑셀 모양)은 바꾸지 않는다.**
- **휴대폰**: 주간 스케줄은 원래 비율 + 날짜칸만 좌우로 밀기(왼쪽 열 고정, 1.0.86), 아이폰은 사파리에서 홈 화면에 추가해야 알림. 캘린더 머리줄은 밴드처럼 한 줄 + 떠 있는 추가 버튼. 홈은 오늘·다가오는 일정이 바로가기 카드 위. 공정표는 휴대폰에서 "PC에서 확인" 안내. 화면 위쪽 작은 `vX.Y.Z` 로 새 화면이 왔는지 확인.
- **배포**: main 에 푸시하면 Pages 자동 배포(`pages.yml`, build/deploy 두 작업 유지), `worker/**` 는 Cloudflare 자동 배포, `firebase/**` 는 시험 통과 후 규칙 자동 반영, 버전을 올리면 `release.yml` 이 설치 파일 Release. 푸시 뒤 `gh run list` 로 성공 확인.
- **버전**: 사용자가 보는 화면 변경(`public/`)은 웹과 앱을 **항상 같이** 냄: `package.json` + `public/app.js` 의 `APP_VER` 를 같이 올림 (`tools/check.sh` 가 확인). 앱에 안 들어가는 것(`worker/`, `firebase/`, `tools/`, `Doc/` 등)만 버전 그대로 + 릴리즈 노트 `## 웹 — 날짜`.
- **테스트**: `bash tools/check.sh`, 규칙 `bash tools/test-rules.sh`, 화면 시험 `tools/test/e2e-*.cjs` (연습용 Firebase 에뮬레이터, 실제 Firebase 는 컨테이너에서 못 붙음). 바꾼 화면에 맞는 것을 돌린다. 전부 한 번에: `bash tools/qa-run.sh 폴더`.
- **사용자(mini) 선호**: 개발자가 아님 → 쉬운 한국어, 결과만 짧게 + 스크린샷 + 버전 + "업데이트 후 Ctrl+F5". 질문은 **객관식**으로 먼저 묻고 한 번에 작업. 작은 수정은 PR 을 만들어 **머지까지** 해 주길 원함(막히면 직접 해결). 비밀번호·OAuth 동의·로그인은 대신 누르지 않음.
- **GitHub 에 없는 것 (채팅 프로젝트 파일 폴더에만 있음, 올리지 않음)**: 팀원용 안내서 `guide/spacebase-guide.html`(회사 화면 캡처 포함), 화면 스크린샷들, 예전 설치 파일 zip(`BandCalendar-Desktop_V4/V5`, `SPACEBASE-Schedule-Setup-1.0.26`), `site-schedules/`·`site-print/` 의 회사 공정표 자료, 밴드 확장 zip(`band-extension/`, 저장소 `extension/` 에서 pages.yml 이 만듦). 저장소의 `public/guide.html` 은 예전 짧은 안내서.

### 남은 할 일 (2026-12-14 기준)
- 안드로이드 폰·태블릿에서 화면 확인 (위클리 이번 주 열·핀치 확대, 캘린더, 밴드, Site "PC에서 확인", 가로 밀림 없음).
- 아이폰 미니 13에서 위클리 스케줄 1.0.86 확인. 알림 설정(차단 시간·소리·진동)·알림 배지를 진짜 폰에서 확인.
- 구글 캘린더 수정 권한 재허락 후 실제 수정·삭제·추가 시험 (팀원 각자).
- 밴드 엑셀 첨부를 진짜 드라이브(현장 폴더 > 문서)로 올리기, 밴드 글 수정(사진·엑셀 빼기·추가) 실제 시험.
- Site "엑셀 올리기"를 진짜 회사 공정표 엑셀로 시험 (이상하면 파일을 받아 다듬기).
- 프린터(FF K505p)에서 인쇄 1장 출력 확인.
- 네이버웍스 메일(관리자 앱 등록 필요, 보류), 크롬 웹 스토어 등록 등은 `Doc/Todo`.

## 1. 사용 기술
| 영역 | 기술 |
|---|---|
| 화면 | vanilla JS + HTML/CSS (빌드 도구 없음). `public/` |
| 데이터(실사용) | Firebase Realtime Database (프로젝트 `spacebase-schedule`, 지역 asia-southeast1). 웹 설정은 공개용이라 `public/firebase-config.js` 에 있음 |
| 데이터(예전 서버 방식) | Node 18+, Express + WebSocket(`ws`), `server.js`, `DATA_DIR/db.json` |
| 데스크톱 앱 | Electron 33 (`desktop/`), electron-builder 25 + NSIS 설치 파일 |
| 웹 배포 | GitHub Pages (`.github/workflows/pages.yml`) |
| 중계 서버 | Cloudflare Workers (`worker/`): 밴드 iCal 중계, 구글 OAuth, 알림, 사진(구글 드라이브), 익명 글, AI 비서 길, 네이버웍스 메일 |
| AI 비서 연결 | `mcp/` (TypeScript, Cloudflare Worker `spacebase-schedule-mcp`, `mcp-worker.yml`) |
| 확장 프로그램 | (더 안 씀) `extension/` 밴드 '일정 만들기' 자동 입력. 일정을 사이트에서만 만들게 되어 설치 배너·안내 페이지는 없앰 |
| 기타 | `public/vendor/ical.min.js` + 공용 파서 `public/band-ics.js`, 공휴일 표 `public/holidays.js` (2025–2028), PDF 공유 `public/share-pdf.js` (+ `public/vendor/html2canvas.min.js`, `jspdf.umd.min.js`, MIT, 버튼 누를 때만 불러옴) |

## 2. 구조
```
server.js            Express + WebSocket 서버 (예전 서버 방식). / → portal.html, /schedule → index.html
calendar.js          서버 방식 캘린더 (BAND_ICAL_URL 10분마다, 직접 추가 일정 DATA_DIR/calendar.json)
seed.js / seed-data.json  빈 양식 (구분 3개, 카테고리 8개)
public/
  index.html, app.js, app.css   주간 스케줄 화면. app.js 가 핵심
  ops.js             스케줄 변경(op) 로직 (서버/브라우저 공용)
  default-data.js, holidays.js
  portal.html        홈
  calendar.html      회사 캘린더
  auth.js            구글 로그인 + 회원 확인 (승인 대기, 초대 링크, 관리자 비밀번호, 카톡 안 브라우저 안내)
  band.html, band.js, band.css  Band 회사 게시판 (구글 로그인 회원만): 게시판 6개(현장 사진·A/S·프로젝트·공지글·업데이트 요청·익명), 글·댓글·찾기, 현장 방(#site=<Site 현장 id>), A/S 처리 상태.
                     현장 고르기(현장 사진·A/S 글쓰기) = Site 현장(SBSite.sites: 진행 / 준비·기간 미정 / 공사기간이 지난 "종료 현장" 묶음) + "직접 입력"(siteName 만). A/S 는 현장을 고르면 같은 이름 프로젝트 글의 담당자·연락처를 읽어 채움(읽기만). 글에는 site(= 주간 스케줄 현장 id) + siteName 저장, 현장 방 #site=<Site 현장 id>(머리 = Site 현장 이름·공사기간, 그 현장 글만 모아 봄). 프로젝트 게시판은 현장 방·현장 고르기와 연결 없이 따로 운영(프로젝트 글에 현장 방 링크·"끝난 현장" 칸 없음). 예전 글 중 site 가 프로젝트 글 id 인 것은 예전 방식 현장 방으로 계속 열림. 이모티콘 반응: board/posts/<글>/react/<uid> = {e(이모티콘), n(이름), at}, 한 사람 하나·다시 누르면 취소, 규칙으로 내 칸만 쓸 수 있음(글쓴이·관리자는 글 전체 쓰기 권한이 있어 예외). 사진만 올린 글은 text 가 빈 글자(규칙: text 길이 0 이면 photos 필수), 예전 자동 글 "사진 N장" 은 화면에서 숨김. 업데이트 요청(cat request): 제목 필수·이름 보임·사진 가능, 처리 상태는 asState(접수/처리 중/완료)를 관리자만 바꿈(규칙: request 글의 asState 는 관리자만), 알림은 worker/push.js 가 push/subs 중 관리자에게만. 시험: rules.test.mjs, push.test.mjs, e2e-request.cjs. 제목: 공지글·익명·업데이트 요청 글은 title(1~50자, 새 글은 필수, 다른 게시판엔 못 씀 — 규칙)을 따로 저장, 카드·글 보기·홈·알림에 제목을 먼저 보여 줌(예전 글은 title 없이 내용만), 익명 고치기도 title 받음. 익명게시판(cat anon, 공지·자유글은 공지글 notice 와 익명 anon 으로 나뉨): 글·댓글에 uid·name 을 저장하지 않음(규칙이 오히려 uid·name 이 있으면 막음), 글 번호는 무작위(push 키는 시각이 드러남), at 은 글 5분·댓글 1분 단위, 삭제 열쇠(무작위 32자)는 브라우저 localStorage `bd_anon` 에만 두고 Firebase 에는 SHA-256(dh)만 저장 → 쓴 사람은 worker/anon.js(POST /anon/delete, 열쇠 암호가 맞을 때만 지움)로 지움, 관리자는 규칙상 삭제만 가능(휴지통 → 되돌리기), 내용 수정 불가. 고치기: 쓴 기기만 worker/anon.js POST /anon/edit(열쇠 암호가 맞을 때만 text 와 edited:true 저장, 고친 시각은 저장 안 함), 규칙도 관리자가 익명 글 text 를 못 바꾸게 막음. 사진 없음, 읽음은 localStorage `bd_anon_read`(서버 myreads 안 씀), 알림은 worker/push.js 가 익명 글은 쓴 사람 확인을 건너뛰고 제목 "익명". 한계: 구글·Cloudflare 가 기본으로 남기는 접속 기록과 글 내용(말투)으로 짐작하는 것은 막을 수 없음. 시험: rules.test.mjs, anon.test.mjs, push.test.mjs, e2e-anon.cjs. 사진(2단계): 글쓰기 "📷 사진 추가"(여러 장, 한 글 30장까지) → 브라우저가 긴 쪽 1920px JPEG(약 300~500KB)로 줄임 → worker/drive.js 가 회사 구글 드라이브 "Band 사진/현장이름/날짜/" 에 저장 → 글에 photos [{id,w,h,s}] 만 저장(Firebase board/posts/<글>/photos). 보기도 중계를 거쳐 로그인한 회원만(GET /drive/photo/<id>, 브라우저가 받아 blob 으로 보여 줌). 글 카드엔 4장까지, 글 보기엔 전부, 사진을 누르면 크게 보기(‹ ›·방향키·밀어 넘기기). 글을 완전히 지울 때(휴지통 "완전 삭제"·30일 지남) 드라이브 사진도 휴지통으로(POST /drive/trash). 글 수정에서는 사진을 못 바꿈.
                     드라이브 연결(+ 관리자용 GET /drive/info: 연결된 계정 이메일·폴더·올라간 사진 수/합계를 드라이브에서 직접 읽어 members.html 카드에 표시): 관리자가 members.html "사진 보관" 카드의 "회사 드라이브 연결하기" → 구글 허락(범위 drive.file = 이 앱이 만든 파일만) → /drive/callback 이 열쇠(refresh token)와 "Band 사진" 폴더 번호를 Firebase driveAuth 칸에 저장(규칙으로 아무도 못 읽음, 중계만 서비스 계정으로 읽음). 폴더는 같은 요청이 동시에 와도 하나만 만듦(진행 중인 요청 공유 + 만든 뒤 다시 찾아 먼저 만든 폴더 우선, 내 것은 휴지통). 이미 생긴 중복은 관리자 POST /drive/tidy("폴더 정리하기")가 먼저 만든 폴더로 합침(사진 번호 그대로, 빈 중복 폴더는 휴지통), /drive/info 의 dups 가 중복 수. 필요한 것: 구글 클라우드에서 Drive API 켜기 + OAuth 클라이언트에 승인된 리디렉션 URI `<중계 주소>/drive/callback` 추가 (기존 GOOGLE_CLIENT_ID/SECRET 그대로 씀).
                     Firebase board/posts (프로젝트 글 siteName = 현장, 다른 글 site/siteName, A/S asState), board/comments. 홈(portal.html)에 "Band 새 글" 카드
                     자동 양식: 프로젝트·A/S 는 항목별 칸(form) → 지금 밴드 글 모양의 번호 줄 글(text)로 저장. 날짜는 자체 달력(일요일·공휴일 빨강, 토요일 파랑, holidays.js),
                     위치는 카카오 우편번호 검색(외부 스크립트 t1.kakaocdn.net, 누를 때만 불러옴). A/S 현장 직접 입력, A/S 예정일, A/S 담당자 = 주간 스케줄 직원표(팀별, 여러 명)
                     읽음 확인: board/reads/<글>/<uid>, board/myreads/<uid>/<글> (안 읽은 최근 14일 글 "새 글"). 휴지통(#trash): 삭제 표시 글 30일 보관, 관리자가 열 때 30일 지난 글 정리
  manifest.webmanifest, icons/, sw.js, pwa.js  휴대폰에 앱처럼 설치(홈 화면 아이콘) + 새 글 알림 받기·켜고 끄기.
                     안드로이드는 "설치하기", 아이폰은 공유 → 홈 화면에 추가 안내(아이폰은 설치한 앱에서만 알림). 구독은 Firebase push/subs/<uid>/<id>
  design.html        Design: 설계팀 스케줄, 5주 캘린더(전체 보기·흐름표 PDF)만 (날짜를 끌어 넣고 막대를 눌러 고침. site.js 를 같이 씀, 저장은 site/<현장id>/design, 고치기는 설계팀·설계 담당·관리자)
  site.html, site.js, site.css, site-core.js  Site: 현장 공정표 + 3주 캘린더 + 일정 등록 (구글 로그인 회원만). 현장 목록 = 주간 스케줄 PROJECT 현장(읽기만),
                     + 직접 등록 현장(수주 전): site/m-<번호>/info {name, st, en, boss(소장 이름), uid, by, at}, 주간 스케줄엔 안 넣음. 회원 누구나 등록, 정보 고치기·삭제·"주간 스케줄로 옮기기"(공정을 고른 PROJECT 현장 tasks 뒤에 붙이고 m- 현장 정리)는 만든 사람·관리자(규칙도 같음). 삭제 = 현장 이름을 그대로 써야 함, info + 공정 + 캘린더 일정 site-<id> 함께 지움. Band 현장 고르기에는 안 나옴.
                     진행 = 공사기간 안(착공 7일 전부터), 소장 = 시공 담당 약칭 → 직원표 이름. 공정표 고치기 = 관리자 + 공무팀·시공팀(로그인 이름 → 직원표 팀 이름에 "공무"/"시공", 모든 현장) + 그 현장 소장 + 직접 등록 현장 만든 사람, 나머지는 보기·인쇄만 (화면에서 막음, 규칙은 회원이면 공정 쓰기 가능). Firebase site/<현장id>/tasks/<공정id> {name, cat, order, start, end, plus, minus, done, by, at},
                     (출근 기능은 없앰: 예전 site/<현장id>/attend 기록과 Band cat "attend" 글은 지우지 않고 보관만, 화면에는 안 보임). 착공·준공 큰 날짜 옆 "수정" 버튼 = 주간 스케줄 projects/<키>/period 글자(YYYY.MM.DD-YYYY.MM.DD)만 바꿔 저장. "일정 등록" = 글칸(오늘 공정 내용, 공정표의 오늘 공정 "공종 - 공정"으로 미리 채움) → 회사 캘린더 spaces/<해시>/calendar/items/site-<현장id>-<YYYYMMDD> 에 현장 이름으로 오늘 하루 종일 한 건 + description = 공정 내용(같은 날 다시 등록하면 description·by·updatedAt 만 고침, 공용 함수 SBSite.registerCal/calKey/dayNote, 네이버 밴드에는 직접 못 올림)
                     화면: 왼쪽 현장 목록 + 오른쪽 회사 공정표 양식 표(공종 칸 · 공종 상세 · 공사기간 전체 날짜 칸, 하는 날 = 회색 칸, 준공일 빨간 칸, 화면 폭 전체) + 그 위 3주 공정 캘린더(지난주·이번 주·다음 주, 막대 = "공종 며칠"(파스텔 그라데이션 14색, 5칸씩 건너 배정)(그 공종 공정이 하나라도 있는 날), 이번 주만 색 채움·나머지는 같은 색 점선, PC 에서 막대를 끌면 그 공종의 공정이 모두 같이 옮겨짐, 넣기·늘리기·지우기는 공정표에서만). 공정에 cat(공종) 칸. Ctrl+Z/Ctrl+Shift+Z(Ctrl+Y) = 공정 쓰기를 write() 로 모아 "바꾸기 전 값"을 기억해 되돌림(60단계, 화면 열어 둔 동안만; 되돌릴 때 by/at 은 지금 사람으로 새로 찍음). 일정 있는 공정의 빈 칸 끌기 = plus(더한 날)로 구간 추가. 공휴일·명절(holidays.js)은 캘린더 날짜 옆에 작은 이름, 공정표 첫 줄 칸 위에 글자마다 한 칸씩 표 높이 전체에 고르게 벌려 쓴 연한 글씨(칸은 안 합침). 줄 바로 고치기(모드 없음, PC만): 줄에 마우스를 올리면 ＋(아래 줄 추가)·－(삭제)·✕(일정만 지움), 공종 상세·공종 칸은 입력칸(Enter 저장, 공종 칸 = 그 공종 전체 이름), ⋮⋮ 끌기·Alt+↑/↓ = 줄 순서(다른 공종 사이로 놓으면 그 공종), ＋공종 = 새 공종 줄. 방금 만든 새 줄을 이어서 고치는 일은 "줄 추가"와 한 번의 Ctrl+Z 로 묶임. "엑셀 올리기" = 회사 공정표 엑셀(.xlsx)을 public/xlsx-lite.js 가 브라우저에서 직접 읽음(zip+XML, 외부 서버·라이브러리 없음): 머리줄 "공종"·"공종 상세" 칸 → 날짜 줄(날짜값 / 월+일+요일 / 날짜 글자) → 색 칠한(또는 글자 든) 칸 = 하는 날, 모든 줄에 깔린 토·일 색은 배경으로 뺌, 합친 공종 칸은 위 칸 글자. 첫 기간 = start/end, 떨어진 기간 = plus. 이름 같은 공정은 줄 유지(완료 표시 유지), 엑셀에 없는 기존 공정은 지움 — 기존 공정이 있으면 확인창 + 바꾸기 전 내용 TSV 백업 내려받기 + Ctrl+Z. 시험: tools/test/xlsx-fixture.cjs(가짜 엑셀 만들기) + e2e-site.cjs. 같은 기능은 한 가지 방법만: PC 는 넣기 = 일정 없는 공정의 빈 칸 끌기, 옮기기 = 회색 칸 끌기, 늘리기·줄이기 = 끝 손잡이, 지우기 = 이름 옆 ✕, 칸 누르기 = 그날 켜고 끄기(기간 밖 빈 칸은 그날 더하기). 휴대폰도 같은 표(칸 누르기, 일정 없는 공정은 그날로 시작). 인쇄 = A4 가로 한 장(표만). 진행률 = 공정 일정이 지난 날만큼(완료 체크 = 다 끝남)
  members.html       회원 관리 (관리자: 승인/거절, 초대 링크, 이름 연결, 관리자 지정, 내보내기)
  ws.css, ws-common.js  워크스페이스 공통 (상단 탭, 휴대폰 아래 메뉴, 로그인, 일정 데이터, 구글 연동, TO DO 위젯, 확장 안내 띠)
  band-config.js     SB_BAND_API(밴드 중계 주소), SB_GOOGLE_LOGIN
  mail-config.js     SB_MAIL_API (비어 있음 → 메일 카드 숨김)
  band-ics.js, guide.html, privacy.html, login.html
desktop/             Electron (main.js, preload.js, preview.html=인쇄 미리보기, setup.html)
worker/              band-relay.js, google.js, push.js(Band 새 글 알림 보내기), drive.js(Band 사진: 회사 구글 드라이브 저장·보기), anon.js(익명 글·댓글 쓴 사람이 삭제), agent.js(AI 비서 길), calwatch.js(사이트 밖에서 넣은 일정 알림), naverworks-mail.js (+ band.toml, wrangler.toml)
mcp/                 AI 비서 커넥터 (src/index.ts 승인 화면, mcp.ts 도구, sbe.ts 서버 부르기)
.claude/             작업 도우미 (skills, agents)
extension/           band-fill.js, bandform.js, site-bridge.js
tools/sync-band.js   예비 밴드 동기화 (band-calendar.yml)
firebase/            Firebase 규칙(database.rules.json) + 규칙 시험(rules.test.mjs). firebase-rules.yml 이 실제 Firebase 에 올림
tools/vapid.mjs      알림 열쇠(VAPID)를 Secret FIREBASE_SERVICE_ACCOUNT 에서 만듦 (band-worker.yml 은 비밀 열쇠, pages.yml 은 공개 열쇠 SB_VAPID_PUBLIC)
tools/test-rules.sh  규칙 시험 (연습용 Firebase), tools/fb-setup.mjs 규칙 올리기·회원 설정 (Actions 전용)
tools/test/          시험 (연습용 Firebase): emu-seed.mjs(시험 데이터), e2e-*.cjs(화면 시험), *.test.mjs(서버·알림 시험). 전체 목록은 tools/qa-inner.sh
tools/qa-run.sh        자동 점검: 모든 시험을 한 번에 돌리고 쉬운 말 보고서(report.md)를 만든다. `bash tools/qa-run.sh 폴더` (일부만: `QA_ONLY="e2e-site e2e-memo" bash tools/qa-run.sh 폴더`)
                      (qa-inner.sh=시험 목록, qa-lib.sh=결과 적기, qa-report.mjs=보고서·시험 이름표). 매일 아침 `.github/workflows/qa-daily.yml` 이 돌려 GitHub 이슈로 남긴다
tools/check.sh       배포 전 검토 (JS 문법, 비밀 값 의심 문자열, 버전↔릴리즈 노트)
RELEASE-NOTES.md     바뀐 내용 기록 (최신이 위)
build/               installer.nsi, release.sh, seticon.mjs
.github/workflows/   pages.yml, release.yml, firebase-rules.yml, band-worker.yml, band-calendar.yml, mail-worker.yml, mcp-worker.yml, qa-daily.yml
Doc/                 기획서·계획 일정표 (Todo / Doing / Done, 기획서-양식.md)
```

### 클라우드 모드 (실사용, Firebase)
- 데이터 경로: `spaces/<sha256('spacebase:'+비밀번호)>/data`. 캘린더 `spaces/<해시>/calendar/items`, 밴드 일정 `spaces/<해시>/band`.
- Firebase 규칙: `firebase/database.rules.json` (저장소에서 관리, `firebase-rules.yml` 이 시험 통과 후 자동 반영). `spaces/$k` 는 데스크톱 앱 때문에 아직 열려 있음(전환 뒤 잠금).
- 회원(구글 로그인): `ws/members/<uid>` {name, email, joinedAt, via}, `ws/admins/<uid>`, `ws/pending/<uid>`(가입 신청), `ws/invites/<코드>` {name, expires, usedBy}, `ws/config/space`(회원에게만 알려 주는 스케줄 자리), `ws/adminKeys`(관리자 비밀번호 해시, 아무도 못 읽음).
- 메모는 키별로 저장(`memo/<k>`), 실제로 타이핑했을 때만(`_dirty`), 값이 그대로면 저장 안 함(`_orig`).
- 데스크톱 앱은 `firebase-config.js` 에 apiKey 가 있으면 `public/index.html` 을 로컬(file:)로 띄우고 바로 Firebase 에 저장한다. 예전 서버 PC 데이터(db.json)는 첫 실행 때 옮겨 온다.
- 웹사이트로 열면 `index.html` 이 홈·캘린더와 같은 상단 메뉴(`.wsnav`)를 붙인다. 데스크톱 앱(file:)에서는 안 붙임.

### 주간 스케줄 화면
- 날짜 21칸(지난주·이번주·다음주) 자동, 이번 주는 빨간 점선 박스. ◀ ▶ 로 주 이동. 일요일·공휴일 빨간색.
- 구분(PROJECT / 수주 전 / AS·부분) 추가·이름변경·삭제. 행 추가/삭제/이동(＋ ▲ ▼ ✕, 오른쪽 클릭 메뉴. 구분 맨 위에서 ▲ = 윗 구분으로, 맨 아래에서 ▼ = 아랫 구분으로).
- 칸 클릭 → 일정 입력 + 카테고리 색, 드래그로 여러 칸.
- 엑셀식 키보드(방향키, Enter, Delete, Ctrl+C/V 색 포함, Ctrl+Z/Y).
- 공사금액 쉼표 서식("2억-3억" 같은 글자도 가능), 면적 "230.0 PY".
- 공사기간: 달력(시작일·종료일)으로 선택, 표기 "12.05-01.22". 시작일만 → "12.05-". 구분 이름에 "AS", "A/S", "부분"이 있으면 달력 없이 글자 입력.
- 회색 구분(`groups[].shade`)은 **공사기간 안의 날짜만 회색**. 못 읽는 값("미정")은 전부 회색.
- 설계/시공 담당 약어 선택창, 직원표(db.mteams/members/ranks), 범례·담당자표 화면에서 수정.
- MEMO(주간회의/공지사항/공무업무) + 기타 메모.
- **A4 가로 한 장 인쇄** + 앱 안 인쇄 미리보기(printToPDF), 엑셀식 머리글/바닥글, "백업" 버튼(전체 데이터 다운로드).
- 화면 표: 칸은 0.5pt 키운 비율(날짜칸 53px, `--row-h: 27.5px`), 글씨는 원래 크기(표 13px, 날짜칸 12px). 창 너비에 맞춰 자동 축소(`fitScreen`). 인쇄용 크기는 `body.printing` 규칙.
- 참고 함수: 공사기간 `periodRange`, `isPeriodDates`, `fmtPeriod`, 달력 창 `openPerPop`/`savePeriod`, 인쇄 `fitPrint`/`unfitPrint`.

### 홈 (`public/portal.html`)
- 프로필 카드(로고, 직원표의 직급·팀), 앱 카드, "일정 등록" 버튼(프로필 카드 안 #regCard, 누르면 #regDlg 창에서 현장·오늘 공정 내용 작성: 내가 소장인 진행 현장 + 소장이 나인 직접 등록 현장만(관리자는 모든 진행·직접 등록 현장), 없으면 숨김, Site "일정 등록"과 같은 SBSite.registerCal), 오늘 일정, 다가오는 일정(7일), TO DO LIST, Quick Links, 메일 카드(`SB_MAIL_API` 가 있을 때만).
- Quick Links: NAVER WORKS(`https://auth.worksmobile.com/`), NAVER BAND(Secret BAND_URL), NAVER BAND A/S(BAND2_URL), NAVER BAND PROJECT(BAND3_URL), SPACEBASE Website, Blog, Instagram. 아이콘은 선 그림 SVG.
- BAND2_URL/BAND3_URL 은 `pages.yml` 이 빌드할 때 `_site/band-config.js` 에 `window.SB_BAND2_URL` 등으로 덧붙인다.

### 캘린더 (`public/calendar.html`)
- 일정 추가는 항상 이 사이트 안에서 저장(`spaces/<해시>/calendar/items`, 회원 누구나 보기·고치기·지우기). 밴드로 넘기던 안내 창·자동 입력은 없앰(밴드 일정은 읽어서 보여 주기만). 새 일정을 만들면 브라우저가 `/push/notify` 에 `{cal:{id,title,when}}` 를 보내 알림을 켠 회원(push/subs)에게만 알림(같은 일정은 한 번, 본인 기기 제외, push/sent/cal-<id>). 시험: push.test.mjs, e2e-calendar.cjs.
- 월/주/목록 보기, "+N개" 펼치기, 밴드/구글 보기 켜고 끄기(`ws_cal_show`), TO DO LIST, "내 구글 캘린더" 창.
- 밴드 일정: 화면을 열 때마다 브라우저가 `worker/band-relay.js` 의 `/ics` 에서 최신 iCal 을 받아 `spaces/<해시>/band` 에도 저장. 예비로 `band-calendar.yml` 이 `tools/sync-band.js` 실행(약 1시간 간격).
- 개인 구글 캘린더 + 할 일(Tasks): `worker/google.js` (OAuth, 범위 openid email profile calendar.readonly tasks). refresh token 은 암호화해 **브라우저 localStorage 에만** (`sb_google:<이름>`). 캘린더 선택 `sb_gsel:<이름>`, 할 일 목록 `sb_tlist:<이름>`. 본인 화면에만 보임(초록색). `SB_GOOGLE_LOGIN = true` 로 켬. Google Cloud 프로젝트는 게시(production) 상태.
  - TO DO LIST: 오늘/내일/‹ › 로 날짜 이동, 보이는 날짜로 추가. 체크=완료, ✕=삭제(구글에서도 삭제).
  - 예전 방식(iCal 비공개 주소 `sb_gcal:<이름>`, 중계 POST /gcal)도 코드에 남아 있다.
- 밴드 자동 입력 확장(`extension/`)은 더 안 씀: 안내 띠는 없앴고, `pages.yml` 이 zip 을 만드는 단계만 남아 있다.
- 네이버웍스 메일: `worker/naverworks-mail.js` 배포 완료, 하지만 `SB_MAIL_API` 비어 있어 숨김 (관리자 앱 등록 필요 → 보류).

## 3. Cloudflare Workers
- sbe-band: https://sbe-band.smbaek-1c4.workers.dev (`band-relay.js` + `google.js`, `band.toml`, `band-worker.yml`)
  - `/ics` (헤더 `X-SB-Key` = sha256('spacebase:' + SB_CODE)), POST `/gcal`, `/google/login|callback|token|revoke`. 캐시 없이(`no-store`).
  - POST `/push/notify` {post} (헤더 Authorization: Firebase ID 토큰): 회원·자기 글·10분 안·처음만 → 알림 켠 다른 회원 기기에 Web Push. Secrets FIREBASE_SERVICE_ACCOUNT, VAPID_PRIVATE, VAPID_PUBLIC.
  - 외부 AI 비서 길 `worker/agent.js` (헤더 `Authorization: Bearer <열쇠>` 또는 `X-Agent-Key`, 주소에 붙이는 방식 없음): GET `/agent/export.json?cat=&limit=`(읽기 열쇠 `AGENT_READ_KEY`: 밴드 글 전부 + 현장 공정률, 쓴 사람 값 uid·dh 는 뺌, 익명·지운 글도 포함), POST `/agent/posts`(쓰기 열쇠 `AGENT_WRITE_KEY`: cat=as|project|notice, requestId 로 중복 방지)·PUT `/agent/posts/ai-<id>`(uid 가 `ai-assistant` 인 글만 수정). 글은 `board/posts/ai-<requestId>` 에 name `AI 비서`·uid `ai-assistant`·사람 양식과 같은 `form`/`text` 로 저장하고 `sendPostPush`(push.js)로 알림. 삭제 없음, 열쇠당 시간당 60번. 열쇠가 없으면 길이 닫혀 있고, 배포(`band-worker.yml`) 끝에 열쇠 점검 단계가 HTTP 코드만 남긴다. 캘린더도 같이: GET `/agent/export.json` 에 `events`(from·to), GET `/agent/calendar.ics`, POST `/agent/events`·PUT `/agent/events/ai-<id>`(회사 캘린더 `spaces/<해시>/calendar/items/ai-<requestId>`, `by:'AI 비서'`·`assignee`, 새 일정 알림도 감). 일정 항목에 `assignee`(담당자) 칸 추가(없어도 됨). 시험: `tools/test/agent.test.mjs`.
  - 반응 스티커: 글 반응(`board/posts/<글>/react/<uid>.e`, 규칙상 8자 이하)에 그림 3개를 더함. 저장은 `:s1:`·`:s2:`·`:s3:` 이름만, 화면(`public/band.js` `STICKERS`/`emo`)이 `public/reactions/s1~s3.png`(512px 투명 PNG)로 바꿔 보여 줌. 다른 화면은 안 고침. 시험: `tools/test/e2e-react.cjs`.
  - AI 비서 브리핑용 내 할 일 복사본: 홈·캘린더의 TO DO LIST 는 구글 할 일을 본인 브라우저가 직접 읽는 것이라 서버에는 원래 없다. 사용자 허락(2026-12-17)으로 `public/ws-common.js` `copyTodos` 가 사이트를 열 때(10분에 한 번, 할 일을 바꾼 직후엔 바로) 본인의 오늘 -14일~+7일 할 일의 제목(120자)·날짜·완료 여부만 `todos/<내 uid>`(`{at, items:[{t,d,x}]}`)에 둔다. 규칙: 본인(회원)만 쓰고 아무도 못 읽음(서버 서비스 계정만). 구글 연결을 끊거나 로그아웃하면 지운다. 서버는 GET `/agent/todos?name=<회원 이름>`(읽기 열쇠; 이름이 회원 명단에서 한 명일 때만)으로 읽고, MCP `list_todos`(`mcp/src/mcp.ts`)는 연결할 때 적은 본인 이름(`byName`)의 것만 돌려준다(이름을 인자로 받지 않음). 마지막으로 사이트를 연 시점의 복사본이고 날짜 없는 할 일은 없다. 시험: `agent.test.mjs`, `firebase/rules.test.mjs`, `e2e-todo.cjs`.
  - 읽은 알림 지우기: 글·일정을 열면(`SBPush.clear`, `public/pwa.js`) 서버 POST `/push/clear {tags,from}` 가 같은 계정의 다른 기기(요청한 기기 제외)에 `{clear:[tag…]}` 푸시를 보내고, `public/sw.js` 가 같은 tag 알림을 닫는다(브라우저 규칙상 조용한 알림을 잠깐 띄웠다 닫음). 알림 내용은 안 보냄. 시험: `tools/test/push.test.mjs`.
  - 사이트 밖에서 등록한 일정 알림 `worker/calwatch.js`: `band.toml` cron 1분마다 회사 캘린더(`spaces/<해시>/calendar/items`)를 훑어 서버가 처음 보는 일정(`push/calseen/<번호>` 없음)에 `sendCalendarPush`(보낸 사람 포함). 일정에 적힌 시각(PC 시계)에는 기대지 않음. 처음 도는 때 20분 넘은 일정은 표시만. 20초 안에 등록된 일정은 브라우저 알림이 먼저 가도록 미룸. `site-`·`ai-` 일정은 제외. 마지막 실행은 `push/calwatch` 에 남고 GET `/calwatch-status` 로 본다(시각·건수·오류 글자만). 데스크톱 프로그램 "회사 밴드 캘린더"(코드는 이 저장소에 없음, Electron)가 일정을 Firebase 에 바로 쓰고 알림을 안 보내서 만듦. 시험: `tools/test/calwatch.test.mjs`.
- sbe-mail: https://sbe-mail.smbaek-1c4.workers.dev (`naverworks-mail.js`, `wrangler.toml`, `mail-worker.yml`), 콜백 `/callback`.

## 4. GitHub Secrets (이름만)
BAND_ICAL_URL, SB_CODE, BAND_URL, BAND2_URL, BAND3_URL, CF_API_TOKEN, CF_ACCOUNT_ID, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, FIREBASE_SERVICE_ACCOUNT, ADMIN_CODE. (아직 없음: NW_CLIENT_ID, NW_CLIENT_SECRET)

## 5. 배포
- 웹사이트: main 에 푸시 → `pages.yml` 이 `public` → `_site` (index↔portal 바꿈, 확장 zip, 파일 주소 뒤 `?v=<커밋>`) 후 Pages 배포. build/deploy 두 작업으로 나눠 둘 것.
- Firebase 규칙: `firebase/**` 가 바뀌면 `firebase-rules.yml` 이 연습용 Firebase 에서 시험 → 통과하면 실제 Firebase 에 반영 (바꾸기 전 규칙은 Actions 기록에 남김).
- 중계: `worker/**` 가 바뀌면 `band-worker.yml` / `mail-worker.yml` 이 배포.
- 데스크톱 앱: `package.json` 의 `version` 을 올려 main 에 푸시 → `release.yml`(Windows 러너)이 Release `vX.Y.Z` 생성(같은 버전 있으면 건너뜀) → 앱이 "지금 업데이트 / 나중에"를 묻는다.
  - 리눅스 로컬 빌드: `build/release.sh` (`electron-builder --win dir` + `build/seticon.mjs` + 리눅스 makensis, `-INPUTCHARSET UTF8`). wine 불필요.
  - 직접 줄 때는 zip (마지막으로 직접 준 것: 1.0.31, 이후는 자동 업데이트).

## 6. 지금까지 결정한 것
- 호스팅: 켜 둬야 하는 PC는 싫음 → NAS 기각 → **무료 Firebase + GitHub Pages** (2026-11-19). 2026-11-20 여러 PC 동시 사용 확인. 서버 방식(`server.js`)과 데스크톱 앱도 계속 동작하게 유지.
- 로그인: 밴드 로그인은 앱 심사 문제로 **보류**. 회사 비밀번호 + 이름.
- 작은 수정도 PR 을 만들어 머지까지 한다.
- 메뉴·제목은 영어(Home / Weekly Schedule / Calendar, Quick Links), 설명 문장은 한국어.
- 브랜드: 노란색 #f6bf26, 노란 바탕 위 글씨 #050403 (`theme.css`). 로고 `public/logo.svg`, `public/logo-mark.svg`.
- 밴드는 바깥에서 일정을 써넣는 API 가 없음 → 확장 프로그램이 '일정 만들기' 창을 채우고 사람이 완료. 휴대폰은 밴드 앱에서 직접. 밴드에 들어온 뒤 같은 날·같은 제목의 사이트 일정은 숨김.
- 밴드 일정 반영 지연은 대부분 밴드 쪽 iCal 갱신 시간 (중계는 캐시 없음).
- 밴드 일정은 모두에게 공유, 구글 캘린더·할 일은 **각자 본인에게만** (브라우저에만 저장). 기기마다 한 번씩 연결. iCal 붙여넣기 대신 구글 계정 연결(OAuth).
- 1.0.48: 공지사항은 localStorage `sb_notice`(이 기기에만, 처음 한 번 공유 글 memo/notice 를 복사), 주간업무·AX 스케줄 항목에 담당 `w`(박부/소박), AX 스케줄 목록 `memo/items/ax`(기타 메모 옆 .etc-row, 칸 너비 --ew), 인쇄 여유 3%(pageW 1066·pageH 718)·구성원 .mrows 8명씩 열 나눔, TO DO LIST 글자 바로 고치기(tasks.rename = PATCH title). 시험: e2e-print.cjs, e2e-todo.cjs, e2e-memo.cjs.
- 1.0.47: 메모 제목 "□공무 업무", 왼쪽 목록 제목 "■ 상시업무 리스트"(내부 이름 work 는 그대로). 1.0.46: 공무업무(=상시업무 리스트)는 날짜 없음(날짜는 주간업무만), 기타 메모(etc)도 항목(memo/items/etc, 예전 글은 memoMigrateEtc 로 한 번 변환·memo/etcFrom='v1'), 날짜 버튼 너비 고정(6.8em)으로 내용 시작 위치를 열로 맞춤(인쇄에서 날짜 없는 항목은 자리만 남김). 아래는 1.0.45 설명.
- 공무업무·주간업무 리스트(1.0.45): 글이 아니라 항목 목록 `memo/items/<work|week>/<항목번호> = {t(내용 200자), s(시작일), e(끝일), o(순서)}` — op `memoItem`(항목 하나 쓰기/지우기)·`memoMigrate`(예전 memo/left·right 글을 항목으로 한 번만 변환, 표시는 memo/itemsFrom='v1'; 원래 글은 지우지 않고 남김). 항목 하나씩 저장(cloudWrite 가 항목별 경로만 씀). 화면: 항목 = 번호(자동)+날짜 버튼(고르기 창 시작~끝)+내용 칸, 3개씩 세로 한 줄(grid-auto-flow: column, rows 3), 왼쪽 칸 너비는 --lw. 인쇄: 날짜는 글자, ✕·추가 버튼·빈 항목 숨김. 시험: e2e-memo.cjs.
- 메모(1.0.44): 공무업무(left)·주간업무 리스트(right)·기타 메모(etc) 모두 보기용 상자(#memoFlowL/R/E)에 번호 항목을 자동 재번호 + 3개씩 세로 한 줄(grid-auto-flow: column, rows 3)로 보여 주고 칸을 누르면 입력칸, Enter 로 다음 번호 자동, 왼쪽 칸 너비는 글 길이에 맞춰 --lw 로 정해 오른쪽이 바짝 붙음(인쇄 세로선도 같은 --lw). 아래는 1.0.43 설명: 메모: 주간업무 리스트는 오른쪽 칸(memo/right, 예전 왼쪽 글의 "■ 주간업무 리스트" 이후는 비어 있을 때 한 번 자동 이동), 번호 항목은 가로로 이어 보여 줌(칸을 누르면 줄 단위 입력). 기타 메모는 비어 있어도 틀 인쇄.
- 인쇄는 **A4 가로** (2026-11-24 사용자 확인). 1.0.40~1.0.42 인쇄 결과 실제 프린터에서 문제없음 확인. 글씨 원래 크기(1.0.41/1.0.42) 유지.
- 2026-11-24 채팅 개발 → **Claude Code** 로 옮김. 문서 4개를 이 README + CLAUDE.md 로 합치고 `Doc/` 로 할 일 관리 시작.

## 7. 버전 이력 (주간 스케줄 앱)
- 1.0.24 PROJECT 구분 날짜칸 기본 회색(구분 오른쪽 클릭으로 켜고 끔).
- 1.0.26~1.0.30 공지/메모가 사라지던 문제 수정(키별 저장, `_dirty`, `_orig`).
- 1.0.27 넘친 글자 클릭 → 원래 칸 선택. 1.0.29 글자는 왼쪽으로 안 넘치고, 오른쪽이 막히면 글씨를 줄임.
- 1.0.32 인쇄 검은 선 = 안쪽 회색 선의 2배 굵기.
- 1.0.33 회색 구분은 공사기간 안의 날짜만 회색.
- 1.0.34 공사기간 달력 선택. 1.0.35 AS/부분 구분은 글자 입력.
- 1.0.36/1.0.37 칸 확대(화면/인쇄). 1.0.38 창 너비 자동 맞춤.
- 1.0.39/1.0.40 인쇄 시 회색 선이 사라지던 문제 수정.
- 1.0.41/1.0.42 칸 크기는 그대로, 글씨만 원래 크기로 (화면/인쇄).
- 1.0.43 이후는 `RELEASE-NOTES.md` 를 본다.

## 8. 예전 방식 (코드에는 남아 있음)
- **서버 모드**: 회사 PC 1대 "서버 모드", 나머지 "접속 모드"(같은 네트워크 UDP 41234 자동 찾기). 데이터 `문서\SPACEBASE 스케줄 데이터`, 매일 백업. 지금 회사는 클라우드 모드를 쓴다.
- 서버만 직접 실행(개발): `npm install` → `cp .env.example .env` → `npm start` (http://localhost:3000). `BAND_CLIENT_ID` 가 비면 이름만 입력하는 테스트 로그인. 인터넷에 공개하면 `ACCESS_CODE` 를 꼭 켤 것. `Dockerfile` 있음, 데이터용 영구 디스크 `/data`(`DATA_DIR`) 필요.
- 밴드 로그인(보류): developers.band.us 에 서비스 등록, Redirect URI `https://<서버주소>/auth/band/callback`, `.env` 에 `BAND_CLIENT_ID`/`BAND_CLIENT_SECRET`, (선택) `BAND_KEY`.
