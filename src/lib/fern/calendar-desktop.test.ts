import { describe, expect, it } from "vitest";
import { connectAction, returnToFernVisible, showReturnToFern } from "./calendar-desktop";

describe("connectAction", () => {
  it("stays in the browser flow without the desktop shell", () => {
    expect(connectAction({ present: false, ready: false })).toBe("browser");
  });
  it("goes through the browser handoff once the shell is ready", () => {
    expect(connectAction({ present: true, ready: true })).toBe("desktop");
  });
  it("waits while the shell is present but not ready", () => {
    expect(connectAction({ present: true, ready: false })).toBe("wait");
  });
});

describe("returnToFernVisible", () => {
  const desktop = { from: "desktop", flag: "connected" };
  it("shows only for from=desktop, calendar=connected and a freshly read ACTIVE status", () => {
    expect(returnToFernVisible(desktop, "ACTIVE")).toBe(true);
  });
  it("hides when the connection did not really become active", () => {
    expect(returnToFernVisible(desktop, "NOT_CONNECTED")).toBe(false);
    expect(returnToFernVisible(desktop, "NEEDS_RECONNECT")).toBe(false);
  });
  it("hides without from=desktop, or on an error or missing flag", () => {
    expect(returnToFernVisible({ from: null, flag: "connected" }, "ACTIVE")).toBe(false);
    expect(returnToFernVisible({ from: "web", flag: "connected" }, "ACTIVE")).toBe(false);
    expect(returnToFernVisible({ from: "desktop", flag: "error" }, "ACTIVE")).toBe(false);
    expect(returnToFernVisible({ from: "desktop", flag: null }, "ACTIVE")).toBe(false);
  });
});

describe("showReturnToFern", () => {
  it("shows only while the connection that earned it is still ACTIVE", () => {
    expect(showReturnToFern(true, "ACTIVE")).toBe(true);
  });
  it("disappears as soon as the status changes, for example after Disconnect or a sync that finds it broken", () => {
    expect(showReturnToFern(true, "NOT_CONNECTED")).toBe(false);
    expect(showReturnToFern(true, "NEEDS_RECONNECT")).toBe(false);
  });
  it("never shows without the earned flag", () => {
    expect(showReturnToFern(false, "ACTIVE")).toBe(false);
  });
});
