"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { MCP_AREAS } from "@/lib/fern/api-token-shape";
import { approveConsent } from "@/server/oauth-consent";
import { getSessionUser } from "@/server/session";

/** Where to send the browser next (the app's callback, with a code or an error), or what went wrong. */
export type ConsentResult = { url: string } | { error: string };

// The signed request the provider put on the consent page's address. The provider checks its signature and expiry.
const oauthQuery = z.string().min(1).max(4096);
const allowSchema = z.object({
  oauthQuery,
  canWrite: z.boolean(),
  areas: z.array(z.enum(MCP_AREAS)).max(MCP_AREAS.length).transform((a) => [...new Set(a)]),
});

const SIGNED_OUT = "You are signed out. Sign in again, then start the connection again from your app.";
const EXPIRED = "This request has expired or is not valid. Start the connection again from your app.";

async function consent(body: { accept: boolean; scope?: string; oauth_query: string }): Promise<ConsentResult> {
  try {
    const res = await auth.api.oauth2Consent({ body, headers: await headers() });
    return typeof res?.url === "string" ? { url: res.url } : { error: EXPIRED };
  } catch {
    return { error: EXPIRED };
  }
}

/** Allow: grants what the user chose, never more than the app asked for, and sends them back to the app with a code. */
export async function allowConsentAction(input: z.input<typeof allowSchema>): Promise<ConsentResult> {
  const user = await getSessionUser();
  if (!user) return { error: SIGNED_OUT };
  const parsed = allowSchema.safeParse(input);
  if (!parsed.success) return { error: EXPIRED };
  const query = new URLSearchParams(parsed.data.oauthQuery);
  const clientId = query.get("client_id");
  if (!clientId) return { error: EXPIRED };
  let scope: string;
  try {
    ({ scope } = await approveConsent(user.id, {
      clientId,
      requestedScopes: (query.get("scope") ?? "").split(" ").filter(Boolean),
      chosen: { canWrite: parsed.data.canWrite, areas: parsed.data.areas },
    }));
  } catch (error) {
    return { error: error instanceof Error ? error.message : EXPIRED };
  }
  return consent({ accept: true, scope, oauth_query: parsed.data.oauthQuery });
}

/** Cancel: the app gets an access_denied error and nothing is stored. */
export async function denyConsentAction(input: { oauthQuery: string }): Promise<ConsentResult> {
  const user = await getSessionUser();
  if (!user) return { error: SIGNED_OUT };
  const parsed = oauthQuery.safeParse(input?.oauthQuery);
  if (!parsed.success) return { error: EXPIRED };
  return consent({ accept: false, oauth_query: parsed.data });
}
