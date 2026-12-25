import { beforeEach, describe, expect, it, vi } from "vitest";
import { USUAL_LOOK } from "@/lib/fern/home-look";
import { makeUser, resetDb, testDb } from "@/test/db";

vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));

import { getPreferences, keepHomeLook, markIntroSeen, resetIntros, saveHiddenPages, saveHomeLook, saveHomeOnToday, saveAccent, savePalette, savePreferences, saveUseFor, syncTimeZoneIfDefault, updateTimeZone } from "@/server/preferences";

beforeEach(resetDb);

async function userWithPreference(timeZone?: string) {
  const { id } = await makeUser();
  await testDb.preference.create({ data: { userId: id, ...(timeZone ? { timeZone } : {}) } });
  return id;
}
const zoneOf = async (userId: string) => (await testDb.preference.findUniqueOrThrow({ where: { userId } })).timeZone;

describe("syncTimeZoneIfDefault", () => {
  it("replaces the UTC default with the browser time zone", async () => {
    const id = await userWithPreference();
    expect(await syncTimeZoneIfDefault(id, "America/Los_Angeles")).toBe(true);
    expect(await zoneOf(id)).toBe("America/Los_Angeles");
  });

  it("never overwrites a time zone the user already has", async () => {
    const id = await userWithPreference("Asia/Manila");
    expect(await syncTimeZoneIfDefault(id, "America/Los_Angeles")).toBe(false);
    expect(await zoneOf(id)).toBe("Asia/Manila");
  });

  it("ignores an invalid browser time zone without throwing", async () => {
    const id = await userWithPreference();
    await expect(syncTimeZoneIfDefault(id, "Mars/Base")).resolves.toBe(false);
    expect(await zoneOf(id)).toBe("UTC");
  });

  it("does nothing for a user without a preference row", async () => {
    const { id } = await makeUser();
    await expect(syncTimeZoneIfDefault(id, "Asia/Manila")).resolves.toBe(false);
  });

  it("keeps UTC once the person picked it themselves", async () => {
    const id = await userWithPreference();
    await updateTimeZone(id, "Asia/Manila");
    await updateTimeZone(id, "UTC");
    expect(await syncTimeZoneIfDefault(id, "Asia/Singapore")).toBe(false);
    expect(await zoneOf(id)).toBe("UTC");
  });

  it("only touches the given user", async () => {
    const a = await userWithPreference();
    const b = await userWithPreference();
    await syncTimeZoneIfDefault(a, "Asia/Manila");
    expect(await zoneOf(b)).toBe("UTC");
  });
});

describe("getPreferences / savePreferences", () => {
  it("returns the defaults for a new user", async () => {
    const id = await userWithPreference();
    expect(await getPreferences(id)).toEqual({
      timeZone: "UTC",
      theme: "SYSTEM",
      widgetOrder: ["focus", "schedule", "pages", "reminders", "habits", "money"],
      monthlyBudgetCents: 0,
      accent: "violet",
      palette: "fern",
      onboardedAt: null,
      useFor: [],
      introsSeen: [],
      hiddenPages: [],
      homeLook: USUAL_LOOK,
      homeLookChosen: false,
      homeOnToday: true,
    });
  });

  it("hides the Virtual Home window on Today, and shows it again", async () => {
    const id = await userWithPreference();
    await saveHomeOnToday(id, false);
    expect((await getPreferences(id)).homeOnToday).toBe(false);
    await saveHomeOnToday(id, true);
    expect((await getPreferences(id)).homeOnToday).toBe(true);
  });

  it("saves how the character looks for that person alone, and only what is offered", async () => {
    const id = await userWithPreference(), other = await userWithPreference();
    const look = { ...USUAL_LOOK, hair: "bob", hairColor: "blue", skin: "dark" } as const;
    await saveHomeLook(id, { ...look, glasses: "monocle", note: "x" });
    expect((await getPreferences(id)).homeLook).toEqual(look);
    expect((await testDb.preference.findUniqueOrThrow({ where: { userId: id } })).homeLook).toEqual(look);
    expect((await getPreferences(other)).homeLook).toEqual(USUAL_LOOK);
  });

  it("knows who chose a character, also when they chose the usual one", async () => {
    const id = await userWithPreference();
    expect((await getPreferences(id)).homeLookChosen).toBe(false);
    await saveHomeLook(id, USUAL_LOOK);
    expect((await getPreferences(id)).homeLookChosen).toBe(true);
  });

  it("keeps the usual look for someone who chose none, and never replaces one that was chosen", async () => {
    const id = await userWithPreference(), other = await userWithPreference();
    expect(await keepHomeLook(id)).toEqual(USUAL_LOOK);
    expect((await getPreferences(id)).homeLookChosen).toBe(true);
    expect((await getPreferences(other)).homeLookChosen).toBe(false);
    const look = { ...USUAL_LOOK, hair: "bob", pet: "dog" } as const;
    await saveHomeLook(other, look);
    expect(await keepHomeLook(other)).toEqual(look);
    expect((await getPreferences(other)).homeLook).toEqual(look);
  });

  it("saves only the fields given and round trips them", async () => {
    const id = await userWithPreference();
    await savePreferences(id, { theme: "DARK" });
    await savePreferences(id, { widgetOrder: ["money", "habits", "reminders", "pages", "schedule", "focus"], monthlyBudgetCents: 250_000 });
    expect(await getPreferences(id)).toMatchObject({
      theme: "DARK",
      widgetOrder: ["money", "habits", "reminders", "pages", "schedule", "focus"],
      monthlyBudgetCents: 250_000,
    });
  });

  it("rejects a widget order with an unknown id", async () => {
    const id = await userWithPreference();
    await expect(savePreferences(id, { widgetOrder: ["focus", "schedule", "pages", "reminders", "habits", "nope"] })).rejects.toThrow(/widget/i);
  });

  it("rejects a widget order with a duplicate or missing widget", async () => {
    const id = await userWithPreference();
    await expect(savePreferences(id, { widgetOrder: ["focus", "focus", "pages", "reminders", "habits", "money"] })).rejects.toThrow(/widget/i);
    await expect(savePreferences(id, { widgetOrder: ["focus", "schedule"] })).rejects.toThrow(/widget/i);
  });

  it("rejects a negative or fractional budget and an unknown theme", async () => {
    const id = await userWithPreference();
    await expect(savePreferences(id, { monthlyBudgetCents: -1 })).rejects.toThrow();
    await expect(savePreferences(id, { monthlyBudgetCents: 10.5 })).rejects.toThrow();
    await expect(savePreferences(id, { theme: "PURPLE" as never })).rejects.toThrow();
  });

  it("never touches another user's preferences", async () => {
    const a = await userWithPreference();
    const b = await userWithPreference();
    await savePreferences(a, { theme: "LIGHT", monthlyBudgetCents: 500 });
    expect(await getPreferences(b)).toMatchObject({ theme: "SYSTEM", monthlyBudgetCents: 0 });
  });

  it("fails for a user without a preference row", async () => {
    const { id } = await makeUser();
    await expect(savePreferences(id, { theme: "DARK" })).rejects.toThrow();
    await expect(getPreferences(id)).rejects.toThrow();
  });
});

describe("savePalette", () => {
  it("saves a known palette and reads it back", async () => {
    const id = await userWithPreference();
    await savePalette(id, "midnight");
    expect((await getPreferences(id)).palette).toBe("midnight");
    await savePalette(id, "fern");
    expect((await getPreferences(id)).palette).toBe("fern");
  });

  it("rejects an unknown palette and keeps the stored one", async () => {
    const id = await userWithPreference();
    await savePalette(id, "forest");
    await expect(savePalette(id, "neon")).rejects.toThrow();
    await expect(savePalette(id, "paper; DROP TABLE")).rejects.toThrow();
    expect((await getPreferences(id)).palette).toBe("forest");
  });

  it("reads a retired stored palette as Fern", async () => {
    const id = await userWithPreference();
    await testDb.$executeRaw`UPDATE "Preference" SET "palette" = 'retired' WHERE "userId" = ${id}`;
    expect((await getPreferences(id)).palette).toBe("fern");
  });

  it("clears an accent override, so the theme's own accent shows", async () => {
    const id = await userWithPreference();
    await saveAccent(id, "teal");
    await savePalette(id, "paper");
    expect(await getPreferences(id)).toMatchObject({ palette: "paper", accent: "violet" });
  });

  it("keeps the accent when the palette is rejected", async () => {
    const id = await userWithPreference();
    await saveAccent(id, "rose");
    await expect(savePalette(id, "neon")).rejects.toThrow();
    expect((await getPreferences(id)).accent).toBe("rose");
  });

  it("only changes the given user", async () => {
    const a = await userWithPreference();
    const b = await userWithPreference();
    await savePalette(a, "sunset");
    expect((await getPreferences(b)).palette).toBe("fern");
  });
});

describe("saveAccent", () => {
  it("saves a known accent and reads it back", async () => {
    const id = await userWithPreference();
    await saveAccent(id, "amber");
    expect((await getPreferences(id)).accent).toBe("amber");
  });

  it("rejects an unknown accent and keeps the stored one", async () => {
    const id = await userWithPreference();
    await saveAccent(id, "slate");
    await expect(saveAccent(id, "neon")).rejects.toThrow(/accent/i);
    expect((await getPreferences(id)).accent).toBe("slate");
  });

  it("leaves the palette alone", async () => {
    const id = await userWithPreference();
    await savePalette(id, "forest");
    await saveAccent(id, "indigo");
    expect(await getPreferences(id)).toMatchObject({ palette: "forest", accent: "indigo" });
  });
});

describe("updateTimeZone", () => {
  it("accepts IANA names and rejects offsets and junk", async () => {
    const id = await userWithPreference();
    await updateTimeZone(id, "Asia/Manila");
    expect(await zoneOf(id)).toBe("Asia/Manila");
    await expect(updateTimeZone(id, "+05:00")).rejects.toThrow(/time zone/i);
    await expect(updateTimeZone(id, "Mars/Base")).rejects.toThrow(/time zone/i);
    await expect(updateTimeZone(id, "")).rejects.toThrow(/time zone/i);
    expect(await zoneOf(id)).toBe("Asia/Manila");
  });

  it("reads an old saved layout with inbox as pages, and the widget migration rewrites stored rows", async () => {
    const id = await userWithPreference();
    await testDb.$executeRaw`UPDATE "Preference" SET "widgetOrder" = ARRAY['focus','schedule','inbox','reminders','habits','money'] WHERE "userId" = ${id}`;
    expect((await getPreferences(id)).widgetOrder).toEqual(["focus", "schedule", "pages", "reminders", "habits", "money"]);
    await testDb.$executeRaw`UPDATE "Preference" SET "widgetOrder" = ARRAY['inbox','focus'] WHERE "userId" = ${id}`;
    expect((await getPreferences(id)).widgetOrder).toEqual(["pages", "focus", "schedule", "reminders", "habits", "money"]);
    const { readFileSync } = await import("node:fs");
    const sql = readFileSync("prisma/migrations/20261208120000_pages_widget/migration.sql", "utf8").split("\n").find((l) => l.startsWith("UPDATE"))!;
    await testDb.$executeRawUnsafe(sql);
    const [row] = await testDb.$queryRaw<{ widgetOrder: string[] }[]>`SELECT "widgetOrder" FROM "Preference" WHERE "userId" = ${id}`;
    expect(row.widgetOrder).toEqual(["pages", "focus"]);
  });
});

describe("page intros", () => {
  const seenOf = async (userId: string) => (await testDb.preference.findUniqueOrThrow({ where: { userId } })).introsSeen;

  it("starts with no intro seen", async () => {
    const id = await userWithPreference();
    expect((await getPreferences(id)).introsSeen).toEqual([]);
  });

  it("marks a page seen once, however often it is marked", async () => {
    const id = await userWithPreference();
    await markIntroSeen(id, "vault");
    await markIntroSeen(id, "vault");
    await markIntroSeen(id, "today");
    expect(await seenOf(id)).toEqual(["today", "vault"]);
  });

  it("reads back only known pages", async () => {
    const id = await userWithPreference();
    await testDb.preference.update({ where: { userId: id }, data: { introsSeen: ["money", "inbox", "money"] } });
    expect((await getPreferences(id)).introsSeen).toEqual(["money"]);
  });

  it("resets every seen intro, for that user only", async () => {
    const id = await userWithPreference();
    const other = await userWithPreference();
    await markIntroSeen(id, "pages");
    await markIntroSeen(other, "pages");
    await resetIntros(id);
    expect(await seenOf(id)).toEqual([]);
    expect(await seenOf(other)).toEqual(["pages"]);
  });
});

describe("saveUseFor", () => {
  it("saves known areas once each, in a fixed order", async () => {
    const id = await userWithPreference();
    await saveUseFor(id, ["home", "work", "home"]);
    expect((await getPreferences(id)).useFor).toEqual(["work", "home"]);
  });

  it("rejects an unknown area and changes nothing", async () => {
    const id = await userWithPreference();
    await saveUseFor(id, ["health"]);
    await expect(saveUseFor(id, ["health", "gym"])).rejects.toThrow();
    expect((await getPreferences(id)).useFor).toEqual(["health"]);
  });
});

describe("saveHiddenPages", () => {
  it("shows every page until some are hidden", async () => {
    const id = await userWithPreference();
    expect((await getPreferences(id)).hiddenPages).toEqual([]);
  });

  it("saves hideable pages once each, in sidebar order", async () => {
    const id = await userWithPreference();
    await saveHiddenPages(id, ["money", "pages", "money"]);
    expect((await getPreferences(id)).hiddenPages).toEqual(["pages", "money"]);
  });

  it("refuses Today or an unknown page and changes nothing", async () => {
    const id = await userWithPreference();
    await saveHiddenPages(id, ["vault"]);
    await expect(saveHiddenPages(id, ["today"])).rejects.toThrow();
    await expect(saveHiddenPages(id, ["admin"])).rejects.toThrow();
    expect((await getPreferences(id)).hiddenPages).toEqual(["vault"]);
  });
});
