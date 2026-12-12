import "server-only";
import { z } from "zod";
import { db } from "@/lib/db";
import { clipTitle, hasNul, isLengthMins, isPosterPath, VAULT_LIMITS, urlKey, type VaultKind } from "@/lib/fern/vault";
import { InvalidUrlError, previewLink, type LinkPreview } from "./link-preview";
import { getTitleDetails } from "./tmdb";
import { createVaultItem, findOrRestoreVaultDuplicate, type CreateResult, type VaultDuplicateKey } from "./vault";
import { takeQuota, withPreviewSlot } from "./vault-quota";

type DuplicateDeps = { duplicate?: typeof findOrRestoreVaultDuplicate };
type LinkDeps = DuplicateDeps & { preview?: (url: string) => Promise<LinkPreview> };
type TitleDeps = DuplicateDeps & { details?: typeof getTitleDetails };

const urlSchema = z.string().max(VAULT_LIMITS.url);
const titleSchema = z.string().trim().min(1).max(VAULT_LIMITS.title).refine((title) => !hasNul(title));
const titleInput = z.object({
  kind: z.enum(["MOVIE", "SERIES"]),
  tmdbId: z.number().int().positive().max(2_147_483_647),
}).strict();

/**
 * Cheap early exit before any outbound call: an existing match is returned as a duplicate
 * (restoring a finished item), and a full account is refused. createVaultItem stays the
 * atomic final check; this only avoids spending network on doomed saves, and never creates.
 */
async function precheck(userId: string, key: VaultDuplicateKey, deps: DuplicateDeps): Promise<CreateResult | null> {
  const found = await (deps.duplicate ?? findOrRestoreVaultDuplicate)(userId, key);
  if (found) return found;
  if (await db.vaultItem.count({ where: { userId } }) >= VAULT_LIMITS.items) return { status: "full" };
  return null;
}

export async function intakeLink(userId: string, url: string, deps: LinkDeps = {}): Promise<CreateResult | { status: "limited" | "invalid" }> {
  const parsed = urlSchema.safeParse(url);
  const key = parsed.success ? urlKey(parsed.data) : null;
  if (!parsed.success || !key) return { status: "invalid" };
  const early = await precheck(userId, { urlKey: key }, deps);
  if (early) return early;
  if (!(await takeQuota(userId, "preview"))) return { status: "limited" };
  let preview: LinkPreview | null;
  try {
    preview = await withPreviewSlot(userId, () => (deps.preview ?? previewLink)(url));
  } catch (error) {
    if (error instanceof InvalidUrlError) return { status: "invalid" };
    throw error;
  }
  if (!preview) return { status: "limited" };
  return createVaultItem(userId, {
    kind: preview.kind, title: clipTitle(preview.title) || clipTitle(preview.sourceHost), url, sourceHost: preview.sourceHost,
    imageUrl: preview.imageUrl ?? undefined, lengthMins: preview.lengthMins,
  });
}

export async function intakeTitle(
  userId: string, input: { kind: "MOVIE" | "SERIES"; tmdbId: number }, deps: TitleDeps = {},
): Promise<CreateResult | { status: "unavailable" | "limited" }> {
  const parsed = titleInput.safeParse(input);
  if (!parsed.success) return { status: "unavailable" };
  const { kind, tmdbId } = parsed.data;
  const early = await precheck(userId, { kind, tmdbId }, deps);
  if (early) return early;
  if (!(await takeQuota(userId, "tmdb"))) return { status: "limited" };
  let details: Awaited<ReturnType<typeof getTitleDetails>>;
  try { details = await (deps.details ?? getTitleDetails)(kind, tmdbId); } catch { return { status: "unavailable" }; }
  // Upstream metadata is optional: a value the Vault cannot store is dropped, never a reason to fail.
  try {
    return await createVaultItem(userId, {
      kind, tmdbId, title: clipTitle(details.title), year: details.year ?? undefined,
      lengthMins: isLengthMins(details.lengthMins) ? details.lengthMins : null,
      posterPath: isPosterPath(details.posterPath) ? details.posterPath : undefined,
    });
  } catch (error) {
    if (error instanceof z.ZodError) return { status: "unavailable" };
    throw error;
  }
}

export async function intakeText(userId: string, title: string, kind: VaultKind = "MOVIE"): Promise<CreateResult | { status: "invalid" }> {
  const parsed = titleSchema.safeParse(title);
  if (!parsed.success) return { status: "invalid" };
  return createVaultItem(userId, { kind, title: parsed.data });
}
