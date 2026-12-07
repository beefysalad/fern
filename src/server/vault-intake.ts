import { z } from "zod";
import { db } from "@/lib/db";
import { VAULT_LIMITS, urlKey } from "@/lib/fern/vault";
import { previewLink, type LinkPreview } from "./link-preview";
import { getTitleDetails } from "./tmdb";
import { createVaultItem, type CreateResult } from "./vault";
import { takeQuota, withPreviewSlot } from "./vault-quota";

type LinkDeps = { preview?: (url: string) => Promise<LinkPreview> };
type TitleDeps = { details?: typeof getTitleDetails };

const urlSchema = z.string().max(VAULT_LIMITS.url);
const titleSchema = z.string().trim().min(1).max(VAULT_LIMITS.title);
const titleInput = z.object({
  kind: z.enum(["MOVIE", "SERIES"]),
  tmdbId: z.number().int().positive().max(2_147_483_647),
}).strict();

/**
 * Cheap early exit before any outbound call: an existing match is returned as a duplicate
 * (restoring a finished item), and a full account is refused. createVaultItem stays the
 * atomic final check; this only avoids spending network on doomed saves.
 */
async function precheck(
  userId: string, match: { key: string } | { kind: "MOVIE" | "SERIES"; tmdbId: number }, placeholder: Parameters<typeof createVaultItem>[1],
): Promise<CreateResult | null> {
  const where = "key" in match ? { userId, urlKey: match.key } : { userId, kind: match.kind, tmdbId: match.tmdbId };
  if (await db.vaultItem.findFirst({ where, select: { id: true } })) return createVaultItem(userId, placeholder);
  if (await db.vaultItem.count({ where: { userId } }) >= VAULT_LIMITS.items) return { status: "full" };
  return null;
}

export async function intakeLink(userId: string, url: string, deps: LinkDeps = {}): Promise<CreateResult | { status: "limited" | "invalid" }> {
  const parsed = urlSchema.safeParse(url);
  const key = parsed.success ? urlKey(parsed.data) : null;
  if (!parsed.success || !key) return { status: "invalid" };
  const early = await precheck(userId, { key }, { kind: "ARTICLE", title: new URL(url).hostname, url });
  if (early) return early;
  if (!(await takeQuota(userId, "preview"))) return { status: "limited" };
  let preview: LinkPreview | null;
  try {
    preview = await withPreviewSlot(userId, () => (deps.preview ?? previewLink)(url));
  } catch (error) {
    if (error instanceof Error && error.message === "Invalid URL") return { status: "invalid" };
    throw error;
  }
  if (!preview) return { status: "limited" };
  return createVaultItem(userId, {
    kind: preview.kind, title: preview.title, url, sourceHost: preview.sourceHost,
    imageUrl: preview.imageUrl ?? undefined, lengthMins: preview.lengthMins,
  });
}

export async function intakeTitle(
  userId: string, input: { kind: "MOVIE" | "SERIES"; tmdbId: number }, deps: TitleDeps = {},
): Promise<CreateResult | { status: "unavailable" | "limited" }> {
  const parsed = titleInput.safeParse(input);
  if (!parsed.success) return { status: "unavailable" };
  const { kind, tmdbId } = parsed.data;
  const early = await precheck(userId, { kind, tmdbId }, { kind, title: "Title", tmdbId });
  if (early) return early;
  if (!(await takeQuota(userId, "tmdb"))) return { status: "limited" };
  let details: Awaited<ReturnType<typeof getTitleDetails>>;
  try { details = await (deps.details ?? getTitleDetails)(kind, tmdbId); } catch { return { status: "unavailable" }; }
  return createVaultItem(userId, {
    kind, tmdbId, title: details.title, year: details.year ?? undefined,
    lengthMins: details.lengthMins, posterPath: details.posterPath ?? undefined,
  });
}

export async function intakeText(userId: string, title: string): Promise<CreateResult | { status: "invalid" }> {
  const parsed = titleSchema.safeParse(title);
  if (!parsed.success) return { status: "invalid" };
  return createVaultItem(userId, { kind: "MOVIE", title: parsed.data });
}
