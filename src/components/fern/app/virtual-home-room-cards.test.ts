import { beforeEach, describe, expect, it, vi } from "vitest";
import { drawn } from "./projects/fake-dom";
import type { VaultItemView } from "@/lib/fern/vault";

const s = vi.hoisted(() => ({ hiddenPages: [] as string[], items: [] as object[], habits: [] as object[], read: [] as string[], error: false, desktop: false, editItem: vi.fn(), toggle: vi.fn(), add: vi.fn() }));
vi.mock("next/link", async () => {
  const { createElement: draw } = await import("react");
  return { default: (props: object) => draw("a", props) };
});
vi.mock("@/app/actions/tickets", () => ({ fetchDoingTickets: vi.fn() }));
vi.mock("@/lib/auth-client", () => ({ authClient: { useSession: () => ({ data: { user: { name: "Ana" } } }) } }));
vi.mock("@/lib/fern/desktop", () => ({ useFernDesktop: () => ({ present: s.desktop }) }));
vi.mock("../hooks/project-writes", () => ({ readBetweenWrites: (f: unknown) => f }));
vi.mock("../hooks/sleep", () => ({ useSleep: vi.fn() }));
vi.mock("../hooks/flow", () => ({ useFlowTimer: vi.fn() }));
vi.mock("../hooks/account", () => ({ useAccountDay: () => ({ userId: "u1", preferences: { data: { hiddenPages: s.hiddenPages } } }) }));
vi.mock("../hooks/vault", () => ({ useVault: () => { s.read.push("vault"); return { items: s.items, loading: false, error: s.error, retry: vi.fn(), editItem: s.editItem }; } }));
vi.mock("../hooks/habits", () => ({ useHabits: () => { s.read.push("habits"); return { habits: s.habits, due: s.habits.filter((h) => (h as { dueToday: boolean }).dueToday), data: s.habits, today: "2026-12-25", isPending: false, isError: false, toggle: s.toggle, add: s.add }; } }));

import { createElement, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import type { Doing } from "@/lib/fern/virtual-home-store";
import type { Listening } from "@/lib/fern/listening";
import { DeckCard, YouCard } from "./virtual-home/music-cards";
import { ShelfCard, TreadmillCard } from "./virtual-home/room-cards";

const onPick = vi.fn(), onDone = vi.fn(), card = { onClose: vi.fn(), onStep: vi.fn() };
const show = (element: ReactElement) => {
  const box = document.createElement("div");
  flushSync(() => createRoot(box).render(element));
  return drawn(box as never);
};
type Page = ReturnType<typeof show>;
const words = (value: unknown): string => (Array.isArray(value) ? value.map(words).join("") : typeof value === "string" || typeof value === "number" ? String(value) : value && typeof value === "object" && "props" in value ? words((value as { props: { children?: unknown } }).props.children) : "");
const some = (page: Page, tag: string) => page.filter((e) => e.tag === tag && e.props["aria-label"] !== "Close").map(({ props }) => ({ text: words(props.children), props }));
const text = (page: Page) => some(page, "P").map((p) => p.text).join(" ");
const link = (page: Page) => some(page, "A").find((a) => a.props.target);
const on = (use: Doing["use"], item: string | null): Doing => ({ use, item, since: 0 });
const shelf = (use: "tv" | "chair", doing: Doing | null = null) => show(createElement(ShelfCard, { use, doing, onPick, onDone, ...card }));

const item = (id: string, kind: VaultItemView["kind"], more: Partial<VaultItemView> = {}): VaultItemView => ({
  id, kind, title: `<b>${id}</b>`, url: null, sourceHost: null, tmdbId: null, year: null, lengthMins: null, posterPath: null, imageUrl: null, note: null, favorite: false,
  startedAt: null, season: null, episode: null, watchLinks: [], doneAt: null, createdAt: "2026-12-01T00:00:00.000Z", ...more,
});
const habit = (id: string, more = {}) => ({ id, name: id, schedule: "DAILY", target: null, unit: null, step: null, amountToday: null, doneToday: false, dueToday: true, ...more });

beforeEach(() => {
  Object.assign(s, { hiddenPages: [], read: [], habits: [], error: false, desktop: false, items: [
    item("film", "MOVIE", { tmdbId: 5 }), item("show", "SERIES", { watchLinks: [{ label: null, url: "https://tv.example/show" }] }), item("clip", "VIDEO", { url: "https://video.example/1" }),
    item("seen", "MOVIE", { doneAt: "2026-12-02T00:00:00.000Z" }), item("post", "ARTICLE", { url: "https://blog.example/1", lengthMins: 6 }),
  ] });
  vi.clearAllMocks();
});

describe("the TV and the reading chair", () => {
  it("each show what is waiting for them, as plain text, and picking saves nothing", () => {
    const page = shelf("tv");
    expect(some(page, "BUTTON").map((b) => b.text).sort()).toEqual(["<b>clip</b>Video", "<b>film</b>Movie", "<b>show</b>Series"]);
    expect(some(shelf("chair"), "BUTTON").map((b) => b.text)).toEqual(["<b>post</b>Article · ~6 min read"]);
    some(page, "BUTTON").find((b) => b.text.includes("film"))!.props.onClick();
    expect(onPick.mock.calls).toEqual([["film"]]);
    expect(s.editItem).not.toHaveBeenCalled();
  });
  it("opens outside pages from real links", () => {
    expect(link(shelf("tv", on("tv", "clip")))!.props).toMatchObject({ href: "https://video.example/1", target: "_blank", rel: "noopener noreferrer" });
    expect(link(shelf("chair", on("chair", "post")))!).toMatchObject({ text: "Open", props: { href: "https://blog.example/1" } });
  });
  it("says so when a film has no watch link, and when an article has no link at all", () => {
    const film = shelf("tv", on("tv", "film"));
    expect(text(film)).toContain("no watch link, so this opens its page on TMDB");
    expect(link(film)!.props.href).toBe("https://www.themoviedb.org/movie/5");
    s.items = [item("note", "ARTICLE")];
    const note = shelf("chair", on("chair", "note"));
    expect(text(note)).toContain("It has no link");
    expect(link(note)).toBeUndefined();
  });
  it("marks a series only when you press Start watching, and never offers it for a film", () => {
    const start = some(shelf("tv", on("tv", "show")), "BUTTON").find((b) => b.text === "Start watching")!;
    expect(s.editItem).not.toHaveBeenCalled();
    start.props.onClick();
    expect(s.editItem.mock.calls).toEqual([["show", { watching: true }]]);
    const film = shelf("tv", on("tv", "film"));
    expect(some(film, "BUTTON").map((b) => b.text)).toEqual(["I'm done"]);
    expect(text(film)).toContain("Nothing changes in your Vault");
  });
  it("resumes a series where you are", () => {
    s.items = [item("show", "SERIES", { startedAt: "2026-12-02T00:00:00.000Z", season: 2, episode: 4, watchLinks: [{ label: null, url: "https://tv.example/show" }] })];
    const page = shelf("tv", on("tv", "show"));
    expect(link(page)!.text).toBe("Resume · S2 · E4");
    expect(some(page, "BUTTON").map((b) => b.text)).toEqual(["I'm done"]);
  });
  it("helps when nothing is waiting, or Vault cannot be read", () => {
    s.items = [];
    expect(text(shelf("tv"))).toContain("nothing to watch");
    expect(text(shelf("chair"))).toContain("nothing to read");
    s.error = true;
    expect(text(shelf("tv"))).toContain("Could not read your Vault");
  });
  it("says when Vault is switched off, and does not read it", () => {
    s.hiddenPages = ["vault"];
    for (const use of ["tv", "chair"] as const) {
      const page = shelf(use);
      expect(text(page)).toContain("Vault is switched off");
      expect(some(page, "BUTTON")).toEqual([]);
    }
    expect(s.read).toEqual([]);
  });
});

describe("music", () => {
  const connect = vi.fn(async () => {}), disconnect = vi.fn(async () => {});
  const music = (now: Listening | null) => ({ now, song: now?.state === "on" ? now.song : null, connect, disconnect });
  const deck = (now: Listening | null, doing: Doing | null = null) => show(createElement(DeckCard, { music: music(now), doing, onPick, onDone, ...card }));
  const you = (now: Listening | null, onLook: (() => void) | null = vi.fn()) => show(createElement(YouCard, { music: music(now), room: "Lounge", onLook, ...card }));
  const song = { title: "<b>Immortals</b>", by: "Fall Out Boy", cover: "https://i.scdn.co/image/300", url: "https://open.spotify.com/track/1" };
  const buttons = (page: Page) => some(page, "BUTTON").map((b) => b.text);

  it("without a connection the deck opens Spotify from a real link, and says you are done only once you are listening", () => {
    const before = deck({ state: "off" });
    expect(buttons(before)).toEqual([]);
    expect(link(before)!.props).toMatchObject({ href: "https://open.spotify.com/", target: "_blank", rel: "noopener noreferrer" });
    link(before)!.props.onClick();
    expect(onPick).toHaveBeenCalledOnce();
    some(deck({ state: "off" }, on("deck", null)), "BUTTON")[0].props.onClick();
    expect(onDone).toHaveBeenCalledOnce();
  });
  it("shows the song as plain text, linked to Spotify, on both cards", () => {
    for (const page of [you({ state: "on", song }), deck({ state: "on", song })]) {
      const tile = some(page, "A").find((a) => a.props.href === song.url)!;
      expect(tile.text).toContain("<b>Immortals</b>");
      expect(tile.props).toMatchObject({ target: "_blank", rel: "noopener noreferrer", "aria-label": "<b>Immortals</b> by Fall Out Boy. Open in Spotify" });
    }
  });
  it("offers what helps in each state, and nothing about Spotify to someone who cannot connect", () => {
    expect([text(you({ state: "off" })), buttons(you({ state: "off" }))]).toEqual(["In the Lounge", ["Change how you look"]]);
    expect(buttons(you({ state: "none" }))).toEqual(["Connect Spotify", "Change how you look"]);
    expect(buttons(you({ state: "reconnect" }))).toEqual(["Connect again", "Change how you look"]);
    expect(text(you({ state: "on", song: null }))).toBe("Nothing playing on Spotify right now.");
    expect(buttons(deck({ state: "none" }))).toEqual(["Connect Spotify"]);
    expect(buttons(deck({ state: "reconnect" }))).toEqual(["Connect again", "Disconnect"]);
    for (const state of ["on", "busy", "denied"] as const) expect(buttons(deck({ state, song: null, waitMs: 1 } as Listening))).toEqual(["Disconnect"]);
    expect(some(you(null, null), "BUTTON")[0].props.disabled).toBe(true);
  });
  it("connects in the browser from the desktop app, which cannot leave Fern", () => {
    s.desktop = true;
    expect(link(you({ state: "none" }))).toMatchObject({ text: "Connect Spotify in your browser", props: { href: "/virtual-home" } });
  });
});

describe("the treadmill", () => {
  const press = (page: Page, label: string) => some(page, "BUTTON").find((b) => b.props["aria-label"] === label)!.props.onClick();
  it("ticks off plain habits, adds to those with an amount, and leaves out what is not for today", () => {
    s.habits = [habit("Read"), habit("Water", { target: 2000, unit: "ml", step: 250, amountToday: 500 }), habit("Gym", { schedule: "WEEKLY", target: 30, unit: "min", step: 5 }), habit("Rest", { dueToday: false })];
    const page = show(createElement(TreadmillCard, card));
    expect(s.toggle).not.toHaveBeenCalled();
    expect(some(page, "BUTTON")).toHaveLength(3);
    press(page, "Mark Read done");
    press(page, "Mark Gym done");
    expect(s.toggle.mock.calls).toEqual([["Read", "2026-12-25"], ["Gym", "2026-12-25"]]);
    some(page, "BUTTON").find((b) => String(b.props["aria-label"]).startsWith("Add"))!.props.onClick();
    expect(s.add.mock.calls).toEqual([["Water", "2026-12-25", 250]]);
  });
  it("can undo a finished habit", () => {
    s.habits = [habit("Read", { doneToday: true })];
    press(show(createElement(TreadmillCard, card)), "Read done. Undo");
    expect(s.toggle).toHaveBeenCalledOnce();
  });
  it("helps when there are none, and says when Habits is switched off without reading it", () => {
    expect(text(show(createElement(TreadmillCard, card)))).toContain("You have no habits yet");
    s.habits = [habit("Rest", { dueToday: false })];
    expect(text(show(createElement(TreadmillCard, card)))).toContain("No habits for today");
    s.read = [];
    s.hiddenPages = ["habits"];
    expect(text(show(createElement(TreadmillCard, card)))).toContain("Habits is switched off");
    expect(s.read).toEqual([]);
  });
});
