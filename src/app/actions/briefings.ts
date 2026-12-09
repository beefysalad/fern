"use server";

import { z } from "zod";
import { BRIEFINGS_PAGE_TITLE, briefingToMarkdown, type BriefingView } from "@/lib/fern/briefing";
import { markdownToBlocks } from "@/lib/fern/markdown-blocks";
import {
  BriefingNotFoundError, claimItem, deleteBriefing, dismissBriefing, hasAssistantConnected, listBriefings, releaseItem, setItemHandled,
} from "@/server/briefings";
import { createPageUnder } from "@/server/pages";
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

/** First step of "+ Task": only the caller that gets claimed: true goes on to create the task. */
export async function claimBriefingItem(id: string, itemId: string): Promise<{ ok: true; claimed: boolean; briefing: BriefingView } | Rejected> {
  const u = await requireUser();
  try { return { ok: true, ...(await claimItem(u.id, idSchema.parse(id), idSchema.parse(itemId))) }; } catch (error) { return reject(error); }
}

export async function releaseBriefingItem(id: string, itemId: string): Promise<{ ok: true; briefing: BriefingView } | Rejected> {
  const u = await requireUser();
  try { return { ok: true, briefing: await releaseItem(u.id, idSchema.parse(id), idSchema.parse(itemId)) }; } catch (error) { return reject(error); }
}

export async function handleBriefingItem(id: string, itemId: string, handled: boolean): Promise<{ ok: true; briefing: BriefingView } | Rejected> {
  const u = await requireUser();
  try { return { ok: true, briefing: await setItemHandled(u.id, idSchema.parse(id), idSchema.parse(itemId), z.boolean().parse(handled)) }; } catch (error) { return reject(error); }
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
  const { id: pageId } = await createPageUnder(u.id, BRIEFINGS_PAGE_TITLE, { title: briefing.title, doc });
  return { pageId };
}
