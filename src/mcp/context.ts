import type { z } from "zod";
import { db } from "@/lib/db";
import type { McpArea } from "@/lib/fern/api-token";
import type { McpAuth } from "@/server/api-tokens";
import type { Actor } from "@/server/tickets";

export type { McpAuth };

/** One MCP tool as plain data: the server (Task 6) registers these; nothing here imports the MCP SDK. */
export type ToolDef = {
  name: string;
  description: string;
  /** The token area that must be granted to call the tool; null means any token. */
  area: McpArea | null;
  write: boolean;
  /** True for a tool that changes or clears data that was already there; add-only tools leave it off. */
  destructive?: boolean;
  input: z.ZodRawShape;
  /** True when every message of the tool's schemas is a sentence for the person, so the first one is shown as it is. */
  plainMessages?: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  run: (auth: McpAuth, args: any) => Promise<unknown>;
};

/** The assistant behind a call, by the name of its token or app when Fern knows it. */
export async function actorOf({ userId, key }: McpAuth): Promise<Actor> {
  const name = "tokenId" in key
    ? (await db.apiToken.findFirst({ where: { id: key.tokenId, userId }, select: { name: true } }))?.name
    : (await db.oauthConsent.findFirst({ where: { id: key.grantId, userId }, select: { client: { select: { name: true } } } }))?.client.name;
  return { kind: "ASSISTANT", name: name?.trim() || null };
}
