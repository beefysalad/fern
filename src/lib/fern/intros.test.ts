import { describe, expect, it } from "vitest";
import { cleanIntrosSeen, INTRO_PAGES, INTROS, isIntroPage, parseIntroPage, presentStops, shouldShowIntro } from "@/lib/fern/intros";
import { cleanUseFor, sidebarLists } from "@/lib/fern/onboarding";
import { SIDEBAR_NAV } from "@/lib/fern/data";

describe("intro registry", () => {
  it("covers every sidebar page, in sidebar order", () => {
    expect(SIDEBAR_NAV.map(([k]) => k)).toEqual([...INTRO_PAGES]);
  });

  it("gives every page a title, a body and one to four stops with unique targets", () => {
    const targets = new Set<string>();
    for (const page of INTRO_PAGES) {
      const intro = INTROS[page];
      expect(intro.title && intro.body && intro.summary).toBeTruthy();
      expect(intro.stops.length).toBeGreaterThan(0);
      expect(intro.stops.length).toBeLessThanOrEqual(4);
      for (const s of intro.stops) {
        expect(targets.has(s.target)).toBe(false);
        targets.add(s.target);
      }
    }
  });
});

describe("example stops", () => {
  it("point at the starter content, are optional so they vanish once it is gone, and come first", () => {
    for (const [page, target] of [["tasks", "tasks-example"], ["habits", "habit-example"], ["money", "money-example"]] as const) {
      expect(INTROS[page].stops[0]).toMatchObject({ target, optional: true });
    }
  });
});

describe("flow intro", () => {
  it("tours the timer, the list tiles, today's log and time by task", () => {
    expect(INTROS.flow.stops.map((s) => s.target)).toEqual(["flow-timer", "flow-lists", "flow-today", "flow-tasks"]);
  });
  it("explains Flow as time on a task, and mentions the Focus button", () => {
    expect(INTROS.flow.body).toMatch(/task/i);
    expect(INTROS.flow.stops.some((s) => /focus/i.test(s.body))).toBe(true);
  });
});

describe("briefings intro", () => {
  it("is a known page with a tour on the filter and the New briefing button", () => {
    expect(isIntroPage("briefings")).toBe(true);
    expect(INTROS.briefings.stops.map((s) => s.target)).toEqual(["briefings-new", "briefings-filter", "briefings-detail"]);
  });
});

describe("projects intro", () => {
  it("introduces Projects with one stop on the New project button", () => {
    expect(isIntroPage("projects")).toBe(true);
    expect(INTROS.projects.title).toBe("This is Projects");
    expect(INTROS.projects.body).toBe("Track the things you are building, one ticket at a time. Tickets stay out of your tasks until you put one on Today.");
    expect(INTROS.projects.stops).toEqual([{ target: "projects-new", title: "Start with a project", body: "Give it a name and a short code. Tickets get numbers like FERN-12." }]);
  });
});

describe("parseIntroPage", () => {
  it("accepts known pages", () => {
    expect(parseIntroPage("vault")).toBe("vault");
    expect(isIntroPage("money")).toBe(true);
  });

  it.each(["settings", "", "VAULT", 3, null])("rejects %j", (raw) => {
    expect(() => parseIntroPage(raw)).toThrow();
    expect(isIntroPage(raw)).toBe(false);
  });
});

describe("cleanIntrosSeen", () => {
  it("keeps known pages once each, in sidebar order", () => {
    expect(cleanIntrosSeen(["money", "inbox", "today", "money"])).toEqual(["today", "money"]);
  });
});

describe("presentStops", () => {
  it("drops stops whose target is not on screen, keeping order", () => {
    const stops = INTROS.vault.stops;
    expect(presentStops(stops, (t) => t !== "vault-types").map((s) => s.target)).toEqual(["vault-add", "vault-time"]);
    expect(presentStops(stops, () => false)).toEqual([]);
  });
});

describe("shouldShowIntro", () => {
  it("waits until the saved list has loaded", () => {
    expect(shouldShowIntro("today", null)).toBe(false);
    expect(shouldShowIntro("today", undefined)).toBe(false);
  });

  it("shows only unseen pages", () => {
    expect(shouldShowIntro("today", [])).toBe(true);
    expect(shouldShowIntro("today", ["today"])).toBe(false);
    expect(shouldShowIntro("vault", ["today"])).toBe(true);
  });
});

describe("sidebarLists", () => {
  it("shows only the areas picked, in a fixed order", () => {
    expect(sidebarLists(["home", "work"])).toEqual(["Work", "Home"]);
  });

  it("shows all four lists when nothing was picked", () => {
    expect(sidebarLists([])).toEqual(["Work", "Personal", "Health", "Home"]);
  });

  it("ignores unknown stored values", () => {
    expect(sidebarLists(["gym"])).toEqual(["Work", "Personal", "Health", "Home"]);
    expect(cleanUseFor(["gym", "health", "health"])).toEqual(["health"]);
  });
});
