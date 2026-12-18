import { describe, expect, it } from "vitest";
import { connectMessage } from "./connect-message";

const s = (o: Partial<Parameters<typeof connectMessage>[0]>) => ({ provider: "GOOGLE" as const, status: "ACTIVE" as const, lastSyncedAt: null, lastError: null, ...o });

describe("connectMessage", () => {
  it("says connected only when the first sync worked", () => {
    expect(connectMessage(s({}))).toBe("Google Calendar connected");
  });
  it("asks for a reconnect when the first sync lost access", () => {
    expect(connectMessage(s({ status: "NEEDS_RECONNECT", lastError: "Google Calendar access was lost." }))).toMatch(/reconnect/i);
    expect(connectMessage(s({ status: "NEEDS_RECONNECT", lastError: "x" }))).not.toBe("Google Calendar connected");
  });
  it("says the first sync had a problem when it failed but the connection stands", () => {
    const m = connectMessage(s({ lastError: "Google Calendar is not available right now. Will retry." }));
    expect(m).toMatch(/connected/i);
    expect(m).toMatch(/problem|retry/i);
  });
});
