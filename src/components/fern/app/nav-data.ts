"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { pagesNeedingPerson, saveOpenPages, unstoredPrint } from "@/lib/fern/open-pages";
import { signOutAndClear, unsavedTextPrint } from "../../query-keys";
import { getFernDesktop, signedOutPath } from "@/lib/fern/desktop";
import { LISTS, SIDEBAR_NAV } from "@/lib/fern/data";
import { fmtDuration } from "@/lib/fern/sleep";
import { sidebarLists } from "@/lib/fern/onboarding";
import { sidebarSections } from "@/lib/fern/sidebar";
import { openTasks, todayEv } from "@/lib/fern/utils";
import { recentCount } from "@/lib/fern/briefing-page";
import { navProjects } from "@/lib/fern/project-view";
import { useFern } from "../store";
import { useHabits } from "../hooks/habits";
import { useMoney } from "../hooks/money";
import { useSleep } from "../hooks/sleep";
import { usePageTree } from "../hooks/pages";
import { useVault } from "../hooks/vault";
import { useAccountDay } from "../hooks/account";
import { useBriefings } from "../hooks/briefings";
import { useProjects } from "../hooks/projects";

export type NavKey = (typeof SIDEBAR_NAV)[number][0];

/**
 * What the sidebar (desktop) and the More sheet (phone) both show: the count beside each page,
 * the pages grouped and filtered by what the person switched off, their lists and their active projects.
 */
export function useNavData() {
  const { s } = useFern();
  const open = openTasks(s);
  const { due, doneCount } = useHabits();
  const { money } = useMoney();
  const sleep = useSleep();
  const pageCount = usePageTree().rows.length;
  const vault = useVault();
  // Loading or failed: show no count rather than a misleading 0.
  const vaultCount = vault.loading || vault.error ? "" : vault.items.filter((i) => i.doneAt === null).length;
  const { today, preferences } = useAccountDay();
  const bf = useBriefings();
  // Loading or failed: no count rather than a misleading 0.
  const briefingCount = !bf.loaded || bf.error || !today ? "" : recentCount(bf.briefings, today);
  // Empty while loading or after a failure, so the other pages' navigation carries on without them.
  const projects = navProjects(useProjects().projects);
  const counts: Record<NavKey, string | number> = {
    today: open.filter((t) => t.due != null && t.due <= 0).length,
    pages: pageCount || "",
    briefings: briefingCount,
    vault: vaultCount,
    passwords: "",
    tasks: open.length,
    projects: projects.count,
    calendar: todayEv(s).length,
    flow: "",
    habits: doneCount + "/" + due.length,
    sleep: sleep.summary?.lastNight ? fmtDuration(sleep.summary.lastNight.minutes) : "",
    money: money.bills.filter((b) => !b.paid).length,
  };
  // Today on its own, then Plan and Track, minus the pages switched off in Settings.
  const sections = sidebarSections(preferences.data?.hiddenPages ?? []);
  // The lists picked in onboarding or Settings; all four until preferences load or when none were picked.
  const lists = sidebarLists(preferences.data?.useFor ?? []).map((n) => ({ name: n, color: LISTS[n], open: open.filter((t) => t.list === n).length }));
  // Switching Projects off in Settings takes the project links away with it.
  const showProjects = sections.some((x) => x.pages.some(([k]) => k === "projects"));
  return { counts, sections, lists, projects: projects.list, showProjects };
}

/** What the last sign-out warning was about. Kept outside the hook so reopening the mobile menu does not forget it. */
let warnedFor = "";
/** Describes the text that sign-out would delete; empty when there is none. */
export const signOutPrint = (held: string[], drafts: string) => (held.length || drafts ? JSON.stringify([held, drafts]) : "");

/** Signs out after every open page and ticket has saved. Stays put, with a message, when one has unsaved changes or the request fails. */
export function useSignOut() {
  const { toast } = useFern();
  const queryClient = useQueryClient();
  const [signingOut, setSigningOut] = useState(false);
  const signOut = () => {
    void (async () => {
      if (signingOut) return;
      setSigningOut(true);
      // Signing out removes this browser's page drafts and ticket text, so every page and ticket with pending changes must reach the server first.
      const unsaved = await saveOpenPages();
      if (unsaved.length) {
        setSigningOut(false);
        toast(`"${unsaved[0]}" has changes that are not saved yet. Open it and check, then sign out.`);
        return;
      }
      // Text a conflict or a refused save is holding, and copies left by closed tabs, exist only in this browser, and signing out
      // removes them. Say so; a second press goes ahead only for the same text, so anything unsaved since asks again.
      const held = pagesNeedingPerson();
      const print = signOutPrint(held, [typeof localStorage !== "undefined" ? unsavedTextPrint(localStorage) : "", unstoredPrint()].filter(Boolean).join("|"));
      if (print && print !== warnedFor) {
        warnedFor = print;
        setSigningOut(false);
        toast(held.length
          ? `"${held[0]}" has changes that could not be saved, and signing out deletes them from this browser. Open it to keep them, if it is still there, or sign out again to discard.`
          : "Some page or ticket text was never saved to your account, and signing out deletes it from this browser. Open your pages and tickets to check, if they are still there, or sign out again to discard.");
        return;
      }
      try {
        await signOutAndClear(queryClient);
      } catch {
        // Still signed in: stay here and say so, instead of leaving for a page that would bounce back.
        setSigningOut(false);
        toast("Could not sign you out. Check your connection and try again.");
        return;
      }
      // A full reload resets the app layout's FernProvider's private in-memory state.
      window.location.assign(signedOutPath(getFernDesktop()));
    })();
  };
  return { signingOut, signOut };
}
