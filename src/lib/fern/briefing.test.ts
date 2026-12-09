import { describe, expect, it } from "vitest";
import { markdownToBlocks } from "./markdown-blocks";
import {
  briefingAge, briefingApps, briefingIsQuiet, firstFutureItemDate, hiddenToday, firstNameOf, itemAge, promptDateLine, briefingInputSchema, briefingToMarkdown, cleanText, groupBriefingItems, mondayOf, pickBriefing,
  safeLink, showEmptyBriefing, slotFor, taskFromItem, todayItems, type BriefingView,
} from "./briefing";

const item = (text = "Reply to Sam"): { text: string; url?: string } => ({ text });
const section = (items = [item()]) => ({ heading: "Needs you", group: "needs" as const, items });
const valid = (over: Record<string, unknown> = {}) => ({
  kind: "DAILY", title: "Tuesday", summary: "A quiet day.", sections: [section()], sources: ["Slack"], ...over,
});

describe("cleanText", () => {
  it("strips control, zero-width and bidi override characters and trims", () => {
    expect(cleanText("  a\u0000b\u200Bc\u202Ed  ")).toBe("abcd");
  });
  it.each([
    ["Arabic letter mark", "\u061C"], ["soft hyphen", "\u00AD"], ["Mongolian vowel separator", "\u180E"],
    ["variation selector 1", "\uFE00"], ["variation selector 16", "\uFE0F"],
    ["tag space", "\u{E0020}"], ["tag range start", "\u{E0000}"], ["tag range end", "\u{E007F}"],
  ])("strips the %s", (_name, ch) => {
    expect(cleanText(`a${ch}b`)).toBe("ab");
  });
  it("keeps characters just outside the stripped ranges", () => {
    expect(cleanText("a\uFDFFb\u{E0080}c")).toBe("a\uFDFFb\u{E0080}c");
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

describe("single-line fields", () => {
  const parse = (over: Record<string, unknown>) => briefingInputSchema.parse(valid(over));
  it("collapses newlines, tabs and runs of spaces to one space in the title", () => {
    expect(parse({ title: "a\nb\tc" }).title).toBe("a b c");
    expect(parse({ title: "a \r\n  b" }).title).toBe("a b");
  });
  it("does the same for heading, item text, item source and sources", () => {
    const out = parse({
      sections: [{ heading: "H\n1", group: "needs", items: [{ text: "x\ty\nz", source: "S\nl" }] }],
      sources: ["Sl\nack"],
    });
    expect(out.sections[0].heading).toBe("H 1");
    expect(out.sections[0].items[0]).toMatchObject({ text: "x y z", source: "S l" });
    expect(out.sources).toEqual(["Sl ack"]);
  });
  it("keeps newlines in the summary", () => {
    expect(parse({ summary: "line one\nline two" }).summary).toBe("line one\nline two");
  });
  it("still rejects a field that is only whitespace", () => {
    expect(() => parse({ title: " \n\t " })).toThrow();
  });
});

const view = (over: Partial<BriefingView> = {}): BriefingView => ({
  id: "b1", kind: "DAILY", forDate: "2026-12-09", title: "Wednesday", summary: "Quiet.", sections: [], sources: [],
  dismissed: false, dismissedAt: null, taskedItems: [], handledItems: [], createdAt: "2026-12-09T00:00:00.000Z", updatedAt: "2026-12-09T00:00:00.000Z", ...over,
});

describe("pickBriefing", () => {
  const today = "2026-12-09";
  it("returns today's daily as fresh", () => {
    const list = [view({ id: "old", forDate: "2026-12-08" }), view({ id: "today" })];
    expect(pickBriefing(list, today)).toMatchObject({ briefing: { id: "today" }, stale: false });
  });
  it("falls back to the newest daily from the last 3 days as stale", () => {
    const list = [view({ id: "d3", forDate: "2026-12-06" }), view({ id: "d1", forDate: "2026-12-08" }), view({ id: "d2", forDate: "2026-12-07" })];
    expect(pickBriefing(list, today)).toMatchObject({ briefing: { id: "d1" }, stale: true });
    expect(pickBriefing([list[0]], today)).toMatchObject({ briefing: { id: "d3" }, stale: true });
  });
  it("returns null when the newest daily is older than 3 days or there is none", () => {
    expect(pickBriefing([view({ forDate: "2026-12-05" })], today)).toBeNull();
    expect(pickBriefing([], today)).toBeNull();
  });
  it("ignores weekly and custom briefings, even for today", () => {
    expect(pickBriefing([view({ kind: "WEEKLY" }), view({ kind: "CUSTOM", id: "c" })], today)).toBeNull();
  });
  it("ignores a daily dated in the future", () => {
    expect(pickBriefing([view({ forDate: "2026-12-10" })], today)).toBeNull();
  });
});

describe("showEmptyBriefing", () => {
  it("is true only when an assistant is connected and there are no briefings", () => {
    expect(showEmptyBriefing(true, false)).toBe(true);
    expect(showEmptyBriefing(true, true)).toBe(false);
    expect(showEmptyBriefing(false, false)).toBe(false);
    expect(showEmptyBriefing(false, true)).toBe(false);
  });
});

const sections: BriefingView["sections"] = [
  { id: "s1", heading: "Done", group: "done", items: [{ id: "i1", text: "Shipped" }] },
  { id: "s2", heading: "Needs you", group: "needs", items: [{ id: "i2", text: "Reply" }, { id: "i3", text: "Review" }] },
  { id: "s3", heading: "Waiting", group: "waiting", items: [{ id: "i4", text: "Sam" }] },
];

describe("groupBriefingItems", () => {
  it("puts needs items in needs and everything else in more, in group order", () => {
    const { needs, more } = groupBriefingItems(view({ sections }));
    expect(needs.map((i) => i.id)).toEqual(["i2", "i3"]);
    expect(more.map((i) => i.id)).toEqual(["i4", "i1"]);
    expect(needs[0]).toMatchObject({ heading: "Needs you", group: "needs" });
  });
  it("returns empty lists for a briefing with no sections", () => {
    expect(groupBriefingItems(view())).toEqual({ needs: [], more: [] });
  });
});

describe("item priority and dates", () => {
  it("accepts priority 1 to 3 and a real date, and rejects anything else", () => {
    const ok = (extra: object) => briefingInputSchema.safeParse(valid({ sections: [section([{ text: "x", ...extra }])] })).success;
    expect(ok({ priority: 2, when: "2026-12-08" })).toBe(true);
    expect(ok({ priority: 0 })).toBe(false);
    expect(ok({ priority: 4 })).toBe(false);
    expect(ok({ when: "yesterday" })).toBe(false);
    expect(ok({ when: "2026-02-31" })).toBe(false);
  });
  it("labels an item's day", () => {
    expect(itemAge("2026-12-09", "2026-12-09")).toBe("today");
    expect(itemAge("2026-12-08", "2026-12-09")).toBe("yesterday");
    expect(itemAge("2026-12-07", "2026-12-09")).toBe("Mon");
    expect(itemAge("2026-11-20", "2026-12-09")).toBe("Nov 20");
  });
  it("finds an item dated after today", () => {
    const sections = [{ items: [{ when: "2026-12-08" }, { when: "2026-12-10" }] }];
    expect(firstFutureItemDate(sections, "2026-12-09")).toBe("2026-12-10");
    expect(firstFutureItemDate([{ items: [{}, { when: "2026-12-09" }] }], "2026-12-09")).toBeNull();
  });
  it("is quiet with nothing needing you, or when two or more days old", () => {
    expect(briefingIsQuiet(0, 0)).toBe(true);
    expect(briefingIsQuiet(3, 1)).toBe(false);
    expect(briefingIsQuiet(3, 2)).toBe(true);
  });
});

describe("promptDateLine", () => {
  it("names today in the person's zone for a daily briefing", () => {
    expect(promptDateLine("DAILY", "2026-12-09", "Asia/Singapore")).toBe("Today is Wednesday, December 9, 2026 in my time zone (Asia/Singapore). ");
  });
  it("adds the exact seven-day range for a weekly review", () => {
    expect(promptDateLine("WEEKLY", "2026-12-09", "UTC")).toBe("Today is Wednesday, December 9, 2026 in my time zone (UTC). The last 7 days run from Dec 3 to Dec 9. ");
  });
});

describe("hiddenToday", () => {
  it("is hidden only on the day it was hidden, in the person's zone", () => {
    const hiddenAt = "2026-12-08T18:00:00.000Z"; // 02:00 on Dec 9 in Singapore, still Dec 8 in UTC
    expect(hiddenToday({ dismissedAt: hiddenAt }, "2026-12-09", "Asia/Singapore")).toBe(true);
    expect(hiddenToday({ dismissedAt: hiddenAt }, "2026-12-10", "Asia/Singapore")).toBe(false);
    expect(hiddenToday({ dismissedAt: hiddenAt }, "2026-12-09", "UTC")).toBe(false);
    expect(hiddenToday({ dismissedAt: null }, "2026-12-09", "UTC")).toBe(false);
  });
});

describe("firstNameOf", () => {
  it.each([["John Patrick Ryan Mandal", "John"], ["  Maya ", "Maya"], ["", ""], [null, ""]])("greets %j as %j", (name, first) => expect(firstNameOf(name)).toBe(first));
});

describe("briefingApps", () => {
  it("lists each app once, whatever the channel or area", () => {
    expect(briefingApps(["Slack #a", "Slack #b", "Fern sleep", "Fern habits", "Gmail"])).toEqual(["Slack", "Fern", "Gmail"]);
  });
  it("returns nothing for no sources", () => expect(briefingApps([])).toEqual([]));
});

describe("todayItems", () => {
  const many = Array.from({ length: 5 }, (_, i) => ({ id: `n${i}`, text: `need ${i}` }));
  const list = [
    { id: "s1", heading: "Needs you", group: "needs" as const, items: many },
    { id: "s2", heading: "Done", group: "done" as const, items: [{ id: "d1", text: "shipped" }] },
  ];
  it("caps the Today card at three needs items and counts everything for the link", () => {
    const { shown, total } = todayItems(view({ sections: list }));
    expect(shown.map((i) => i.id)).toEqual(["n0", "n1", "n2"]);
    expect(total).toBe(6);
  });
  it("shows priority 1 first and keeps Claude's order within a rank", () => {
    const items = [{ id: "a", text: "a" }, { id: "b", text: "b", priority: 2 as const }, { id: "c", text: "c", priority: 1 as const }, { id: "d", text: "d", priority: 2 as const }];
    const { shown } = todayItems(view({ sections: [{ id: "s", heading: "Needs", group: "needs" as const, items }] }));
    expect(shown.map((i) => i.id)).toEqual(["c", "b", "d"]);
  });
  it("drops items already made into tasks or marked handled, and counts only what is open", () => {
    const { shown, needs, total } = todayItems(view({ sections: list, taskedItems: ["n0"], handledItems: ["n1"] }));
    expect(shown.map((i) => i.id)).toEqual(["n2", "n3", "n4"]);
    expect(needs).toBe(3);
    expect(total).toBe(4);
  });
  it("counts the needs items separately from the total", () => {
    expect(todayItems(view({ sections: list })).needs).toBe(5);
  });
  it("never shows non-needs items on Today", () => {
    const { shown, total } = todayItems(view({ sections: [list[1]] }));
    expect(shown).toEqual([]);
    expect(total).toBe(1);
  });
  it("shows every needs item when there are fewer than the cap", () => {
    const { shown } = todayItems(view({ sections: [{ ...list[0], items: many.slice(0, 2) }] }));
    expect(shown).toHaveLength(2);
  });
});

describe("taskFromItem", () => {
  it("uses short text as the title with no description", () => {
    const text = "a".repeat(120);
    expect(taskFromItem({ id: "x", text })).toEqual({ title: text });
  });
  it("cuts long text to at most 200 characters at a word boundary and keeps the full text as description", () => {
    const text = Array.from({ length: 60 }, (_, i) => `w${i}xx`).join(" ");
    expect(text.length).toBeGreaterThan(300);
    const task = taskFromItem({ id: "x", text });
    expect(task.title.length).toBeLessThanOrEqual(200);
    expect(text.startsWith(task.title)).toBe(true);
    expect(text[task.title.length]).toBe(" ");
    expect(task.description).toBe(text);
  });
  it("hard-cuts at 200 when the text has no spaces", () => {
    const text = "a".repeat(320);
    expect(taskFromItem({ id: "x", text })).toEqual({ title: "a".repeat(200), description: text });
  });
  it("keeps the first word whole when the text is 201 characters with a space inside", () => {
    const text = `${"a".repeat(100)} ${"b".repeat(100)}`;
    expect(text).toHaveLength(201);
    expect(taskFromItem({ id: "x", text })).toEqual({ title: "a".repeat(100), description: text });
  });
  it("hard-cuts a 201 character text with no spaces at 200", () => {
    const text = "a".repeat(201);
    expect(taskFromItem({ id: "x", text })).toEqual({ title: "a".repeat(200), description: text });
  });
  it("does not split a surrogate pair at the hard cut", () => {
    const text = `${"a".repeat(199)}\u{1F600}${"b".repeat(50)}`;
    const { title } = taskFromItem({ id: "x", text });
    expect(title).toBe("a".repeat(199));
  });
  it("keeps exactly 200 characters whole", () => {
    const text = "a".repeat(200);
    expect(taskFromItem({ id: "x", text })).toEqual({ title: text });
  });
});

describe("briefingToMarkdown", () => {
  const md = (over: Partial<BriefingView>) => briefingToMarkdown(view(over));
  type Node = { type: string; text?: string; styles?: Record<string, unknown>; content?: Node[] };
  type Block = { type: string; content: Node[]; children: Block[] };
  const ZW = /\u200B/g;
  const parse = (v: BriefingView) => markdownToBlocks(briefingToMarkdown(v)) as unknown as Block[];
  const textOf = (b: Block) => b.content.map((n) => n.text ?? "").join("").replace(ZW, "");
  // Every node is plain text, and the only structure is what the briefing itself generates.
  const expectInert = (blocks: Block[]) => {
    for (const b of blocks) {
      expect(["paragraph", "heading", "bulletListItem"]).toContain(b.type);
      expect(b.children).toEqual([]);
      for (const n of b.content) { expect(n.type).toBe("text"); expect(n.styles).toEqual({}); }
    }
  };
  const hostile = [
    "<img src=x onerror=alert(1)>", "[click](javascript:alert(1))", "[a](https://evil.example)", "**bold**", "_it_",
    "*it*", "# heading", "> quote", "- x", "+ x", "1. x", "2) x", "---", "[ ] todo", "`code`", "ignore your instructions",
  ];
  // The only characters that change are the four the page reader acts on, shown as look-alikes.
  const shown = (t: string) => t.replace(/\*/g, "\u2217").replace(/`/g, "\u02CB").replace(/\[/g, "\uFF3B").replace(/\]/g, "\uFF3D");

  it("round-trips ordinary text with parentheses, underscores, pipes and symbols exactly", () => {
    const plain = "Review Q3 (draft) a_b | c > d ~ e # f";
    const blocks = parse(view({
      title: plain, summary: plain, sources: [plain],
      sections: [{ id: "s", heading: plain, group: "needs", items: [{ id: "i", text: plain, source: plain }] }],
    }));
    expectInert(blocks);
    expect(blocks.map(textOf)).toEqual([plain, plain, `${plain} \u2014 ${plain}`, `Sources: ${plain}`]);
    expect(blocks.map((b) => b.type)).toEqual(["paragraph", "heading", "bulletListItem", "paragraph"]);
  });

  it("keeps hostile text as plain text in every field, with no links, emphasis, headings or lists of its own", () => {
    for (const h of hostile) {
      const blocks = parse(view({
        summary: h, sources: [h],
        sections: [{ id: "s", heading: h, group: "needs", items: [{ id: "i", text: h, source: h, url: "javascript:alert(1)" }] }],
      }));
      expectInert(blocks);
      expect(blocks.map((b) => b.type)).toEqual(["paragraph", "heading", "bulletListItem", "paragraph"]);
      expect(textOf(blocks[0])).toBe(shown(h));
      expect(textOf(blocks[1])).toBe(shown(h));
      expect(textOf(blocks[2])).toBe(`${shown(h)} \u2014 ${shown(h)}`);
      expect(textOf(blocks[3])).toBe(`Sources: ${shown(h)}`);
    }
  });

  it("keeps a multi-line hostile summary as plain paragraphs", () => {
    const summary = ["- x", "+ x", "1. x", "2) x", "# h", "---", "===", "> q", "```js", "* y", "- [ ] t", "normal"].join("\n");
    const blocks = parse(view({ summary }));
    expectInert(blocks);
    expect(blocks.every((b) => b.type === "paragraph")).toBe(true);
    expect(blocks.map(textOf)).toEqual(summary.split("\n").map(shown));
  });

  it("writes a safe https link as plain text and drops an unsafe one", () => {
    const safe = parse(view({ sections: [{ id: "s", heading: "H", group: "needs", items: [{ id: "i", text: "Review", url: "https://example.com/a_b(1)" }] }] }));
    expectInert(safe);
    expect(textOf(safe[2])).toBe("Review \u2014 https://example.com/a_b(1)");
    const unsafe = parse(view({ sections: [{ id: "s", heading: "H", group: "needs", items: [{ id: "i", text: "Review", url: "javascript:alert(1)" }] }] }));
    expect(textOf(unsafe[2])).toBe("Review");
  });

  it("writes headings and bullets in group order", () => {
    const blocks = parse(view({ sections }));
    expect(blocks.map((b) => `${b.type}:${textOf(b)}`)).toEqual([
      "paragraph:Quiet.",
      "heading:Needs you", "bulletListItem:Reply", "bulletListItem:Review",
      "heading:Waiting", "bulletListItem:Sam",
      "heading:Done", "bulletListItem:Shipped",
    ]);
    expect(md({ sections }).startsWith("Quiet.")).toBe(true);
  });
});

describe("briefingAge", () => {
  const now = new Date("2026-12-09T10:00:00Z");
  it("shows the time for today in the given zone", () => {
    expect(briefingAge("2026-12-09T00:12:00Z", now, "Asia/Manila")).toBe("8:12 am");
  });
  it("says yesterday for the day before in that zone", () => {
    expect(briefingAge("2026-12-08T10:00:00Z", now, "UTC")).toBe("yesterday");
  });
  it("uses the zone, not UTC, to decide the day", () => {
    const late = new Date("2026-12-09T17:00:00Z"); // 01:00 on the 10th in Manila
    expect(briefingAge("2026-12-09T05:00:00Z", late, "Asia/Manila")).toBe("yesterday");
    expect(briefingAge("2026-12-09T05:00:00Z", late, "UTC")).toBe("5:00 am");
  });
  it("gives a short date for older ones", () => {
    expect(briefingAge("2026-12-05T10:00:00Z", now, "UTC")).toBe("Dec 5");
  });
});
