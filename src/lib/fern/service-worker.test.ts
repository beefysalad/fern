import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { SIDEBAR_NAV } from "./data";

type Win = { url: string; postMessage: ReturnType<typeof vi.fn>; focus: ReturnType<typeof vi.fn> };
const win = (path: string): Win => ({ url: "https://fern.test" + path, postMessage: vi.fn(), focus: vi.fn() });

/** Runs public/sw.js against fake windows and taps a notification. */
async function tap(windows: Win[], action: string, data?: { url: string }) {
  const listeners: Record<string, (e: unknown) => void> = {};
  const openWindow = vi.fn();
  const self = {
    location: { origin: "https://fern.test" },
    addEventListener: (type: string, fn: (e: unknown) => void) => { listeners[type] = fn; },
    clients: { matchAll: async () => windows, openWindow, claim: vi.fn() },
    skipWaiting: vi.fn(),
  };
  vm.runInNewContext(readFileSync(join(process.cwd(), "public/sw.js"), "utf8"), { self, caches: {}, fetch, Request, Response, URL });
  let done: Promise<unknown> = Promise.resolve();
  listeners.notificationclick({ action, notification: { close: vi.fn(), data }, waitUntil: (p: Promise<unknown>) => { done = p; } });
  await done;
  return openWindow;
}

describe("service worker: Going to bed", () => {
  it("records the tap from the Passwords page without opening another page", async () => {
    const passwords = win("/passwords");
    const open = await tap([passwords], "bed");
    expect(passwords.postMessage).toHaveBeenCalledWith({ type: "fern:bed" });
    expect(open).not.toHaveBeenCalled();
  });

  it("tells an open app page, which records the tap", async () => {
    const today = win("/today");
    const open = await tap([today], "bed");
    expect(today.postMessage).toHaveBeenCalledWith({ type: "fern:bed" });
    expect(open).not.toHaveBeenCalled();
  });

  it("skips pages outside the app, which cannot record it, and opens Sleep instead", async () => {
    const about = win("/about");
    const open = await tap([about], "bed");
    expect(about.postMessage).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledWith("/sleep?bed=1");
  });

  it("counts the Flow page as an app page", async () => {
    const flow = win("/flow");
    const open = await tap([flow], "bed");
    expect(flow.postMessage).toHaveBeenCalledWith({ type: "fern:bed" });
    expect(open).not.toHaveBeenCalled();
  });

  // The worker cannot import the app's page list, so this catches a new page that was not added to its own.
  it.each([...SIDEBAR_NAV.map(([k]) => k), "settings"])("counts /%s as an app page", async (key) => {
    const page = win("/" + key);
    const open = await tap([page], "bed");
    expect(page.postMessage).toHaveBeenCalledWith({ type: "fern:bed" });
    expect(open).not.toHaveBeenCalled();
  });

  it("picks the app page when there are both", async () => {
    const about = win("/about"), habits = win("/habits");
    await tap([about, habits], "bed");
    expect(habits.postMessage).toHaveBeenCalled();
    expect(about.postMessage).not.toHaveBeenCalled();
  });
});
