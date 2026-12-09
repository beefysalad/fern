import { z } from "zod";
import type { ListName } from "./types";

export const ACCENT_KEYS = ["violet", "indigo", "teal", "rose", "amber", "slate"] as const;
export const AVATAR_KEYS = ["leaf", "book", "sun", "moon", "flame", "spark"] as const;
export const USE_FOR = ["work", "personal", "health", "home"] as const;

export type AccentKey = (typeof ACCENT_KEYS)[number];
export type AvatarKey = (typeof AVATAR_KEYS)[number];
export type UseFor = (typeof USE_FOR)[number];

export type OnboardingInput = {
  name: string;
  accent: AccentKey;
  avatar: AvatarKey;
  useFor: UseFor[];
  /** An IANA zone the person picked. Empty means they did not, and the browser's zone is used. */
  timeZone: string;
  /** When they aim to wake, minutes after midnight. */
  wakeMinutes: number;
  /** Sleep they aim for a night, in minutes. */
  sleepNeedMinutes: number;
};

/** The wake times and sleep goals onboarding offers. Sleep takes any value in its range; these are the common ones. */
export const WAKE_CHOICES = [360, 390, 420, 450, 480, 540] as const;
export const SLEEP_CHOICES = [420, 450, 480, 540] as const;
export const DEFAULT_WAKE_MINUTES = 420;
export const DEFAULT_SLEEP_NEED_MINUTES = 480;

const validZone = (zone: string) => {
  try { new Intl.DateTimeFormat("en-US", { timeZone: zone }); return true; } catch { return false; }
};

/** Light and dark accent per key. Violet is Fern's brand colour and the default. */
export const ACCENTS: Record<AccentKey, { label: string; light: string; dark: string }> = {
  violet: { label: "Violet", light: "#7a2fc2", dark: "#b58af0" },
  indigo: { label: "Indigo", light: "#3b5bdb", dark: "#8ea2ff" },
  teal: { label: "Teal", light: "#0f7b6c", dark: "#4dbfa9" },
  rose: { label: "Rose", light: "#c2255c", dark: "#f783ac" },
  amber: { label: "Amber", light: "#a8650d", dark: "#e0a94a" },
  slate: { label: "Slate", light: "#475569", dark: "#94a3b8" },
};

const schema = z.object({
  name: z.string().trim().min(1).max(80),
  accent: z.enum(ACCENT_KEYS),
  avatar: z.enum(AVATAR_KEYS),
  useFor: z.array(z.enum(USE_FOR)).transform((v) => [...new Set(v)]),
  // A client from before these fields existed still finishes onboarding, with the defaults.
  timeZone: z.string().max(64).refine((zone) => zone === "" || validZone(zone), "Unknown time zone").default(""),
  wakeMinutes: z.number().int().min(0).max(1439).default(DEFAULT_WAKE_MINUTES),
  sleepNeedMinutes: z.number().int().min(240).max(720).default(DEFAULT_SLEEP_NEED_MINUTES),
});

/** The sidebar list for each area of life picked in onboarding. */
export const LIST_OF: Record<UseFor, ListName> = { work: "Work", personal: "Personal", health: "Health", home: "Home" };

/** The lists the sidebar shows: the areas picked, in a fixed order, or all four when none were picked. */
export function sidebarLists(useFor: readonly string[]): ListName[] {
  const picked = USE_FOR.filter((k) => useFor.includes(k)).map((k) => LIST_OF[k]);
  return picked.length ? picked : USE_FOR.map((k) => LIST_OF[k]);
}

/** Cleans a stored useFor array: known keys only, once each, in a fixed order. */
export function cleanUseFor(stored: readonly string[]): UseFor[] {
  return USE_FOR.filter((k) => stored.includes(k));
}

/** Validates untrusted client input. Throws on anything outside the allowlists. */
export function parseOnboarding(raw: unknown): OnboardingInput {
  return schema.parse(raw);
}

// The Fern mark keeps its brand colours (same pairs as .logo-mark in fern.css), whatever accent is chosen.
const MARK_LIGHT = "background:#7a2fc2;color:#f6f1e8";
const MARK_DARK = "background:#b58af0;color:#1a0e2a";

function vars(accent: string, dark: boolean): string {
  const soft = `color-mix(in srgb,${accent} ${dark ? 22 : 12}%,var(--bg))`;
  return `--accent:${accent};--accent-soft:${soft};--accent-ink:${dark ? "#14101a" : "#ffffff"};`;
}

/**
 * CSS that re-tints the signed-in dashboard (`#app`) with a person's chosen accent.
 * Scoped to `#app` so the landing page, auth page, favicon and brand stay violet.
 * Values come only from the fixed palette above, never from client input.
 */
export function accentCss(key: AccentKey): string {
  if (key === "violet") return "";
  const { light, dark } = ACCENTS[key];
  return [
    `#app{${vars(light, false)}}`,
    `:root[data-theme="dark"] #app{${vars(dark, true)}}`,
    `@media (prefers-color-scheme:dark){:root:not([data-theme="light"]) #app{${vars(dark, true)}}}`,
    `#app .logo-mark{${MARK_LIGHT}}`,
    `:root[data-theme="dark"] #app .logo-mark{${MARK_DARK}}`,
    `@media (prefers-color-scheme:dark){:root:not([data-theme="light"]) #app .logo-mark{${MARK_DARK}}}`,
  ].join("\n");
}
