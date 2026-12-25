import { vi } from "vitest";

type Reply = { status?: number; body?: unknown; headers?: Record<string, string> };
export type Seen = { method: string; path: string; auth: string | null; body: unknown };

/** Stands in for GitHub. `answers` maps "GET /path" (without the paging) to an answer or to a function of the page asked for. */
export function fakeGithub(answers: Record<string, Reply | ((page: number, seen: Seen) => Reply | Promise<Reply>)>) {
  const seen: Seen[] = [];
  const fake = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const page = Number(url.searchParams.get("page") ?? 1);
    url.searchParams.delete("page");
    url.searchParams.delete("per_page");
    const path = url.pathname + (url.searchParams.size ? `?${url.searchParams}` : "");
    const method = init.method ?? "GET";
    const call = { method, path, auth: new Headers(init.headers).get("authorization"), body: init.body ? JSON.parse(String(init.body)) as unknown : null };
    seen.push(call);
    const found = answers[`${method} ${path}`];
    const { status = 200, body = null, headers } = typeof found === "function" ? await found(page, call) : found ?? { status: 404, body: { message: "Not Found" } };
    return new Response(status === 204 ? null : JSON.stringify(body), { status, headers });
  });
  vi.stubGlobal("fetch", fake);
  return seen;
}

export const TOKEN = "POST /login/oauth/access_token";
export const tokens = (name: string, expires_in = 28_800): Reply => ({ body: { access_token: `access-${name}`, expires_in, refresh_token: `refresh-${name}`, refresh_token_expires_in: 15_897_600 } });

export function setGithubEnv() {
  vi.stubEnv("GITHUB_APP_CLIENT_ID", "client");
  vi.stubEnv("GITHUB_APP_CLIENT_SECRET", "app-secret");
  vi.stubEnv("GITHUB_APP_SLUG", "fern-test");
}

export const issue = (number: number, over: Record<string, unknown> = {}) => ({
  number, title: `Issue ${number}`, body: `Text ${number}`, state: "open", state_reason: null, html_url: `https://github.com/me/app/issues/${number}`,
  closed_at: null, created_at: "2026-10-01T08:00:00Z", comments: 0, user: { login: "ana", type: "User" }, type: null, labels: [], ...over,
});
