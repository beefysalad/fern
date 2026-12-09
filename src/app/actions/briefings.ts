"use server";

import { z } from "zod";
import { BRIEFINGS_PAGE_TITLE, briefingToMarkdown, findBriefingsParent, type BriefingView } from "@/lib/fern/briefing";
import { markdownToBlocks } from "@/lib/fern/markdown-blocks";
import {
  BriefingNotFoundError, deleteBriefing, dismissBriefing, hasAssistantConnected, listBriefings, markItemTasked,
} from "@/server/briefings";
import { createPage, listPageTree, savePage } from "@/server/pages";
import { requireUser } from "@/server/session";

type Rejected = { ok: false; rejected: "invalid" | "missing" };

const idSchema = z.string().min(1).max(64);

export async function fetchBriefings(): Promise<{ briefings: BriefingView[]; assistantConnected: boolean }> {
  const u = await requireUser();
  const [briefings, assistantConnected] = await Promise.all([listBriefings(u.id), hasAssistantConnected(u.id)]);
  return { briefings, assistantConnected };
}

/** Failures that can never succeed come back as results; anything unexpected is rethrown. */
function reject(error: unknown): Rejected {
  if (error instanceof z.ZodError) return { ok: false, rejected: "invalid" };
  if (error instanceof BriefingNotFoundError) return { ok: false, rejected: "missing" };
  throw error;
}

export async function hideBriefing(id: string): Promise<{ ok: true; briefing: BriefingView } | Rejected> {
  const u = await requireUser();
  try { return { ok: true, briefing: await dismissBriefing(u.id, idSchema.parse(id)) }; } catch (error) { return reject(error); }
}

export async function taskedBriefingItem(id: string, itemId: string): Promise<{ ok: true; briefing: BriefingView } | Rejected> {
  const u = await requireUser();
  try { return { ok: true, briefing: await markItemTasked(u.id, idSchema.parse(id), idSchema.parse(itemId)) }; } catch (error) { return reject(error); }
}

export async function removeBriefing(id: string): Promise<{ ok: true } | Rejected> {
  const u = await requireUser();
  try { await deleteBriefing(u.id, idSchema.parse(id)); return { ok: true }; } catch (error) { return reject(error); }
}

/** Saves the briefing as a page under the top-level Briefings page, which is created the first time. A missing briefing throws. */
export async function briefingAsPage(id: string): Promise<{ pageId: string }> {
  const u = await requireUser();
  const briefing = (await listBriefings(u.id)).find((b) => b.id === idSchema.parse(id));
  if (!briefing) throw new BriefingNotFoundError();
  // Everything that can fail on the content fails here, before a page exists.
  const doc = markdownToBlocks(briefingToMarkdown(briefing));
  const parentId = findBriefingsParent(await listPageTree(u.id)) ?? (await createPage(u.id, { title: BRIEFINGS_PAGE_TITLE })).id;
  const { id: pageId } = await createPage(u.id, { title: briefing.title, parentId });
  const saved = await savePage(u.id, pageId, { doc, baseRevision: 1, saveId: crypto.randomUUID() });
  if (!saved.ok) throw new Error("The page was created but its content could not be saved");
  return { pageId };
}
