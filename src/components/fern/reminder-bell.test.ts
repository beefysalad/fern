import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./store", () => ({ useFern: () => ({}) }));
vi.mock("./hooks/habits", () => ({ useHabits: () => ({}) }));
vi.mock("./hooks/money", () => ({ useMoney: () => ({}) }));
vi.mock("./hooks/reminders", () => ({ useReminders: () => ({}) }));

import { showNotification } from "./reminder-bell";

afterEach(() => vi.unstubAllGlobals());
const refused = () => vi.fn(function () { throw new TypeError("Illegal constructor"); });

describe("showNotification", () => {
  it("goes through the service worker when it runs, which Android Chrome requires", async () => {
    const shown = vi.fn();
    const ctor = refused();
    vi.stubGlobal("Notification", ctor);
    vi.stubGlobal("navigator", { serviceWorker: { getRegistration: async () => ({ showNotification: shown }) } });
    expect(() => showNotification("Standup", { body: "Fern", tag: "r1" })).not.toThrow();
    await vi.waitFor(() => expect(shown).toHaveBeenCalledWith("Standup", { icon: "/icons/icon-192.png", body: "Fern", tag: "r1" }));
    expect(ctor).not.toHaveBeenCalled();
  });

  it("uses the plain constructor when no service worker is registered", async () => {
    const ctor = vi.fn();
    vi.stubGlobal("Notification", ctor);
    vi.stubGlobal("navigator", { serviceWorker: { getRegistration: async () => undefined } });
    showNotification("Standup", { tag: "r1" });
    await vi.waitFor(() => expect(ctor).toHaveBeenCalledWith("Standup", { tag: "r1" }));
  });

  it("never throws when neither way is allowed", async () => {
    const ctor = refused();
    vi.stubGlobal("Notification", ctor);
    vi.stubGlobal("navigator", {});
    expect(() => showNotification("Standup", {})).not.toThrow();
    vi.stubGlobal("navigator", { serviceWorker: { getRegistration: async () => { throw new Error("blocked"); } } });
    expect(() => showNotification("Standup", {})).not.toThrow();
    await vi.waitFor(() => expect(ctor).toHaveBeenCalledTimes(2));
  });
});
