"use server";

import { z } from "zod";
import { VAULT_LIMITS } from "@/lib/fern/vault";
import { requireUser } from "@/server/session";
import { searchTitles, type TitleHit } from "@/server/tmdb";
import { deleteVaultItem, listVault, setDefaultWatchLink, setVaultDone, updateVaultItem, VaultKindLockedError, VaultNotFoundError, type VaultPatch } from "@/server/vault";
import { intakeLink, intakeText, intakeTitle, type IntakeOptions } from "@/server/vault-intake";
import { takeQuota } from "@/server/vault-quota";

type Rejected = { ok: false; rejected: "invalid" | "missing" };
type VaultItem = Awaited<ReturnType<typeof setVaultDone>>;

const querySchema = z.string().max(100);
const idSchema = z.string().min(1).max(64);
const titleInput = z.object({ kind: z.enum(["MOVIE", "SERIES"]), tmdbId: z.number().int().positive().max(2_147_483_647) }).strict();
const patchInput = z.object({
  title: z.string().max(VAULT_LIMITS.title * 4).optional(),
  lengthMins: z.number().nullable().optional(),
  kind: z.enum(["MOVIE", "SERIES", "VIDEO", "ARTICLE"]).optional(),
  note: z.string().max(VAULT_LIMITS.note * 4).nullable().optional(),
  favorite: z.boolean().optional(),
  watching: z.boolean().optional(),
  season: z.number().nullable().optional(),
  episode: z.number().nullable().optional(),
  watchLinks: z.array(z.object({
    label: z.string().max(VAULT_LIMITS.watchLabel * 4).nullish().transform((value) => value ?? null),
    url: z.string().max(VAULT_LIMITS.url * 4),
  }).strict()).max(VAULT_LIMITS.watchLinks * 4).optional(),
}).strict();

export async function fetchVault() { const u = await requireUser(); return listVault(u.id); }

export async function searchVaultTitles(query: string): Promise<{ ok: true; hits: TitleHit[] } | { ok: false; reason: "unavailable" | "limited" }> {
  const u = await requireUser();
  const q = querySchema.safeParse(query);
  if (!q.success || q.data.trim().length < 2) return { ok: true, hits: [] };
  if (!(await takeQuota(u.id, "tmdb"))) return { ok: false, reason: "limited" };
  try { return { ok: true, hits: await searchTitles(q.data) }; } catch { return { ok: false, reason: "unavailable" }; }
}

export async function saveVaultLink(url: string, opts?: IntakeOptions) { const u = await requireUser(); return intakeLink(u.id, url, {}, opts); }

export async function saveVaultTitle(input: { kind: "MOVIE" | "SERIES"; tmdbId: number }, opts?: IntakeOptions) {
  const u = await requireUser();
  const parsed = titleInput.safeParse(input);
  if (!parsed.success) return { status: "unavailable" as const };
  return intakeTitle(u.id, parsed.data, {}, opts);
}

const kindInput = z.enum(["MOVIE", "SERIES", "VIDEO", "ARTICLE"]);
/** A title typed by hand, saved as the type the person picked (Movie when none is given). */
export async function saveVaultText(title: string, kind?: "MOVIE" | "SERIES" | "VIDEO" | "ARTICLE", opts?: IntakeOptions) {
  const u = await requireUser();
  const picked = kindInput.safeParse(kind ?? "MOVIE");
  if (!picked.success) return { status: "invalid" as const };
  return intakeText(u.id, title, picked.data, opts);
}

/** Failures that can never succeed come back as results; anything unexpected is rethrown (Next hides its message in production). */
function reject(error: unknown): Rejected {
  if (error instanceof z.ZodError) return { ok: false, rejected: "invalid" };
  if (error instanceof VaultNotFoundError) return { ok: false, rejected: "missing" };
  if (error instanceof VaultKindLockedError) return { ok: false, rejected: "invalid" };
  throw error;
}

export async function markVaultDone(id: string, done: boolean): Promise<{ ok: true; item: VaultItem } | Rejected> {
  const u = await requireUser();
  try { return { ok: true, item: await setVaultDone(u.id, id, done) }; } catch (error) { return reject(error); }
}

export async function editVaultItem(id: string, patch: VaultPatch): Promise<{ ok: true; item: VaultItem } | Rejected> {
  const u = await requireUser();
  try {
    const shape = patchInput.parse(patch);
    return { ok: true, item: await updateVaultItem(u.id, idSchema.parse(id), shape) };
  } catch (error) { return reject(error); }
}

export async function setVaultWatchLink(id: string, url: string | null): Promise<{ ok: true; item: VaultItem } | Rejected> {
  const u = await requireUser();
  try {
    return { ok: true, item: await setDefaultWatchLink(u.id, idSchema.parse(id), url) };
  } catch (error) { return reject(error); }
}

export async function removeVaultItem(id: string): Promise<{ ok: true } | Rejected> {
  const u = await requireUser();
  try { await deleteVaultItem(u.id, id); return { ok: true }; } catch (error) { return reject(error); }
}
