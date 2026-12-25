"use client";

import { homeStore } from "@/lib/fern/virtual-home-store";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { pagesNeedingPerson, saveOpenPages, unstoredPrint } from "@/lib/fern/open-pages";
import { signOutAndClear, unsavedTextPrint } from "../../query-keys";
import { getFernDesktop, signedOutPath } from "@/lib/fern/desktop";
import { SIDEBAR_NAV } from "@/lib/fern/data";
import { sidebarSections } from "@/lib/fern/sidebar";
import { openTasks } from "@/lib/fern/utils";
import { pinnedProjects } from "@/lib/fern/project-view";
import { useFern } from "../store";
import { useHabits } from "../hooks/habits";
import { useAccountDay } from "../hooks/account";
import { useProjects } from "../hooks/projects";

export type NavKey = (typeof SIDEBAR_NAV)[number][0];

/**
 * What the sidebar (desktop) and the More sheet (phone) both show: the pages grouped and filtered by what the person
 * switched off, a count beside the few that say what is waiting today, and the pinned projects.
 */
export function useNavData() {
  const { s } = useFern();
  const open = openTasks(s);
  const { due, doneCount } = useHabits();
  const { preferences } = useAccountDay();
  const { projects } = useProjects();
  const counts: Partial<Record<NavKey, string | number>> = {
    today: open.filter((t) => t.due != null && t.due <= 0).length,
    tasks: open.length,
    habits: doneCount + "/" + due.length,
  };
  // Today and Virtual Home, then Plan and Track, minus the pages switched off in Settings.
  const sections = sidebarSections(preferences.data?.hiddenPages ?? []);
  // Switching Projects off in Settings takes the pinned ones away with it.
  const pinned = sections.some((x) => x.pages.some(([k]) => k === "projects")) ? pinnedProjects(projects) : [];
  return { counts, sections, pinned };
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
      const print = signOutPrint(held, [unsavedTextPrint(homeStore()), unstoredPrint()].filter(Boolean).join("|"));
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
