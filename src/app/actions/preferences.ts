"use server";

import { z } from "zod";
import type { HomeLook } from "@/lib/fern/home-look";
import { PALETTE_KEYS } from "@/lib/fern/palettes";
import { ACCENT_KEYS, USE_FOR } from "@/lib/fern/onboarding";
import { HIDEABLE_PAGES } from "@/lib/fern/sidebar";
import { keepHomeLook, saveAccent, saveHiddenPages, saveHomeLook, saveHomeOnToday, savePalette, savePreferences, saveUseFor, syncTimeZoneIfDefault, updateTimeZone } from "@/server/preferences";
import { requireUser } from "@/server/session";

const zoneSchema = z.string().min(1).max(64);

/** Returns true when the saved zone changed, so the caller can refresh anything computed from "today". */
export async function syncTimeZone(browserTimeZone: string): Promise<boolean> {
  const user = await requireUser();
  const parsed = zoneSchema.safeParse(browserTimeZone);
  if (!parsed.success) return false;
  return syncTimeZoneIfDefault(user.id, parsed.data);
}

const themeSchema = z.enum(["SYSTEM", "LIGHT", "DARK"]);
const orderSchema = z.array(z.string().max(20)).length(6);

export async function saveTheme(theme: string): Promise<void> {
  const user = await requireUser();
  await savePreferences(user.id, { theme: themeSchema.parse(theme) });
}

export async function saveWidgetOrder(order: string[]): Promise<void> {
  const user = await requireUser();
  await savePreferences(user.id, { widgetOrder: orderSchema.parse(order) });
}

export async function saveTimeZone(timeZone: string): Promise<void> {
  const user = await requireUser();
  await updateTimeZone(user.id, zoneSchema.parse(timeZone));
}

const useForSchema = z.array(z.enum(USE_FOR)).max(USE_FOR.length);

/** Saves which areas of life (and so which sidebar lists) the person uses. */
export async function saveUseForAction(useFor: string[]): Promise<void> {
  const user = await requireUser();
  await saveUseFor(user.id, useForSchema.parse(useFor));
}

const paletteSchema = z.enum(PALETTE_KEYS);

/** Saves the full theme (its colours for light and dark). */
export async function savePaletteAction(palette: string): Promise<void> {
  const user = await requireUser();
  await savePalette(user.id, paletteSchema.parse(palette));
}

const accentSchema = z.enum(ACCENT_KEYS);

/** Saves an accent over the theme's own ("violet" means the theme's accent shows). */
export async function saveAccentAction(accent: string): Promise<void> {
  const user = await requireUser();
  await saveAccent(user.id, accentSchema.parse(accent));
}

const hiddenSchema = z.array(z.enum(HIDEABLE_PAGES as [string, ...string[]])).max(HIDEABLE_PAGES.length);

/** Saves which pages are taken out of the sidebar. */
export async function saveHiddenPagesAction(pages: string[]): Promise<void> {
  const user = await requireUser();
  await saveHiddenPages(user.id, hiddenSchema.parse(pages));
}

/** Saves how the person's character in Virtual Home looks. */
export async function saveHomeLookAction(look: HomeLook): Promise<void> {
  const user = await requireUser();
  await saveHomeLook(user.id, look);
}

/** Keeps the usual character for someone who chose none, and returns the one that is stored. */
export async function keepHomeLookAction(): Promise<HomeLook> {
  return keepHomeLook((await requireUser()).id);
}

/** Shows or hides the window into Virtual Home on Today. Refused when someone else has signed in since the person chose. */
export async function saveHomeOnTodayAction(on: boolean, userId: string): Promise<void> {
  const user = await requireUser();
  if (user.id !== userId) throw new Error("Signed in as someone else");
  await saveHomeOnToday(user.id, z.boolean().parse(on));
}
