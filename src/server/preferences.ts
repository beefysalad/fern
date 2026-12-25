import "server-only";
import { db } from "@/lib/db";
import { DEFAULT_ORDER, normalizeWidgetOrder } from "@/lib/fern/data";
import { cleanLook, USUAL_LOOK, type HomeLook } from "@/lib/fern/home-look";
import { cleanIntrosSeen, type IntroPage } from "@/lib/fern/intros";
import { cleanHiddenPages, HIDEABLE_PAGES, type SidebarKey } from "@/lib/fern/sidebar";
import { cleanPalette, parsePalette, type PaletteKey } from "@/lib/fern/palettes";
import { ACCENT_KEYS, cleanUseFor, USE_FOR, type AccentKey, type UseFor } from "@/lib/fern/onboarding";

export type ThemeSetting = "SYSTEM" | "LIGHT" | "DARK";
export type Preferences = {
  timeZone: string;
  theme: ThemeSetting;
  widgetOrder: string[];
  monthlyBudgetCents: number;
  accent: AccentKey;
  /** The full theme; light and dark still follow `theme`. */
  palette: PaletteKey;
  onboardedAt: Date | null;
  /** Areas picked in onboarding or Settings; they decide which lists the sidebar shows. */
  useFor: UseFor[];
  /** Pages whose first-visit intro is done with. */
  introsSeen: IntroPage[];
  /** Sidebar pages switched off in Settings. */
  hiddenPages: SidebarKey[];
  /** How the character in Virtual Home looks. */
  homeLook: HomeLook;
  /** Whether they ever chose that look. Until then Virtual Home asks once. */
  homeLookChosen: boolean;
  /** Whether Today shows the window into Virtual Home. */
  homeOnToday: boolean;
};
export type PreferencesInput = { theme?: ThemeSetting; widgetOrder?: string[]; monthlyBudgetCents?: number };

const THEMES: ThemeSetting[] = ["SYSTEM", "LIGHT", "DARK"];
// Region/City style names (and "UTC"). Offsets like "+05:00" parse in Intl but are not IANA zones.
const IANA_SHAPE = /^[A-Za-z][A-Za-z_]*(\/[A-Za-z0-9_+-]+)*$/;

export function isValidTimeZone(timeZone: string): boolean {
  if (!IANA_SHAPE.test(timeZone)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone });
    return true;
  } catch {
    return false;
  }
}

export async function updateTimeZone(userId: string, timeZone: string): Promise<void> {
  if (!isValidTimeZone(timeZone)) throw new Error("Invalid time zone");
  await db.preference.update({ where: { userId }, data: { timeZone, timeZoneChosen: true } });
}

/**
 * Stores the browser's time zone, but only while the preference still holds the server default ("UTC") and the
 * person never picked a zone themselves (a deliberate UTC is kept). Ignores an invalid zone so a bad client value
 * is harmless. Returns true only when the stored zone actually changed.
 */
export async function syncTimeZoneIfDefault(userId: string, browserTimeZone: string): Promise<boolean> {
  if (!isValidTimeZone(browserTimeZone)) return false;
  const { count } = await db.preference.updateMany({ where: { userId, timeZone: "UTC", timeZoneChosen: false }, data: { timeZone: browserTimeZone } });
  return count > 0;
}

export async function getPreferences(userId: string): Promise<Preferences> {
  const row = await db.preference.findUniqueOrThrow({ where: { userId } });
  return {
    timeZone: row.timeZone,
    theme: row.theme,
    widgetOrder: normalizeWidgetOrder(row.widgetOrder),
    monthlyBudgetCents: row.monthlyBudgetCents,
    // Stored as plain text; anything unrecognised falls back to the brand defaults.
    accent: (ACCENT_KEYS as readonly string[]).includes(row.accent) ? (row.accent as AccentKey) : "violet",
    palette: cleanPalette(row.palette),
    onboardedAt: row.onboardedAt,
    useFor: cleanUseFor(row.useFor),
    introsSeen: cleanIntrosSeen(row.introsSeen),
    hiddenPages: cleanHiddenPages(row.hiddenPages),
    homeLook: cleanLook(row.homeLook),
    homeLookChosen: Object.keys(row.homeLook ?? {}).length > 0,
    homeOnToday: row.homeOnToday,
  };
}

function isPermutationOfWidgets(order: string[]): boolean {
  return order.length === DEFAULT_ORDER.length && new Set(order).size === order.length && order.every((id) => (DEFAULT_ORDER as string[]).includes(id));
}

/** Saves only the fields given. Every field is validated; nothing is written if any is invalid. */
export async function savePreferences(userId: string, input: PreferencesInput): Promise<void> {
  const data: PreferencesInput = {};
  if (input.theme !== undefined) {
    if (!THEMES.includes(input.theme)) throw new Error("Invalid theme");
    data.theme = input.theme;
  }
  if (input.widgetOrder !== undefined) {
    if (!isPermutationOfWidgets(input.widgetOrder)) throw new Error("Invalid widget order");
    data.widgetOrder = input.widgetOrder;
  }
  if (input.monthlyBudgetCents !== undefined) {
    if (!Number.isSafeInteger(input.monthlyBudgetCents) || input.monthlyBudgetCents < 0) throw new Error("Invalid budget");
    data.monthlyBudgetCents = input.monthlyBudgetCents;
  }
  await db.preference.update({ where: { userId }, data });
}

/**
 * Saves the full theme. Picking a theme also clears any accent override (back to "violet", which means the theme's own accent),
 * so the two change together. Rejects anything outside the allowlist.
 */
export async function savePalette(userId: string, palette: string): Promise<void> {
  await db.preference.update({ where: { userId }, data: { palette: parsePalette(palette), accent: "violet" } });
}

/** Saves an accent over the theme's own. "violet" means no override. Rejects anything outside the allowlist. */
export async function saveAccent(userId: string, accent: string): Promise<void> {
  if (!(ACCENT_KEYS as readonly string[]).includes(accent)) throw new Error("Invalid accent");
  await db.preference.update({ where: { userId }, data: { accent } });
}

/** Marks one page's intro as seen. Adding a page that is already there changes nothing. */
export async function markIntroSeen(userId: string, page: IntroPage): Promise<void> {
  await db.$transaction(async (tx) => {
    const { introsSeen } = await tx.preference.findUniqueOrThrow({ where: { userId }, select: { introsSeen: true } });
    if (introsSeen.includes(page)) return;
    await tx.preference.update({ where: { userId }, data: { introsSeen: cleanIntrosSeen([...introsSeen, page]) } });
  });
}

/** Clears every seen intro, so each page shows its intro again on the next visit. */
export async function resetIntros(userId: string): Promise<void> {
  await db.preference.update({ where: { userId }, data: { introsSeen: [] } });
}

/** Saves the areas of life that decide the sidebar lists. Rejects anything outside the allowlist. */
export async function saveUseFor(userId: string, useFor: string[]): Promise<void> {
  if (!useFor.every((k) => (USE_FOR as readonly string[]).includes(k))) throw new Error("Invalid area");
  await db.preference.update({ where: { userId }, data: { useFor: cleanUseFor(useFor) } });
}

/** Saves which pages are taken out of the sidebar. Today can't be. */
export async function saveHiddenPages(userId: string, pages: string[]): Promise<void> {
  if (!pages.every((k) => (HIDEABLE_PAGES as readonly string[]).includes(k))) throw new Error("Invalid page");
  await db.preference.update({ where: { userId }, data: { hiddenPages: cleanHiddenPages(pages) } });
}

/** Saves how the character in Virtual Home looks. Anything that is not offered is stored as the usual choice. */
export async function saveHomeLook(userId: string, look: unknown): Promise<void> {
  await db.preference.update({ where: { userId }, data: { homeLook: cleanLook(look) } });
}

/** For someone who closes the first question about their character: keeps the usual look, unless one was chosen by then. Returns the look that is stored. */
export async function keepHomeLook(userId: string): Promise<HomeLook> {
  await db.preference.updateMany({ where: { userId, homeLook: { equals: {} } }, data: { homeLook: USUAL_LOOK } });
  return cleanLook((await db.preference.findUniqueOrThrow({ where: { userId }, select: { homeLook: true } })).homeLook);
}

export async function saveHomeOnToday(userId: string, homeOnToday: boolean): Promise<void> {
  await db.preference.update({ where: { userId }, data: { homeOnToday } });
}
