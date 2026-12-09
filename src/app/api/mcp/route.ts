import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { buildMcpServer } from "@/mcp/server";
import { authenticateBearer } from "@/server/api-tokens";
import { mcpChallenge } from "@/server/mcp-oauth";

// Not in proxy.ts's matcher: this route authenticates with a bearer (a fern_ API token or an OAuth access token),
// never the session cookie.

function bearerToken(request: Request): string | null {
  const match = /^Bearer\s+(\S+)\s*$/i.exec(request.headers.get("authorization") ?? "");
  return match ? match[1] : null;
}

// Each tools/call in a batch claims a rate-limit slot in its own transaction; cap how many one request can queue.
export const MAX_BATCH = 10;

const rpcError = (status: number, code: number, message: string) =>
  Response.json({ jsonrpc: "2.0", error: { code, message }, id: null }, { status });

export async function POST(request: Request): Promise<Response> {
  const auth = await authenticateBearer(bearerToken(request));
  // resource_metadata tells an MCP client where to start OAuth sign-in (RFC 9728). Unknown, expired and revoked
  // credentials of either kind get the same answer.
  if (!auth) return Response.json({ error: "unauthorized" }, { status: 401, headers: { "WWW-Authenticate": mcpChallenge() } });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return rpcError(400, -32700, "Parse error: invalid JSON");
  }
  if (Array.isArray(body) && body.length > MAX_BATCH) {
    return rpcError(400, -32600, `Invalid Request: a batch may hold at most ${MAX_BATCH} messages`);
  }

  // Stateless: a fresh server and transport per request, answering with one JSON body rather than a stream.
  const server = buildMcpServer(auth);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  try {
    await server.connect(transport);
    return await transport.handleRequest(request, { parsedBody: body });
  } finally {
    await server.close();
  }
}

// No sessions and no server-initiated stream, so the session GET and DELETE are not offered.
function methodNotAllowed(): Response {
  return Response.json(
    { jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed." }, id: null },
    { status: 405, headers: { Allow: "POST" } },
  );
}

export async function GET(): Promise<Response> {
  return methodNotAllowed();
}

export async function DELETE(): Promise<Response> {
  return methodNotAllowed();
}
