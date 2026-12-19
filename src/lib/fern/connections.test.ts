import { describe, expect, it } from "vitest";
import { type Connection, groupConnections, idleCutoff, IDLE_DAYS, isUnused, groupUsageText, lastActivity, THIS_COMPUTER, usageText, viaText } from "./connections";

const NOW = new Date("2026-12-20T12:00:00.000Z");
const DAY = 86_400_000;
const ago = (days: number, from: Date = NOW) => new Date(from.getTime() - days * DAY);

let n = 0;
function conn(over: Partial<Connection> = {}): Connection {
  const approvedAt = over.approvedAt ?? ago(2);
  return {
    id: `c${++n}`,
    clientName: "Claude Code",
    named: true,
    canWrite: false,
    areas: [],
    createdAt: approvedAt,
    approvedAt,
    lastUsedAt: null,
    via: ["this computer"],
    ...over,
  };
}

describe("idleCutoff", () => {
  it("is 30 days before now", () => {
    expect(IDLE_DAYS).toBe(30);
    expect(idleCutoff(NOW).getTime()).toBe(NOW.getTime() - 30 * DAY);
  });
});

describe("isUnused", () => {
  const cutoff = idleCutoff(NOW);
  it("needs an approval strictly before the cutoff", () => {
    expect(isUnused(conn({ approvedAt: new Date(cutoff.getTime() - 1) }), NOW)).toBe(true);
    expect(isUnused(conn({ approvedAt: cutoff }), NOW)).toBe(false);
    expect(isUnused(conn({ approvedAt: ago(1) }), NOW)).toBe(false);
  });
  it("is not unused with a call at or after the cutoff, but is with an older one", () => {
    const approvedAt = ago(90);
    expect(isUnused(conn({ approvedAt, lastUsedAt: cutoff }), NOW)).toBe(false);
    expect(isUnused(conn({ approvedAt, lastUsedAt: new Date(cutoff.getTime() - 1) }), NOW)).toBe(true);
    expect(isUnused(conn({ approvedAt, lastUsedAt: null }), NOW)).toBe(true);
  });
  it("accepts string dates", () => {
    const c = conn({ approvedAt: ago(90).toISOString() as unknown as Date, lastUsedAt: ago(1).toISOString() as unknown as Date });
    expect(isUnused(c, NOW)).toBe(false);
  });
});

describe("lastActivity", () => {
  it("is the later of approval and last call", () => {
    expect(lastActivity(conn({ approvedAt: ago(10), lastUsedAt: ago(3) })).getTime()).toBe(ago(3).getTime());
    expect(lastActivity(conn({ approvedAt: ago(1), lastUsedAt: ago(5) })).getTime()).toBe(ago(1).getTime());
    expect(lastActivity(conn({ approvedAt: ago(4), lastUsedAt: null })).getTime()).toBe(ago(4).getTime());
  });
});

describe("usageText", () => {
  it("describes recent use relatively", () => {
    expect(usageText(conn({ lastUsedAt: new Date(NOW.getTime() - 10_000) }), NOW)).toBe("Last used just now");
    expect(usageText(conn({ lastUsedAt: new Date(NOW.getTime() - 5 * 60_000) }), NOW)).toBe("Last used 5 minutes ago");
    expect(usageText(conn({ lastUsedAt: new Date(NOW.getTime() - 2 * 3_600_000) }), NOW)).toBe("Last used 2 hours ago");
    expect(usageText(conn({ lastUsedAt: ago(1) }), NOW)).toBe("Last used yesterday");
    expect(usageText(conn({ lastUsedAt: ago(12) }), NOW)).toBe("Last used 12 days ago");
  });
  it("says no calls in 30 days for an old approval, and no calls yet for a new one", () => {
    expect(usageText(conn({ approvedAt: ago(40) }), NOW)).toBe("No tool calls in the last 30 days");
    expect(usageText(conn({ approvedAt: ago(40), lastUsedAt: ago(35) }), NOW)).toBe("No tool calls in the last 30 days");
    expect(usageText(conn({ approvedAt: ago(5) }), NOW)).toBe("No tool calls yet");
  });
  it("does not say no calls yet for an old connection approved again recently", () => {
    expect(usageText(conn({ createdAt: ago(90), approvedAt: ago(2), lastUsedAt: null }), NOW)).toBe("No tool calls in the last 30 days");
    expect(usageText(conn({ createdAt: idleCutoff(NOW), approvedAt: ago(2), lastUsedAt: null }), NOW)).toBe("No tool calls yet");
  });
  it("uses the window edge: a call exactly at the cutoff still counts", () => {
    expect(usageText(conn({ approvedAt: ago(60), lastUsedAt: idleCutoff(NOW) }), NOW)).toBe("Last used 30 days ago");
  });
});

describe("groupConnections", () => {
  it("merges the same name on this computer, newest activity first", () => {
    const a = conn({ approvedAt: ago(5) });
    const b = conn({ approvedAt: ago(9), lastUsedAt: ago(1), canWrite: true });
    const c = conn({ approvedAt: ago(7) });
    const [g, ...rest] = groupConnections([a, b, c], NOW);
    expect(rest).toEqual([]);
    expect(g.name).toBe("Claude Code");
    expect(g.via).toEqual(["this computer"]);
    expect(g.connections.map((x) => x.id)).toEqual([b.id, a.id, c.id]);
    expect(g.canWrite).toBe(true);
    expect(g.lastUsedAt?.getTime()).toBe(ago(1).getTime());
    expect(g.unusedIds).toEqual([]);
  });

  it("trims names, but is otherwise exact", () => {
    const groups = groupConnections([conn({ clientName: " Claude Code " }), conn({ clientName: "Claude Code" }), conn({ clientName: "claude code" })], NOW);
    expect(groups).toHaveLength(2);
  });

  it("keeps hosted, this computer and mixed apart; hosted sets are order-independent", () => {
    const local = conn({ via: ["this computer"] });
    const hosted = conn({ via: ["claude.ai"] });
    const mixed = conn({ via: ["claude.ai", "this computer"] });
    const two = conn({ via: ["a.example", "claude.ai"] });
    const two2 = conn({ via: ["a.example", "claude.ai"] });
    const groups = groupConnections([local, hosted, mixed, two, two2], NOW);
    expect(groups).toHaveLength(4);
    expect(groups.find((g) => g.connections.length === 2)?.via).toEqual(["a.example", "claude.ai"]);
  });

  it("never merges unnamed apps", () => {
    const groups = groupConnections([conn({ clientName: "An app", named: false }), conn({ clientName: "An app", named: false })], NOW);
    expect(groups).toHaveLength(2);
    expect(new Set(groups.map((g) => g.key)).size).toBe(2);
    // And a client really named "An app" is not merged with them.
    expect(groupConnections([conn({ clientName: "An app", named: false }), conn({ clientName: "An app", named: true })], NOW)).toHaveLength(2);
  });

  it("lists unusedIds and sorts groups by newest activity, with stable ties", () => {
    const old1 = conn({ clientName: "Old", approvedAt: ago(80) });
    const old2 = conn({ clientName: "Old", approvedAt: ago(70) });
    const fresh = conn({ clientName: "Fresh", approvedAt: ago(1) });
    const groups = groupConnections([old1, fresh, old2], NOW);
    expect(groups.map((g) => g.name)).toEqual(["Fresh", "Old"]);
    expect(groups[1].unusedIds.sort()).toEqual([old1.id, old2.id].sort());

    const t1 = conn({ clientName: "B", approvedAt: ago(3) });
    const t2 = conn({ clientName: "A", approvedAt: ago(3) });
    expect(groupConnections([t1, t2], NOW).map((g) => g.name)).toEqual(["A", "B"]);
    expect(groupConnections([t2, t1], NOW).map((g) => g.name)).toEqual(["A", "B"]);
  });

  it("returns [] for an empty list and accepts string dates", () => {
    expect(groupConnections([], NOW)).toEqual([]);
    const s = conn({ approvedAt: ago(2).toISOString() as unknown as Date, lastUsedAt: ago(1).toISOString() as unknown as Date });
    expect(groupConnections([s], NOW)[0].lastUsedAt?.getTime()).toBe(ago(1).getTime());
  });
});

describe("groupUsageText", () => {
  const g = (connections: Connection[], lastUsedAt: Date | null = null) => ({ connections, lastUsedAt });
  it("says no tool calls yet only when every connection would", () => {
    expect(groupUsageText(g([conn({ id: "a", createdAt: ago(5) }), conn({ id: "b", createdAt: ago(2) })]), NOW)).toBe("No tool calls yet");
  });
  it("does not say it for a group holding an old connection", () => {
    expect(groupUsageText(g([conn({ id: "a", createdAt: ago(5) }), conn({ id: "b", createdAt: ago(90), approvedAt: ago(1) })]), NOW)).toBe("No tool calls in the last 30 days");
  });
  it("describes the newest recent call", () => {
    expect(groupUsageText(g([conn({ id: "a" })], ago(1)), NOW)).toBe("Last used yesterday");
  });
});

describe("viaText", () => {
  it("names hosted addresses and a mix with this computer", () => {
    expect(viaText(["claude.ai"])).toBe("through claude.ai");
    expect(viaText(["claude.ai", THIS_COMPUTER])).toBe("through claude.ai and this computer");
  });
  it("says nothing for this computer alone", () => {
    expect(viaText([THIS_COMPUTER])).toBe("");
    expect(viaText([])).toBe("");
  });
});
