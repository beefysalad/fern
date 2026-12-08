import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { buildMcpServer } from "@/mcp/server";
import { authenticateToken } from "@/server/api-tokens";

// Not in proxy.ts's matcher: this route authenticates with a bearer token, never the session cookie.

function bearerToken(request: Request): string | null {
  const match = /^Bearer\s+(\S+)\s*$/i.exec(request.headers.get("authorization") ?? "");
  return match ? match[1] : null;
}

export async function POST(request: Request): Promise<Response> {
  const auth = await authenticateToken(bearerToken(request));
  if (!auth) return Response.json({ error: "unauthorized" }, { status: 401 });

  // Stateless: a fresh server and transport per request, answering with one JSON body rather than a stream.
  const server = buildMcpServer(auth);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  try {
    await server.connect(transport);
    return await transport.handleRequest(request);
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
