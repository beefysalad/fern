import { beforeEach, describe, expect, it, vi } from "vitest";
import { drawn } from "./projects/fake-dom";

const s = vi.hoisted(() => ({
  minutes: 0, hiddenPages: [] as string[], noted: false, since: null as string | null, phase: "idle", locked: false,
  goToBed: vi.fn(), start: vi.fn(), finish: vi.fn(),
  tickets: [] as object[] | undefined, asked: false,
}));
vi.mock("next/link", async () => {
  const { createElement: draw } = await import("react");
  return { default: (props: object) => draw("a", props) };
});
vi.mock("@/app/actions/tickets", () => ({ fetchDoingTickets: vi.fn() }));
vi.mock("@tanstack/react-query", () => ({ useQuery: ({ enabled }: { enabled: boolean }) => { s.asked = enabled; return { data: enabled ? s.tickets : undefined }; } }));
vi.mock("../hooks/project-writes", () => ({ readBetweenWrites: (f: unknown) => f }));
vi.mock("../hooks/account", () => ({ useAccountDay: () => ({ userId: "u1", now: { minutes: s.minutes }, preferences: { data: { hiddenPages: s.hiddenPages } } }) }));
vi.mock("../hooks/sleep", () => ({ useSleep: () => ({ summary: { bedTappedTonight: s.noted, inBedSince: s.since }, isLoading: false, isGoingToBed: false, goToBed: s.goToBed }) }));
vi.mock("../hooks/flow", () => ({
  useFlowTimer: () => ({
    summary: { prefs: { focusMinutes: 25 }, active: s.phase === "idle" ? null : { label: "FERN-1 <b>Bold</b>" } },
    phase: s.phase, remaining: 754_000, locked: s.locked, start: s.start, finish: s.finish,
  }),
}));

import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { BedCard, PcCard } from "./virtual-home/cards";

const onSleep = vi.fn(), onWake = vi.fn(), close = { onClose: vi.fn(), onStep: vi.fn() };
const show = (what: "bed" | "pc") => {
  const box = document.createElement("div");
  flushSync(() => createRoot(box).render(what === "bed" ? createElement(BedCard, { ...close, onSleep, onWake }) : createElement(PcCard, close)));
  return drawn(box as never);
};
type Page = ReturnType<typeof show>;
const words = (value: unknown): string => (Array.isArray(value) ? value.map(words).join("") : typeof value === "string" || typeof value === "number" ? String(value) : value && typeof value === "object" && "props" in value ? words((value as { props: { children?: unknown } }).props.children) : "");
const buttons = (page: Page) => page.filter(({ tag, props }) => tag === "BUTTON" && props["aria-label"] !== "Close").map(({ props }) => ({ text: words(props.children), props }));
const text = (page: Page) => page.filter(({ tag }) => tag === "P").map(({ props }) => words(props.children)).join(" ");

beforeEach(() => {
  Object.assign(s, { minutes: 19 * 60, hiddenPages: [], noted: false, since: null as string | null, phase: "idle", locked: false, asked: false, tickets: [{ id: "t1", key: "FERN", number: 16, title: "<img src=x> bed" }] });
  vi.clearAllMocks();
  s.goToBed.mockResolvedValue(true);
});

describe("the bed", () => {
  const press = async () => {
    const [button] = buttons(show("bed"));
    button.props.onClick();
    await new Promise((done) => setTimeout(done));
    return button.text;
  };
  it("saves nothing by opening", () => {
    show("bed");
    expect(s.goToBed).not.toHaveBeenCalled();
  });
  it.each([["7 PM", 19], ["2 AM", 2]])("saves the bedtime at %s, then sleeps, and can be woken by undo", async (_, hour) => {
    s.minutes = hour * 60;
    expect(await press()).toBe("Going to bed");
    expect(s.goToBed.mock.calls).toEqual([[onWake]]);
    expect(onSleep).toHaveBeenCalledOnce();
  });
  it("is only a nap at 2 PM: says so and saves nothing", async () => {
    s.minutes = 14 * 60;
    expect(text(show("bed"))).toContain("Nothing is saved");
    expect(await press()).toBe("Take a nap");
    expect(s.goToBed).not.toHaveBeenCalled();
    expect(onSleep).toHaveBeenCalledOnce();
  });
  it("does nothing more when it was closed before the bedtime was saved", async () => {
    let saved!: (ok: boolean) => void;
    s.goToBed.mockReturnValue(new Promise<boolean>((r) => { saved = r; }));
    const box = document.createElement("div"), root = createRoot(box);
    flushSync(() => root.render(createElement(BedCard, { ...close, onSleep, onWake })));
    await new Promise((r) => setTimeout(r, 0));
    (buttons(drawn(box as never))[0].props.onClick as () => void)();
    flushSync(() => root.unmount());
    saved(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(s.goToBed).toHaveBeenCalledOnce();
    expect(onSleep).not.toHaveBeenCalled();
  });
  it("still knows the bedtime at 5 AM", async () => {
    Object.assign(s, { minutes: 5 * 60, since: "2026-12-09T07:00:00.000Z" });
    expect(await press()).toBe("Back to bed");
    expect(s.goToBed).not.toHaveBeenCalled();
    expect(onSleep).toHaveBeenCalledOnce();
  });
  it("does not save a second bedtime the same night", async () => {
    s.noted = true;
    expect(await press()).toBe("Back to bed");
    expect(s.goToBed).not.toHaveBeenCalled();
    expect(onSleep).toHaveBeenCalledOnce();
  });
  it("stays awake when the time could not be saved", async () => {
    s.goToBed.mockResolvedValue(false);
    await press();
    expect(onSleep).not.toHaveBeenCalled();
  });
  it("says when Sleep is switched off, and offers nothing to press", () => {
    s.hiddenPages = ["sleep"];
    const page = show("bed");
    expect(text(page)).toContain("Sleep is switched off");
    expect(buttons(page)).toEqual([]);
  });
});

describe("the PC", () => {
  it("starts a session named after the ticket you pick, with its title as plain text", () => {
    const page = show("pc");
    const [ticket] = buttons(page);
    expect(ticket.text).toBe("FERN-16<img src=x> bed");
    expect(page.some(({ props }) => props.dangerouslySetInnerHTML)).toBe(false);
    expect(s.start).not.toHaveBeenCalled();
    ticket.props.onClick();
    expect(s.start.mock.calls).toEqual([[{ label: "FERN-16 <img src=x> bed" }]]);
  });
  it.each(["running", "paused"])("shows a %s session with its time left, and only End ends it", (phase) => {
    s.phase = phase;
    const page = show("pc");
    expect(text(page)).toContain("FERN-1 <b>Bold</b>");
    expect(text(page)).toContain("12:34");
    expect(s.finish).not.toHaveBeenCalled();
    const [end] = buttons(page);
    expect(end.text).toBe("End session");
    end.props.onClick();
    expect(s.finish).toHaveBeenCalledOnce();
  });
  it("says when Flow is switched off, and reads no tickets", () => {
    s.hiddenPages = ["flow"];
    const page = show("pc");
    expect(text(page)).toContain("Flow is switched off");
    expect(buttons(page)).toEqual([]);
    expect(s.asked).toBe(false);
  });
  it("starts without a ticket when Projects is switched off", () => {
    s.hiddenPages = ["projects"];
    const page = show("pc");
    expect(text(page)).toContain("Projects is switched off");
    expect(s.asked).toBe(false);
    const all = buttons(page);
    expect(all.map((b) => b.text)).toEqual(["Start without a ticket"]);
    all[0].props.onClick();
    expect(s.start.mock.calls).toEqual([[{}]]);
  });
});
