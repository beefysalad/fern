"use server";

import { z } from "zod";
import { MCP_AREAS } from "@/lib/fern/api-token";
import { createApiToken, listApiTokens, revokeApiToken } from "@/server/api-tokens";
import { recentCalls } from "@/server/mcp-audit";
import { requireUser } from "@/server/session";

const createSchema = z.object({
  name: z.string().trim().min(1).max(60),
  canWrite: z.boolean(),
  areas: z.array(z.enum(MCP_AREAS)).max(MCP_AREAS.length).transform((a) => [...new Set(a)]),
  expiresInDays: z.union([z.literal(30), z.literal(90), z.null()]),
});
export type CreateTokenInput = z.input<typeof createSchema>;

const idSchema = z.string().min(1).max(128);

/** The only place a plain token ever leaves the server: it is returned once and never stored. */
export async function createTokenAction(input: CreateTokenInput): Promise<{ id: string; token: string }> {
  const user = await requireUser();
  return createApiToken(user.id, createSchema.parse(input));
}
export async function listTokensAction() {
  const user = await requireUser();
  return listApiTokens(user.id);
}
export async function revokeTokenAction(id: string): Promise<void> {
  const user = await requireUser();
  await revokeApiToken(user.id, idSchema.parse(id));
}
export async function tokenActivityAction(id: string) {
  const user = await requireUser();
  return recentCalls(user.id, { tokenId: idSchema.parse(id) }, 20);
}
