import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import { dayOf, exportData, findEvents, newRequestId, postJson, SbeError, seoulDay, todosOf, type Env } from "./sbe";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/;

const dateOnly = z
  .string()
  .regex(DATE_RE, { message: "날짜는 YYYY-MM-DD 형식으로 적어 주세요. 예: 2026-12-15" });

const dateOrDateTime = z
  .string()
  .regex(DATETIME_RE, {
    message: "날짜는 YYYY-MM-DD, 시간까지는 YYYY-MM-DDTHH:mm 형식으로 적어 주세요. 예: 2026-12-15T14:00",
  });

const ok = (data: unknown) => ({
  content: [{ type: "text" as const, text: typeof data === "string" ? data : JSON.stringify(data, null, 2) }],
});

const fail = (message: string) => ({
  content: [{ type: "text" as const, text: `실패: ${message}` }],
  isError: true,
});

async function guarded<T>(fn: () => Promise<T>) {
  try {
    return ok(await fn());
  } catch (e) {
    if (e instanceof SbeError) return fail(e.message);
    console.error(e);
    return fail("예상하지 못한 오류가 났어요. 잠시 후 다시 시도해 주세요.");
  }
}

function addDays(day: string, n: number): string {
  return seoulDay(Date.parse(`${day}T00:00:00+09:00`) + n * 86400000);
}

export function buildServer(env: Env, byName?: string): McpServer {
  const server = new McpServer({ name: "spacebase-schedule", version: "1.0.0" });

  // 1) 일정 목록 조회
  server.registerTool(
    "list_events",
    {
      title: "스베 일정 조회",
      description:
        "스페이스베이스 스케줄 사이트의 일정을 기간으로 조회합니다. from/to 를 비우면 오늘부터 7일입니다. 날짜는 서울 기준 YYYY-MM-DD.",
      inputSchema: z.object({
        from: dateOnly.optional().describe("시작일(포함), 예: 2026-12-15"),
        to: dateOnly.optional().describe("종료일(포함), 예: 2026-12-21"),
        assignee: z.string().trim().min(1).max(50).optional().describe("담당자 이름(일부만 적어도 됨)"),
        keyword: z.string().trim().min(1).max(100).optional().describe("제목에 들어간 단어"),
        limit: z.number().int().min(1).max(200).optional().describe("최대 개수, 기본 100"),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ from, to, assignee, keyword, limit }) =>
      guarded(async () => {
        const start = from ?? seoulDay(Date.now());
        const end = to ?? addDays(start, 6);
        if (end < start) throw new SbeError("종료일(to)이 시작일(from)보다 빨라요.");

        const all = findEvents(await exportData(env, { from: start, to: end }));
        const items = all
          .filter((ev) => {
            const s = dayOf(ev.start);
            if (!s) return false;
            const e = dayOf(ev.end) ?? s;
            return s <= end && e >= start; // 기간과 겹치면 포함
          })
          .filter((ev) => !assignee || String(ev.assignee ?? "").includes(assignee))
          .filter((ev) => !keyword || String(ev.title ?? "").includes(keyword))
          .sort((a, b) => String(a.start).localeCompare(String(b.start)));

        const max = limit ?? 100;
        return {
          기간: `${start} ~ ${end}`,
          개수: items.length,
          ...(items.length > max ? { 안내: `앞의 ${max}개만 보여 줘요. 기간을 좁혀 주세요.` } : {}),
          일정: items.slice(0, max),
          ...(all.length === 0 ? { 참고: "export.json 에서 title·start 가 있는 일정 목록을 찾지 못했어요." } : {}),
        };
      }),
  );

  // 공통: 등록 전에 사용자에게 빈칸을 물어보라는 안내
  const ASK_FIRST =
    " [등록 전 꼭 지킬 것] 이 도구를 부르기 전에, 사용자가 말하지 않은 칸을 한 메시지에 모아 물어보세요." +
    " 고를 수 있는 칸은 객관식 보기(1, 2, 3…)로 물어보고, 모르는 칸은 '모름/비워 두기'를 고를 수 있게 해 주세요." +
    " 답을 받으면 채운 내용을 칸 이름과 함께 한 번 보여 주고, 사용자가 맞다고 하면 그때 등록하세요." +
    " 등록하면 회사 사람들에게 알림이 가니, 확인 없이 부르지 마세요.";

  const nameField = (label: string, max = 40) => z.string().trim().min(1).max(max, { message: `${label}은(는) ${max}자 이내로 적어 주세요.` });
  const shown = () => (byName ? `AI 비서(${byName})` : "AI 비서 (이 연결에는 이름이 없어요)");

  // 내 할 일 (사이트 홈 TO DO LIST = 구글 할 일). 브리핑에 같이 넣으라고 만든 읽기 전용 도구.
  server.registerTool(
    "list_todos",
    {
      title: "내 할 일 조회",
      description:
        "연결한 본인의 스베 사이트 홈 TO DO LIST(구글 할 일)를 읽어요. 아침 브리핑 때 일정과 같이 불러 주세요. 본인 것만 돌려주고 다른 사람 이름은 받지 않아요. 사이트를 마지막으로 열었던 때의 복사본이라 그 뒤에 바뀐 건 안 보일 수 있어요(응답의 updatedAt 을 같이 알려 주세요). 날짜가 있는 할 일만 있어요.",
      inputSchema: z.object({
        from: dateOnly.optional().describe("시작일(포함), 비우면 전체"),
        to: dateOnly.optional().describe("종료일(포함), 비우면 전체"),
        includeDone: z.boolean().optional().describe("끝낸 할 일도 포함할지, 기본 false"),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ from, to, includeDone }) =>
      guarded(async () => {
        if (!byName) throw new SbeError("이 연결에는 이름이 없어서 누구의 할 일인지 알 수 없어요. 연결을 다시 하면서 이름을 적어 주세요.");
        const r = (await todosOf(env, byName)) as { todos?: Array<{ title: string; date: string; done: boolean }>; updatedAt?: string; note?: string; error?: string };
        const todos = (Array.isArray(r.todos) ? r.todos : []).filter((t) => (includeDone || !t.done) && (!from || t.date >= from) && (!to || t.date <= to));
        return { 이름: byName, updatedAt: r.updatedAt ?? null, 개수: todos.length, 할일: todos.map((t) => ({ 날짜: t.date, 제목: t.title, 완료: t.done })), 안내: r.note ?? "" };
      }),
  );

  // 2) 현장 목록 (A/S 발주처명 고르기용)
  server.registerTool(
    "list_sites",
    {
      title: "스베 현장 목록",
      description:
        "사이트에 등록된 현장 목록(이름, 공사기간, 담당)을 봅니다. A/S 글의 '발주처명(현장)'을 고를 때 먼저 불러서, 사용자에게 현장 이름을 객관식 보기로 보여 주세요. keyword 로 이름을 좁힐 수 있어요.",
      inputSchema: z.object({
        keyword: z.string().trim().min(1).max(40).optional().describe("현장 이름에 들어간 단어"),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ keyword }) =>
      guarded(async () => {
        const data = (await exportData(env)) as { sites?: Array<Record<string, unknown>> };
        const sites = (Array.isArray(data?.sites) ? data.sites : [])
          .filter((x) => !keyword || String(x.name ?? "").includes(keyword))
          .map((x) => ({ id: x.id, 이름: x.name, 공사기간: x.period, 담당: x.manager }));
        return { 개수: sites.length, 현장: sites.slice(0, 100) };
      }),
  );

  // 3) 일정 등록
  server.registerTool(
    "create_event",
    {
      title: "스베 일정 등록",
      description:
        "스케줄 사이트의 회사 공유 캘린더에 일정을 하나 등록합니다. 사이트 '일정 추가' 양식의 칸: 제목(필수), 종일 여부, 시작, 끝, 담당자, 장소, 메모." +
        " start/end 는 서울 시간 YYYY-MM-DD(종일) 또는 YYYY-MM-DDTHH:mm. 시각을 모르면 종일인지 몇 시인지 물어보세요." +
        ASK_FIRST,
      inputSchema: z
        .object({
          title: nameField("제목", 100).describe("제목"),
          allDay: z.boolean().optional().describe("종일 일정이면 true. 비우면 start 에 시각이 없을 때 종일"),
          start: dateOrDateTime.describe("시작, 예: 2026-12-16 또는 2026-12-16T10:00"),
          end: dateOrDateTime.optional().describe("끝, 예: 2026-12-16T12:00. 비우면 시작과 같음"),
          assignee: z.string().trim().min(1).max(40).optional().describe("담당자 이름(여러 명이면 쉼표로)"),
          location: z.string().trim().min(1).max(200).optional().describe("장소"),
          memo: z.string().trim().min(1).max(2000).optional().describe("메모"),
        })
        .refine((v) => !v.end || v.end >= v.start, { message: "끝(end)이 시작(start)보다 빨라요.", path: ["end"] }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ title, allDay: allDayIn, start, end, assignee, location, memo }) =>
      guarded(async () => {
        const requestId = newRequestId();
        // 서울 시간으로 보내기 (안 붙이면 서버가 UTC 로 읽어 9시간 밀림)
        const allDay = allDayIn ?? !start.includes("T");
        const d = (v: string) => v.slice(0, 10);
        const kst = (v: string) => (v.includes("T") ? (v.length === 16 ? v + ":00" : v) + "+09:00" : v + "T00:00:00+09:00");
        const startKst = allDay ? d(start) + "T00:00:00+09:00" : kst(start);
        const endKst = allDay ? addDays(d(end ?? start), 1) + "T00:00:00+09:00" : kst(end ?? start);
        const body: Record<string, unknown> = { requestId, title, start: startKst, end: endKst, allDay };
        if (assignee) body.assignee = assignee;
        if (location) body.location = location;
        if (memo) body.description = memo;
        if (byName) body.byName = byName;
        const result = await postJson(env, "/agent/events", body);
        return { 결과: "일정을 등록했어요.", 표시이름: shown(), 보낸내용: body, 서버응답: result };
      }),
  );

  // 4) A/S 글
  server.registerTool(
    "create_as_post",
    {
      title: "스베 A/S 글 등록",
      description:
        "밴드 화면에 A/S 글을 등록합니다. 사이트 'A/S 글쓰기' 양식의 칸: 발주처명(현장), A/S 형태(예: 추가공사, 하자보수), A/S 예정일, 접수일(비우면 오늘), 발주처 담당자(이름 직함), 연락처, 요청내용(필수), 담당자(여러 명 가능)." +
        " 발주처명은 list_sites 로 현장 목록을 불러 객관식으로 고르게 하고, 목록에 없으면 직접 입력을 받으세요. A/S 형태도 1. 추가공사 2. 하자보수 3. 직접 입력 처럼 물어보세요." +
        ASK_FIRST,
      inputSchema: z.object({
        siteName: nameField("발주처명(현장)").describe("발주처명(현장) 이름"),
        siteId: z.string().trim().min(1).max(80).optional().describe("list_sites 에서 고른 현장의 id"),
        kind: z.string().trim().min(1).max(100).optional().describe("A/S 형태, 예: 추가공사, 하자보수"),
        plan: dateOnly.optional().describe("A/S 예정일 YYYY-MM-DD"),
        recv: dateOnly.optional().describe("접수일 YYYY-MM-DD, 비우면 오늘"),
        contact: z.string().trim().min(1).max(100).optional().describe("발주처 담당자, 예: 홍길동 과장"),
        phone: z.string().trim().min(1).max(100).optional().describe("연락처, 예: 010-1234-5678"),
        req: z.string().trim().min(1, { message: "요청내용을 적어 주세요." }).max(2000).describe("요청내용 (필수)"),
        owners: z.array(z.string().trim().min(1).max(20)).max(20).optional().describe("A/S 담당자 이름들, 예: [\"백승민\", \"김시영\"]"),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ siteName, siteId, kind, plan, recv, contact, phone, req, owners }) =>
      guarded(async () => {
        const form: Record<string, string> = { req, recv: recv ?? seoulDay(Date.now()) };
        if (kind) form.kind = kind;
        if (plan) form.plan = plan;
        if (contact) form.contact = contact;
        if (phone) form.phone = phone;
        const payload: Record<string, unknown> = { requestId: newRequestId(), cat: "as", siteName, form };
        if (siteId) payload.site = siteId;
        if (owners?.length) payload.owner = owners.join(", ");
        if (byName) payload.byName = byName;
        const result = await postJson(env, "/agent/posts", payload);
        return { 결과: "A/S 글을 등록했어요.", 표시이름: shown(), 보낸내용: payload, 서버응답: result };
      }),
  );

  // 5) 프로젝트 글
  server.registerTool(
    "create_project_post",
    {
      title: "스베 프로젝트 글 등록",
      description:
        "밴드 화면에 프로젝트 글을 등록합니다. 사이트 '프로젝트 글쓰기' 양식의 칸: 발주처명(필수), 형태(오피스/카페/병원/직접 입력), 현장 이름(필수, 예: ○○빌딩 3층 사무실), 위치(현장주소, 도로명), 상세주소, 평수(PY), 공사기간(시작일~준공일), 발주처 담당자, 연락처, 기타." +
        " 형태는 1. 오피스 2. 카페 3. 병원 4. 직접 입력 처럼 객관식으로 물어보세요." +
        ASK_FIRST,
      inputSchema: z
        .object({
          client: nameField("발주처명", 100).describe("발주처명 (필수)"),
          siteName: nameField("현장 이름").describe("현장 이름 (필수), 예: ○○빌딩 3층 사무실"),
          type: z.string().trim().min(1).max(100).optional().describe("형태: 오피스, 카페, 병원 또는 직접 입력"),
          address: z.string().trim().min(1).max(100).optional().describe("위치(현장주소), 도로명 주소"),
          addr2: z.string().trim().min(1).max(100).optional().describe("상세주소, 예: 3층 301호"),
          area: z.union([z.number().positive(), z.string().trim().min(1).max(20)]).optional().describe("평수(PY), 예: 45"),
          start: dateOnly.optional().describe("공사 시작일 YYYY-MM-DD"),
          end: dateOnly.optional().describe("준공일 YYYY-MM-DD"),
          contact: z.string().trim().min(1).max(100).optional().describe("발주처 담당자, 예: 홍길동 과장"),
          phone: z.string().trim().min(1).max(100).optional().describe("연락처"),
          etc: z.string().trim().min(1).max(2000).optional().describe("기타"),
        })
        .refine((v) => !v.start || !v.end || v.end >= v.start, { message: "준공일이 시작일보다 빨라요.", path: ["end"] }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ siteName, area, ...rest }) =>
      guarded(async () => {
        const form: Record<string, string> = {};
        for (const [k, v] of Object.entries(rest)) if (v) form[k] = String(v);
        if (area !== undefined) form.area = String(area);
        const payload: Record<string, unknown> = { requestId: newRequestId(), cat: "project", siteName, form };
        if (byName) payload.byName = byName;
        const result = await postJson(env, "/agent/posts", payload);
        return { 결과: "프로젝트 글을 등록했어요.", 표시이름: shown(), 보낸내용: payload, 서버응답: result };
      }),
  );

  // 6) 공지 글
  server.registerTool(
    "create_notice",
    {
      title: "스베 공지 등록",
      description: "밴드 화면에 공지 글을 등록합니다. 칸: 제목(필수), 내용(필수)." + ASK_FIRST,
      inputSchema: z.object({
        title: nameField("제목", 50).describe("제목"),
        text: z.string().trim().min(1, { message: "내용을 적어 주세요." }).max(5000).describe("내용"),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ title, text }) =>
      guarded(async () => {
        const payload: Record<string, unknown> = { requestId: newRequestId(), cat: "notice", title, text };
        if (byName) payload.byName = byName;
        const result = await postJson(env, "/agent/posts", payload);
        return { 결과: "공지를 등록했어요.", 표시이름: shown(), 보낸내용: payload, 서버응답: result };
      }),
  );

  return server;
}

/** /mcp (Streamable HTTP). OAuth 토큰 확인은 index.ts 의 OAuthProvider 가 먼저 합니다. */
export const mcpApiHandler = {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    // 승인할 때 적은 이름 (OAuthProvider 가 ctx.props 로 넘겨 줌). 예전 연결에는 없어요.
    const props = (ctx as unknown as { props?: { byName?: unknown } }).props;
    const byName = typeof props?.byName === "string" && props.byName.trim() ? props.byName.trim().slice(0, 20) : undefined;
    const handler = createMcpHandler(() => buildServer(env, byName), { route: "/mcp" });
    return handler(request, env, ctx);
  },
};
