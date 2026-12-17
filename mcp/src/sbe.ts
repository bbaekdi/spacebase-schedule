// sbe-band 백엔드(에이전트 API)를 부르는 작은 클라이언트.
// 열쇠(SBE_API_KEY)는 wrangler secret 으로만 받고, 응답·에러 메시지에 절대 넣지 않습니다.

export interface Env {
  OAUTH_KV: KVNamespace;
  SBE_API_BASE: string;
  SBE_API_KEY: string;
  APPROVAL_SECRET: string;
  /** (선택) sbe-band 서비스 바인딩 */
  SBE_BAND?: Fetcher;
}

/** 중복 방지용 requestId: 영문·숫자만, 27자 (규칙: 6~40자) */
export function newRequestId(): string {
  return "mcp" + crypto.randomUUID().replace(/-/g, "").slice(0, 24);
}

export class SbeError extends Error {}

function baseUrl(env: Env): string {
  return (env.SBE_API_BASE || "https://sbe-band.smbaek-1c4.workers.dev").replace(/\/+$/, "");
}

async function call(env: Env, path: string, init: RequestInit = {}): Promise<Response> {
  if (!env.SBE_API_KEY) {
    throw new SbeError("서버에 열쇠(SBE_API_KEY)가 설정되지 않았어요. wrangler secret put SBE_API_KEY 로 넣어 주세요.");
  }
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${env.SBE_API_KEY}`);
  headers.set("Accept", "application/json");
  const url = baseUrl(env) + path;
  const req = new Request(url, { ...init, headers });
  let res: Response;
  try {
    res = env.SBE_BAND ? await env.SBE_BAND.fetch(req) : await fetch(req);
  } catch {
    throw new SbeError("스케줄 서버(sbe-band)에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.");
  }
  if (!res.ok) throw new SbeError(await describeError(res));
  return res;
}

async function describeError(res: Response): Promise<string> {
  let detail = "";
  try {
    const text = (await res.text()).trim();
    if (text) {
      try {
        const j = JSON.parse(text) as Record<string, unknown>;
        detail = String(j.error ?? j.message ?? j.detail ?? text);
      } catch {
        detail = text;
      }
    }
  } catch {
    /* 무시 */
  }
  detail = detail.slice(0, 300);
  const tail = detail ? ` (서버 메시지: ${detail})` : "";
  switch (res.status) {
    case 400:
    case 422:
      return `입력값이 서버 형식과 맞지 않아요${tail}`;
    case 401:
      return "열쇠가 없거나 틀렸어요. SBE_API_KEY 값을 확인해 주세요.";
    case 403:
      return "이 열쇠로는 할 수 없는 작업이에요. 읽기 열쇠가 아닌 쓰기 열쇠인지 확인해 주세요.";
    case 404:
      return `요청한 주소를 서버에서 찾지 못했어요${tail}`;
    case 409:
      return `같은 요청이 이미 등록되어 있어요(중복 방지)${tail}`;
    case 429:
      return "요청이 너무 많아요. 잠시 후 다시 시도해 주세요.";
    default:
      return `스케줄 서버 오류(${res.status})${tail}`;
  }
}

// from/to(서울 기준 YYYY-MM-DD, to 는 그날 끝까지)를 주면 서버에 그 기간의 일정을 달라고 한다. 안 주면 서버 기본 기간(오늘 -30일 ~ +90일)
export async function exportData(env: Env, range?: { from: string; to: string }): Promise<unknown> {
  const q = range
    ? `?from=${encodeURIComponent(new Date(`${range.from}T00:00:00+09:00`).toISOString())}&to=${encodeURIComponent(new Date(new Date(`${range.to}T00:00:00+09:00`).getTime() + 864e5).toISOString())}`
    : "";
  const res = await call(env, "/agent/export.json" + q);
  try {
    return await res.json();
  } catch {
    throw new SbeError("export.json 을 읽었지만 JSON 형식이 아니에요.");
  }
}

// 연결한 본인의 사이트 할 일 복사본 (이름은 연결할 때 적은 이름만. 다른 사람 것은 못 부름)
export async function todosOf(env: Env, name: string): Promise<unknown> {
  const res = await call(env, "/agent/todos?name=" + encodeURIComponent(name));
  try {
    return await res.json();
  } catch {
    throw new SbeError("할 일 응답이 JSON 형식이 아니에요.");
  }
}

export async function postJson(env: Env, path: string, body: Record<string, unknown>): Promise<unknown> {
  const res = await call(env, path, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!text) return { ok: true };
  try {
    return JSON.parse(text);
  } catch {
    return { ok: true, response: text.slice(0, 500) };
  }
}

// ---- export.json 에서 일정 찾기 ----
// export.json 의 정확한 구조를 몰라도 되도록, title 과 start 를 가진 객체 배열을 모두 찾아 모읍니다.

export type EventLike = Record<string, unknown> & { title?: unknown; start?: unknown };

export function findEvents(data: unknown): EventLike[] {
  const out: EventLike[] = [];
  const seen = new Set<unknown>();
  const walk = (v: unknown, depth: number) => {
    if (depth > 6 || v === null || typeof v !== "object" || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) {
      for (const item of v) {
        if (item && typeof item === "object" && !Array.isArray(item) && "title" in item && "start" in item) {
          out.push(item as EventLike);
        } else {
          walk(item, depth + 1);
        }
      }
      return;
    }
    for (const child of Object.values(v as Record<string, unknown>)) walk(child, depth + 1);
  };
  walk(data, 0);
  return out;
}

/** "2026-12-15", "2026-12-15T10:00", ISO 문자열, 숫자(ms) → "YYYY-MM-DD" (서울 기준) */
export function dayOf(value: unknown): string | null {
  if (typeof value === "string") {
    const m = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(value)) return `${m[1]}-${m[2]}-${m[3]}`;
    const t = Date.parse(value);
    return Number.isNaN(t) ? null : seoulDay(t);
  }
  if (typeof value === "number" && Number.isFinite(value)) return seoulDay(value);
  return null;
}

export function seoulDay(ms: number): string {
  return new Date(ms + 9 * 3600 * 1000).toISOString().slice(0, 10);
}
