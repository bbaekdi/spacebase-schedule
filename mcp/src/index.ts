import {
  AuthorizationError,
  CimdFetchError,
  OAuthProvider,
  type ConsentDescription,
  type OAuthHelpers,
} from "@cloudflare/workers-oauth-provider";
import { mcpApiHandler } from "./mcp";
import type { Env } from "./sbe";

// 1인용 커넥터라 승인한 사람은 항상 '주인' 한 명입니다.
const OWNER_ID = "owner";
const SCOPE = "mcp";

// 승인 비밀번호를 연속으로 틀리면 잠시 막기 (IP 기준, 10분에 5번)
const MAX_FAILS = 5;
const LOCK_SECONDS = 600;

type EnvWithOAuth = Env & { OAUTH_PROVIDER: OAuthHelpers };

const escape = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function html(body: string, init: { status?: number; headers?: Headers } = {}): Response {
  const headers = init.headers ?? new Headers();
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  return new Response(
    `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>스베 스케줄 커넥터</title>
<style>
body{font-family:-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;background:#f5f5f4;color:#1c1917;margin:0;padding:24px}
.card{max-width:440px;margin:40px auto;background:#fff;border-radius:14px;padding:28px;box-shadow:0 1px 3px rgba(0,0,0,.08)}
h1{font-size:20px;margin:0 0 12px}p{line-height:1.6;margin:8px 0}.muted{color:#78716c;font-size:14px}
.warn{background:#fef3c7;padding:10px 12px;border-radius:8px;font-size:14px}.err{background:#fee2e2;padding:10px 12px;border-radius:8px;font-size:14px}
input[type=password]{width:100%;box-sizing:border-box;padding:12px;border:1px solid #d6d3d1;border-radius:8px;font-size:16px;margin:12px 0}
.row{display:flex;gap:8px}button{flex:1;padding:12px;border-radius:8px;border:0;font-size:15px;cursor:pointer}
.ok{background:#1c1917;color:#fff}.no{background:#e7e5e4;color:#1c1917}
</style></head><body><div class="card">${body}</div></body></html>`,
    { status: init.status ?? 200, headers },
  );
}

function consentPage(d: ConsentDescription, handle: string, error?: string, name = ""): string {
  const origin = d.clientDomain
    ? `<strong>${escape(d.clientDomain)}</strong>에서 배포한 앱이에요.`
    : "스스로 등록한 앱이라 이름은 확인되지 않았어요.";
  return `<h1>${escape(d.clientName)} 연결을 허용할까요?</h1>
<p>${origin}</p>
<p>허용하면 이 앱이 스베 스케줄 사이트의 <strong>일정을 읽고, 일정과 글을 등록</strong>할 수 있어요.</p>
<p class="muted">연결 정보는 <strong>${escape(d.redirectHost)}</strong>(으)로 보내져요.</p>
${d.redirectIsLoopback ? '<p class="warn">내 컴퓨터의 앱으로 보내는 요청이에요. 방금 직접 연결을 시작한 경우에만 허용하세요.</p>' : ""}
${error ? `<p class="err">${escape(error)}</p>` : ""}
<form method="post">
  <input type="hidden" name="handle" value="${escape(handle)}">
  <label for="byName" class="muted">내 이름 (사이트에 "AI 비서(이름)"으로 표시돼요)</label>
  <input id="byName" type="text" name="byName" maxlength="20" required autocomplete="name" value="${escape(name)}">
  <label for="secret" class="muted">배포할 때 정한 승인 비밀번호(APPROVAL_SECRET)</label>
  <input id="secret" type="password" name="secret" autocomplete="current-password" autofocus>
  <div class="row">
    <button class="no" name="decision" value="deny">거절</button>
    <button class="ok" name="decision" value="approve">허용</button>
  </div>
</form>`;
}

function retryPage(handle: string, error: string, name = ""): string {
  return `<h1>승인 비밀번호 확인</h1>
<p class="err">${escape(error)}</p>
<form method="post">
  <input type="hidden" name="handle" value="${escape(handle)}">
  <label for="byName" class="muted">내 이름 (사이트에 "AI 비서(이름)"으로 표시돼요)</label>
  <input id="byName" type="text" name="byName" maxlength="20" required autocomplete="name" value="${escape(name)}">
  <input type="password" name="secret" autocomplete="current-password" autofocus aria-label="승인 비밀번호">
  <div class="row">
    <button class="no" name="decision" value="deny">거절</button>
    <button class="ok" name="decision" value="approve">허용</button>
  </div>
</form>`;
}

/** 길이가 달라도 시간 차이가 나지 않게 비교 */
async function secretMatches(given: string, expected: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(given)),
    crypto.subtle.digest("SHA-256", enc.encode(expected)),
  ]);
  return crypto.subtle.timingSafeEqual(a, b);
}

function clientIp(request: Request): string {
  return request.headers.get("CF-Connecting-IP") ?? "unknown";
}

async function isLocked(env: Env, ip: string): Promise<boolean> {
  const n = Number((await env.OAUTH_KV.get(`approval-fail:${ip}`)) ?? "0");
  return n >= MAX_FAILS;
}

async function recordFail(env: Env, ip: string): Promise<void> {
  const key = `approval-fail:${ip}`;
  const n = Number((await env.OAUTH_KV.get(key)) ?? "0") + 1;
  await env.OAUTH_KV.put(key, String(n), { expirationTtl: LOCK_SECONDS });
}

async function handleAuthorize(request: Request, env: EnvWithOAuth): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;

  if (request.method === "GET") {
    const authRequest = await oauth.parseAuthRequest(request);
    const details = await oauth.describeConsent(authRequest);
    const consent = await oauth.beginConsent(authRequest);
    return html(consentPage(details, consent.handle), { headers: consent.headers });
  }

  if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405 });

  const form = await request.formData();
  const handle = String(form.get("handle") ?? "");

  if (form.get("decision") !== "approve") {
    const denied = await oauth.denyConsent(request, handle);
    return new Response(null, { status: 302, headers: denied.headers });
  }

  if (!env.APPROVAL_SECRET || env.APPROVAL_SECRET.length < 16) {
    return html("<h1>설정이 끝나지 않았어요</h1><p>APPROVAL_SECRET 을 16자 이상으로 wrangler secret put 해 주세요.</p>", { status: 500 });
  }

  const ip = clientIp(request);
  if (await isLocked(env, ip)) {
    return html("<h1>잠시 막혔어요</h1><p>비밀번호를 여러 번 틀려서 10분 동안 승인할 수 없어요. 잠시 후 Claude Duet에서 연결을 다시 시작해 주세요.</p>", { status: 429 });
  }

  const byName = String(form.get("byName") ?? "").trim().slice(0, 20);
  const secret = String(form.get("secret") ?? "");
  if (!(await secretMatches(secret, env.APPROVAL_SECRET))) {
    await recordFail(env, ip);
    // handle 은 아직 쓰지 않았으니 같은 화면에서 다시 입력받습니다.
    const headers = new Headers({ "X-Frame-Options": "DENY", "Content-Security-Policy": "frame-ancestors 'none'" });
    return html(retryPage(handle, "승인 비밀번호가 틀렸어요. 다시 입력해 주세요.", byName), { status: 401, headers });
  }
  if (!byName) {
    const headers = new Headers({ "X-Frame-Options": "DENY", "Content-Security-Policy": "frame-ancestors 'none'" });
    return html(retryPage(handle, "이름을 적어 주세요.", byName), { status: 400, headers });
  }

  const approved = await oauth.approveConsent(request, handle, { scope: [SCOPE] });
  const { redirectTo } = await oauth.completeAuthorization({
    request: approved.request,
    userId: OWNER_ID,
    metadata: { approvedAt: new Date().toISOString() },
    scope: [SCOPE],
    props: { userId: OWNER_ID, byName },
  });
  approved.headers.set("Location", redirectTo);
  return new Response(null, { status: 302, headers: approved.headers });
}

const defaultHandler = {
  async fetch(request: Request, env: EnvWithOAuth): Promise<Response> {
    const url = new URL(request.url);
    try {
      if (url.pathname === "/authorize") return await handleAuthorize(request, env);
    } catch (error) {
      if (error instanceof AuthorizationError && error.redirectTo) {
        return Response.redirect(error.redirectTo, 302);
      }
      if (error instanceof AuthorizationError || error instanceof CimdFetchError) {
        const message =
          error instanceof AuthorizationError
            ? `요청을 처리할 수 없어요: ${error.description}`
            : "연결을 요청한 앱을 확인하지 못했어요.";
        return html(`<h1>연결하지 못했어요</h1><p>${escape(message)}</p><p class="muted">Claude Duet에서 연결을 처음부터 다시 시작해 주세요.</p>`, { status: 400 });
      }
      throw error;
    }

    if (url.pathname === "/") {
      return html(
        `<h1>스베 스케줄 MCP 커넥터</h1><p>정상 작동 중이에요.</p><p class="muted">Claude Duet 커넥터 주소: <strong>${escape(url.origin)}/mcp</strong></p>`,
      );
    }
    return new Response("Not Found", { status: 404 });
  },
};

// OAuthProvider 는 resource 주소(https://…/mcp)가 필요해서, 들어온 요청의 주소로 한 번 만들어 둡니다.
const providers = new Map<string, OAuthProvider<Env>>();

function providerFor(origin: string): OAuthProvider<Env> {
  let p = providers.get(origin);
  if (!p) {
    p = new OAuthProvider<Env>({
      apiRoute: "/mcp",
      apiHandler: mcpApiHandler,
      defaultHandler: defaultHandler as unknown as ExportedHandler<Env>,
      authorizeEndpoint: "/authorize",
      tokenEndpoint: "/oauth/token",
      clientRegistrationEndpoint: "/oauth/register",
      clientIdMetadataDocumentEnabled: true,
      scopesSupported: [SCOPE, "offline_access"],
      requiredScopes: [SCOPE],
      resourceMetadata: {
        resource: `${origin}/mcp`,
        authorization_servers: [origin],
        bearer_methods_supported: ["header"],
        resource_name: "스베 스케줄",
      },
    });
    providers.set(origin, p);
  }
  return p;
}

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const origin = new URL(request.url).origin.toLowerCase();
    return providerFor(origin).fetch(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
