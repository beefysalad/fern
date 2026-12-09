import { describe, expect, it } from "vitest";
import { briefingInputSchema, cleanText, mondayOf, safeLink, slotFor } from "./briefing";

const item = (text = "Reply to Sam"): { text: string; url?: string } => ({ text });
const section = (items = [item()]) => ({ heading: "Needs you", group: "needs" as const, items });
const valid = (over: Record<string, unknown> = {}) => ({
  kind: "DAILY", title: "Tuesday", summary: "A quiet day.", sections: [section()], sources: ["Slack"], ...over,
});

describe("cleanText", () => {
  it("strips control, zero-width and bidi override characters and trims", () => {
    expect(cleanText("  a\u0000b\u200Bc\u202Ed  ")).toBe("abcd");
  });
});

describe("safeLink", () => {
  it("accepts https and returns the host", () => {
    expect(safeLink("https://example.com/a")).toEqual({ href: "https://example.com/a", host: "example.com" });
  });
  it("refuses other schemes, credentials and long urls", () => {
    expect(safeLink("javascript:alert(1)")).toBeNull();
    expect(safeLink("http://x.com")).toBeNull();
    expect(safeLink("https://user:pw@x.com")).toBeNull();
    expect(safeLink(`https://x.com/${"a".repeat(486)}`)).not.toBeNull();
    expect(safeLink(`https://x.com/${"a".repeat(487)}`)).toBeNull();
  });
});

describe("mondayOf and slotFor", () => {
  it("finds the Monday of the week, treating Sunday as the end", () => {
    expect(mondayOf("2026-12-09")).toBe("2026-12-07");
    expect(mondayOf("2026-12-13")).toBe("2026-12-07");
    expect(mondayOf("2026-12-07")).toBe("2026-12-07");
  });
  it("builds a slot per kind", () => {
    expect(slotFor("DAILY", "2026-12-09")).toBe("daily:2026-12-09");
    expect(slotFor("WEEKLY", "2026-12-09")).toBe("weekly:2026-12-07");
    expect(slotFor("CUSTOM", "2026-12-09", "abc")).toBe("custom:abc");
  });
});

describe("briefingInputSchema", () => {
  it("accepts the largest valid shape", () => {
    const sections = Array.from({ length: 8 }, () => ({
      heading: "h".repeat(60), group: "other" as const, items: Array.from({ length: 20 }, () => ({ text: "t".repeat(300), source: "s".repeat(30) })),
    }));
    const result = briefingInputSchema.safeParse(valid({ title: "t".repeat(120), summary: "s".repeat(600), sections, sources: Array.from({ length: 10 }, () => "x".repeat(30)) }));
    expect(result.success).toBe(true);
  });
  it("rejects what goes over a limit", () => {
    const bad = (over: Record<string, unknown>) => briefingInputSchema.safeParse(valid(over)).success;
    expect(bad({ sections: Array.from({ length: 9 }, () => section()) })).toBe(false);
    expect(bad({ sections: [section(Array.from({ length: 21 }, () => item()))] })).toBe(false);
    expect(bad({ sections: [section([item("x".repeat(301))])] })).toBe(false);
    expect(bad({ sections: [section([{ text: "a", url: "http://example.com" }])] })).toBe(false);
    expect(bad({ extra: 1 })).toBe(false);
    expect(bad({ title: "" })).toBe(false);
    expect(bad({ sources: Array.from({ length: 11 }, () => "x") })).toBe(false);
  });
  it("rejects a payload over 60 KB even when every field is in range", () => {
    const url = `https://example.com/${"a".repeat(470)}`;
    const sections = Array.from({ length: 8 }, () => section(Array.from({ length: 20 }, () => ({ text: "t".repeat(300), url }))));
    expect(briefingInputSchema.safeParse(valid({ sections })).success).toBe(false);
  });
  it("does not accept ids from the caller", () => {
    expect(briefingInputSchema.safeParse(valid({ sections: [{ ...section(), id: "x" }] })).success).toBe(false);
    expect(briefingInputSchema.safeParse(valid({ sections: [section([{ text: "a", id: "x" } as never])] })).success).toBe(false);
  });
  it("cleans text before counting it", () => {
    const result = briefingInputSchema.parse(valid({ title: " Hi\u200B " }));
    expect(result.title).toBe("Hi");
  });
});
