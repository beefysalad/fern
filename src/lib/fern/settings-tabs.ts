export const SETTINGS_TABS = [
  { id: "general", label: "General" },
  { id: "workspace", label: "Workspace" },
  { id: "connections", label: "Connections" },
  { id: "feedback", label: "Feedback" },
] as const;

export type SettingsTab = (typeof SETTINGS_TABS)[number]["id"];

/** The tab named in a query string (`?tab=connections`), or General when it is missing or unknown. */
export function settingsTab(search: string | null | undefined): SettingsTab {
  const wanted = new URLSearchParams(search ?? "").get("tab");
  return SETTINGS_TABS.find((t) => t.id === wanted)?.id ?? "general";
}

/** The address of a tab; General is the bare page. */
export function settingsTabHref(tab: SettingsTab): string {
  return tab === "general" ? "/settings" : `/settings?tab=${tab}`;
}
