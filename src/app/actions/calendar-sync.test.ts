import { beforeEach, describe, expect, it, vi } from "vitest";

const requireUser = vi.fn();
vi.mock("@/server/session", () => ({ requireUser: () => requireUser() }));
const runner = vi.hoisted(() => ({
  calendarStatus: vi.fn(async () => []),
  syncNow: vi.fn(async () => ({ changed: false, status: [] })),
  connectGoogle: vi.fn(async () => ({ changed: true, status: [] })),
  disconnectGoogle: vi.fn(async () => undefined),
}));
vi.mock("@/server/calendar-sync-runner", () => runner);

import { connectCalendarAction, disconnectCalendarAction, getCalendarStatusAction, syncNowAction } from "./calendar-sync";

describe("calendar sync actions", () => {
  beforeEach(() => {
    requireUser.mockReset();
    Object.values(runner).forEach((f) => f.mockClear());
  });

  it("rejects signed-out callers before touching anything", async () => {
    requireUser.mockRejectedValue(new Error("NEXT_REDIRECT"));
    for (const call of [getCalendarStatusAction, syncNowAction, connectCalendarAction, disconnectCalendarAction]) {
      await expect(call()).rejects.toThrow();
    }
    Object.values(runner).forEach((f) => expect(f).not.toHaveBeenCalled());
  });

  it("only ever acts for the signed-in user", async () => {
    requireUser.mockResolvedValue({ id: "user-a" });
    await getCalendarStatusAction();
    await syncNowAction();
    await connectCalendarAction();
    await disconnectCalendarAction();
    expect(runner.calendarStatus).toHaveBeenCalledWith("user-a");
    expect(runner.syncNow).toHaveBeenCalledWith("user-a");
    expect(runner.connectGoogle).toHaveBeenCalledWith("user-a");
    expect(runner.disconnectGoogle).toHaveBeenCalledWith("user-a");
  });
});
