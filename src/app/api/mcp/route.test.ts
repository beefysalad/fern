import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
import type { McpArea } from "@/lib/fern/api-token";
import { config as proxyConfig } from "@/proxy";
import { createApiToken, revokeApiToken } from "@/server/api-tokens";
import { readTools } from "@/mcp/read-tools";
import { writeTools } from "@/mcp/write-tools";
import { DELETE, GET, POST } from "./route";

const URL_ = "http://localhost:3000/api/mcp";
const ACCEPT = "application/json, text/event-stream";
const ALL_AREAS: McpArea[] = ["sleep", "money", "vault", "pages"];

beforeEach(resetDb);
afterAll(() => testDb.$disconnect());

async function tokenFor(opts: Partial<{ canWrite: boolean; areas: McpArea[]; expiresInDays: 30 | 90 | null }> = {}, now?: Date) {
  const user = await makeUser();
  await testDb.preference.create({ data: { userId: user.id, timeZone: "America/Los_Angeles" } });
  const made = await createApiToken(user.id, { name: "Claude", canWrite: false, areas: ALL_AREAS, expiresInDays: null, ...opts }, now);
  return { userId: user.id, tokenId: made.id, token: made.token };
}

let nextId = 1;
function rpc(method: string, params: unknown, headers: Record<string, string>) {
  return POST(
    new Request(URL_, {
      method: "POST",
      headers: { "content-type": "application/json", accept: ACCEPT, ...headers },
      body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }),
    }),
  );
}
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

type ToolResult = { content: { type: string; text: string }[]; isError?: boolean };
async function json(res: Response) {
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toContain("application/json");
  return (await res.json()) as { result?: unknown; error?: { message: string } };
}
async function listNames(token: string): Promise<string[]> {
  const body = await json(await rpc("tools/list", {}, bearer(token)));
  return (body.result as { tools: { name: string }[] }).tools.map((t) => t.name).sort();
}
async function call(token: string, name: string, args: unknown): Promise<ToolResult> {
  const body = await json(await rpc("tools/call", { name, arguments: args }, bearer(token)));
  return body.result as ToolResult;
}

describe("/api/mcp: protocol", () => {
  it("initializes and lists only read tools for a read-only token", async () => {
    const { token } = await tokenFor();
    const init = await json(
      await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } }, bearer(token)),
    );
    expect(init.result).toMatchObject({ serverInfo: { name: "fern" }, capabilities: { tools: {} } });
    expect(await listNames(token)).toEqual(readTools.map((t) => t.name).sort());
    expect(await testDb.mcpCall.count()).toBe(0);
  });

  it("lists read and write tools but no area tools for a read+write token with no areas", async () => {
    const { token } = await tokenFor({ canWrite: true, areas: [] });
    const names = await listNames(token);
    expect(names).toEqual([...readTools, ...writeTools].filter((t) => t.area === null).map((t) => t.name).sort());
    for (const n of ["get_sleep", "get_money", "list_vault", "list_pages", "search_pages", "get_page", "create_page"]) expect(names).not.toContain(n);
    expect(names).toContain("add_task");
  });

  it("lists every tool for a full token, with JSON schemas for inputs", async () => {
    const { token } = await tokenFor({ canWrite: true });
    const body = await json(await rpc("tools/list", {}, bearer(token)));
    const tools = (body.result as { tools: { name: string; inputSchema: { type: string; properties?: Record<string, unknown> } }[] }).tools;
    expect(tools.map((t) => t.name).sort()).toEqual([...readTools, ...writeTools].map((t) => t.name).sort());
    const addTask = tools.find((t) => t.name === "add_task")!;
    expect(addTask.inputSchema.type).toBe("object");
    expect(Object.keys(addTask.inputSchema.properties ?? {})).toContain("title");
  });

  it("answers GET and DELETE with 405", async () => {
    for (const handler of [GET, DELETE]) {
      const res = await handler();
      expect(res.status).toBe(405);
      expect(res.headers.get("allow")).toBe("POST");
    }
  });

  it("serves a client that sends Accept: application/json, text/event-stream (Claude Code)", async () => {
    const { token } = await tokenFor();
    const res = await rpc("tools/list", {}, { ...bearer(token), accept: "application/json, text/event-stream" });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
  });

  it("is not matched by the proxy's cookie redirect", () => {
    expect(unstable_doesMiddlewareMatch({ config: proxyConfig, url: "/today" })).toBe(true);
    for (const url of ["/api/mcp", "/api/mcp/"]) expect(unstable_doesMiddlewareMatch({ config: proxyConfig, url })).toBe(false);
  });
});

describe("/api/mcp: authentication", () => {
  it("401s every bad credential before any tool runs, logging nothing", async () => {
    const good = await tokenFor({ canWrite: true });
    const revoked = await tokenFor({ canWrite: true });
    await revokeApiToken(revoked.userId, revoked.tokenId);
    const expired = await tokenFor({ canWrite: true, expiresInDays: 30 }, new Date(Date.now() - 31 * 86_400_000));
    const cases: Record<string, string>[] = [
      {},
      { authorization: "Basic x" },
      { authorization: `Basic ${good.token}` },
      { authorization: "Bearer" },
      { authorization: "Bearer garbage" },
      { authorization: "Bearer fern_" + "A".repeat(43) },
      bearer(revoked.token),
      bearer(expired.token),
    ];
    for (const headers of cases) {
      const res = await rpc("tools/call", { name: "add_task", arguments: { title: "Should not exist" } }, headers);
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "unauthorized" });
    }
    expect(await testDb.task.count()).toBe(0);
    expect(await testDb.mcpCall.count()).toBe(0);
  });
});

describe("/api/mcp: tools/call", () => {
  it("add_task creates the task for the token's user and logs the call without its arguments", async () => {
    const { token, tokenId, userId } = await tokenFor({ canWrite: true });
    const result = await call(token, "add_task", { title: "SECRET-buy-milk", description: "SECRET-2%" });
    expect(result.isError).toBeFalsy();
    const task = await testDb.task.findFirstOrThrow();
    expect(task).toMatchObject({ userId, title: "SECRET-buy-milk" });
    expect(JSON.parse(result.content[0].text)).toEqual({ id: task.id });
    const calls = await testDb.mcpCall.findMany();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ tokenId, tool: "add_task", ok: true });
    expect(JSON.stringify(calls)).not.toContain("SECRET");
  });

  it("refuses a tool the token lacks and writes nothing", async () => {
    const readOnly = await tokenFor({ canWrite: false });
    const noMoney = await tokenFor({ canWrite: true, areas: [] });
    for (const [token, name, args] of [
      [readOnly.token, "add_task", { title: "Nope" }],
      [noMoney.token, "add_bill", { name: "Netflix", amount: 15, dueDate: "2026-12-25" }],
      [noMoney.token, "get_money", {}],
    ] as const) {
      const result = await call(token, name, args);
      expect(result.isError).toBe(true);
      expect(result.content[0].text).toMatch(/not found/i);
    }
    expect(await testDb.task.count()).toBe(0);
    expect(await testDb.bill.count()).toBe(0);
    expect(await testDb.mcpCall.count()).toBe(0);
  });

  it("returns a validation failure as a plain-text MCP error and logs it ok:false", async () => {
    const { token, tokenId } = await tokenFor({ canWrite: true });
    const res = await rpc("tools/call", { name: "add_task", arguments: { title: "" } }, bearer(token));
    expect(res.status).toBe(200);
    const result = (await res.json()).result as ToolResult;
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/title/);
    expect(() => JSON.parse(result.content[0].text)).toThrow();
    expect(await testDb.task.count()).toBe(0);
    expect(await testDb.mcpCall.findMany()).toMatchObject([{ tokenId, tool: "add_task", ok: false }]);
  });

  it("returns a throwing tool's message as an MCP error, logged ok:false", async () => {
    const { token } = await tokenFor({ canWrite: true });
    const result = await call(token, "add_event", { title: "Backwards", date: "2026-12-10", start: "10:00", end: "09:00" });
    expect(result).toMatchObject({ isError: true, content: [{ type: "text", text: "An event must end after it starts" }] });
    expect(await testDb.event.count()).toBe(0);
    expect(await testDb.mcpCall.findMany()).toMatchObject([{ tool: "add_event", ok: false }]);
  });

  it("refuses the 121st call in a minute without running the tool", async () => {
    const { token, tokenId } = await tokenFor({ canWrite: true });
    const now = Date.now();
    await testDb.mcpCall.createMany({ data: Array.from({ length: 120 }, (_, i) => ({ tokenId, tool: "get_today", ok: true, at: new Date(now - 30_000 + i) })) });
    const result = await call(token, "add_task", { title: "Over the limit" });
    expect(result).toMatchObject({ isError: true, content: [{ type: "text", text: "Rate limit: 120 calls a minute" }] });
    expect(await testDb.task.count()).toBe(0);
    expect(await testDb.mcpCall.count()).toBe(120);
  });

  it("does not let a token for one user see or change another user's rows", async () => {
    const a = await tokenFor({ canWrite: true });
    const b = await tokenFor({ canWrite: true });
    await call(b.token, "add_task", { title: "B's private task" });
    const bTask = await testDb.task.findFirstOrThrow({ where: { userId: b.userId } });

    const listed = await call(a.token, "list_tasks", {});
    expect(listed.isError).toBeFalsy();
    expect(listed.content[0].text).not.toContain("B's private task");
    expect(listed.content[0].text).not.toContain(bTask.id);

    const done = await call(a.token, "complete_task", { id: bTask.id });
    expect(done.isError).toBe(true);
    expect((await testDb.task.findUniqueOrThrow({ where: { id: bTask.id } })).status).toBe(bTask.status);
    expect(await testDb.task.count({ where: { userId: a.userId } })).toBe(0);
  });
});
