# 스베 스케줄 MCP 커넥터

Claude Duet이 스페이스베이스 스케줄 사이트(sbe-band)에 **일정을 조회하고, 일정과 글을 등록**할 수 있게 해 주는 원격 MCP 서버입니다.
Cloudflare Worker 하나로 돌아가고, 열쇠(쓰기 키)는 Cloudflare 비밀값으로만 보관합니다.

## 들어 있는 도구

| 도구 | 하는 일 | 보내는 곳 |
|---|---|---|
| `list_events` | 기간·담당자·단어로 일정 조회 (기본: 오늘부터 7일) | `GET /agent/export.json` |
| `create_event` | 일정 등록 (`title`, `start`, `end`, `assignee`) | `POST /agent/events` |
| `create_post` | 글 등록 (`cat`: as / project / notice, `title`, `body`) | `POST /agent/posts` |

- 중복 방지용 `requestId`(영문·숫자 27자)는 서버가 요청마다 자동으로 붙입니다.
- 날짜는 서울 기준 `YYYY-MM-DD` 또는 `YYYY-MM-DDTHH:mm` 형식만 받습니다. 형식이 틀리면 한국어로 이유를 알려 줍니다.

## 파일 구성

```
wrangler.jsonc     Worker 설정 (이름, 백엔드 주소, KV)
package.json       패키지 목록
src/index.ts       OAuth 승인 화면 + 라우팅 (/mcp, /authorize, /oauth/*)
src/mcp.ts         MCP 도구 3개
src/sbe.ts         sbe-band API 호출, 에러 메시지
.dev.vars.example  로컬 테스트용 비밀값 예시
```

## 배포 순서

준비물: Node.js 20 이상, sbe-band 가 있는 Cloudflare 계정, sbe-band **쓰기 열쇠**.

1. 이 폴더에서 패키지를 설치합니다.
   ```bash
   npm install
   ```
2. Cloudflare에 로그인합니다. (브라우저가 열리면 sbe-band 가 있는 계정으로 허용)
   ```bash
   npx wrangler login
   ```
3. OAuth 기록을 저장할 KV를 만듭니다.
   ```bash
   npx wrangler kv namespace create OAUTH_KV
   ```
   출력에 나온 `id` 값을 `wrangler.jsonc` 의 `"여기에_KV_ID_붙여넣기"` 자리에 붙여 넣습니다.
4. 쓰기 열쇠를 비밀값으로 넣습니다. 명령을 실행하면 값을 묻는데, 그때 열쇠를 붙여 넣으세요. (화면·파일·채팅 어디에도 남기지 마세요)
   ```bash
   npx wrangler secret put SBE_API_KEY
   ```
5. 연결 승인용 비밀번호를 정해서 넣습니다. **16자 이상**, 나만 아는 값으로 정하세요. Claude Duet을 연결할 때 이 비밀번호를 한 번 입력합니다.
   ```bash
   npx wrangler secret put APPROVAL_SECRET
   ```
6. 배포합니다.
   ```bash
   npx wrangler deploy
   ```
   마지막에 `https://spacebase-schedule-mcp.<내-서브도메인>.workers.dev` 같은 주소가 나옵니다.
7. 그 주소를 브라우저로 열어 "정상 작동 중이에요"가 보이면 끝입니다.

> 4~5단계는 처음 배포 전에 해도 되고, 배포 후에 해도 됩니다. 비밀값은 `wrangler.jsonc` 나 코드에 절대 적지 마세요.

## Claude Duet에 커넥터 추가

1. Claude Duet에서 **Settings > Plugins** 로 갑니다. (설정에 **Connections** 가 보이면 그곳)
2. **Add custom connector** 를 누릅니다.
3. 이름: `스베 스케줄` / 주소: 배포 주소 뒤에 `/mcp` 를 붙인 값
   예: `https://spacebase-schedule-mcp.<내-서브도메인>.workers.dev/mcp`
4. 연결을 누르면 승인 화면이 열립니다. 5단계에서 정한 **APPROVAL_SECRET** 을 입력하고 **허용** 을 누릅니다.
5. 연결되면 Claude에게 "12월 17일 오후 2시에 명동 미팅 일정 등록해 줘"처럼 말하면 됩니다.

## 꼭 확인할 것 (백엔드와 맞추기)

sbe-band 의 정확한 요청 형식은 직접 확인하지 못했어요. 다르면 아래만 고치면 됩니다.

- **글 본문 필드 이름**: 지금은 `title`, `body` 로 보냅니다. sbe-band 가 `content` 등 다른 이름을 쓰면 `src/mcp.ts` 맨 위의 `POST_TITLE_FIELD`, `POST_BODY_FIELD` 를 바꾸세요.
- **날짜 형식**: `start`/`end` 는 받은 그대로(`2026-12-17` 또는 `2026-12-17T14:00`) 보냅니다. `end` 를 비우면 `start` 와 같은 값을 보냅니다.
- **일정 조회**: `export.json` 안에서 `title` 과 `start` 를 가진 항목 목록을 자동으로 찾아 기간으로 거릅니다. 구조가 특이해서 0개가 나오면 알려 주세요.

## 로컬에서 시험해 보기 (선택)

```bash
cp .dev.vars.example .dev.vars   # 값 채우기 (깃에 올리지 않기)
npm run dev                      # http://localhost:8787
npm run typecheck
```

## 보안 메모

- 승인 비밀번호를 10분 안에 5번 틀리면 그 IP는 10분 동안 막힙니다.
- 연결을 완전히 끊고 싶으면: sbe-band 쓰기 열쇠를 새로 바꾸고 `npx wrangler secret put SBE_API_KEY` 로 다시 넣으면 기존 연결로는 더 이상 등록되지 않습니다. Claude Duet 쪽에서도 커넥터를 삭제하세요.
- 승인 비밀번호를 바꾸려면 `npx wrangler secret put APPROVAL_SECRET` 를 다시 실행합니다. (이미 연결된 것은 유지되고, 새 연결부터 적용)

## 문제 해결

- **등록할 때 "연결하지 못했어요"/1042 오류**: 같은 계정의 workers.dev 끼리 호출할 때 생길 수 있어요. `wrangler.jsonc` 에 `global_fetch_strictly_public` 이 이미 켜져 있습니다. 그래도 안 되면 `wrangler.jsonc` 아래쪽 주석의 `services`(서비스 바인딩, Worker 이름 `sbe-band`)를 켜고 다시 배포하세요.
- **"열쇠가 없거나 틀렸어요"**: 4단계를 다시 하세요. 읽기 열쇠가 아니라 쓰기 열쇠여야 등록이 됩니다.
