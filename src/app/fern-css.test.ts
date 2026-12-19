import { describe, expect, it } from "vitest";
import { decl, loadFernCss, ruleCount, selectorsUsing } from "@/test/css";

const css = loadFernCss();

describe("Flow controls", () => {
  it("centres the main control with no inner gap", () => {
    expect(decl(css, ".fl-main", "gap")).toBe("0");
  });
  it("pads the label only when shown", () => {
    expect(decl(css, '.fl-lbl[data-on="true"]', "margin-left")).toBe("10px");
    expect(decl(css, ".fl-lbl", "margin-left")).toBe("0");
  });
  it("has a single .fl-ctrls rule", () => expect(ruleCount(css, ".fl-ctrls")).toBe(1));
  it("has no dead rules", () => {
    expect(ruleCount(css, ".fl-go svg")).toBe(0);
    expect(ruleCount(css, ".fl-discard")).toBe(0);
    expect(ruleCount(css, ".fl-next")).toBe(0);
    expect(ruleCount(css, ".fl-grid>.mn-card:last-child")).toBe(0);
  });
  it("keeps the full-screen Start next row close to the controls without shifting the stack", () => {
    expect(decl(css, ".fl-full .fl-next-row", "height")).toBe("0");
    expect(decl(css, ".fl-full .fl-next-row", "margin-top")).toBe("-20px");
    expect(decl(css, ".fl-full .fl-next-row", "align-items")).toBe("flex-start");
  });
  it("keeps Start next reachable on short screens by reserving its height in the flow", () => {
    const short = "@media (max-height:560px)";
    expect(decl(css, ".fl-full .fl-next-row", "height", short)).toBe("auto");
    expect(decl(css, ".fl-full .fl-next-row", "margin-top", short)).toBe("0");
    expect(decl(css, ".fl-full", "overflow-y", short)).toBe("auto");
  });
  it("centres the ring, not the absolutely positioned Back button, on short screens", () => {
    const short = "@media (max-height:560px)";
    expect(decl(css, ".fl-full>.fl-ring", "margin-top", short)).toBe("auto");
    expect(decl(css, ".fl-full>:first-child", "margin-top", short)).toBeUndefined();
  });
  it("scales the full-screen digits with the shrunken ring on short screens", () => {
    const short = "@media (max-height:560px)";
    expect(decl(css, ".fl-full .fl-big", "font-size")).toBe("84px");
    expect(decl(css, ".fl-full .fl-big", "font-size", short)).toBe("min(84px,11.6vh)");
  });
  it("centres the Start next row", () => {
    expect(decl(css, ".fl-next-row", "justify-content")).toBe("center");
  });
});

describe("Pending Flow controls keep focus", () => {
  const AD = '[aria-disabled="true"]';
  it("show the disabled look for aria-disabled buttons", () => {
    expect(decl(css, ".btn" + AD, "opacity")).toBe(decl(css, ".btn:disabled", "opacity"));
    expect(decl(css, ".btn" + AD, "cursor")).toBe("default");
    expect(decl(css, ".tfocus" + AD, "opacity")).toBe(decl(css, ".tfocus:disabled", "opacity"));
    expect(decl(css, ".fl-main" + AD, "opacity")).toBe(".5");
    expect(decl(css, ".fl-sub" + AD, "opacity")).toBe(".5");
  });
  it("do not hover-highlight while aria-disabled", () => {
    expect(ruleCount(css, ".tfocus:hover:not(:disabled):not(" + AD + ")")).toBe(1);
  });
});

describe("Today layout", () => {
  const C536 = "@container td (min-width:536px)";
  const C960 = "@container td (min-width:960px)";
  it("makes the page a size container, wide", () => {
    expect(decl(css, ".page.td", "max-width")).toBe("1320px");
    expect(decl(css, ".page.td", "container")).toBe("td / inline-size");
  });
  it("stacks the cards in one column by default and splits Focus from the side cards on wide containers", () => {
    expect(decl(css, ".td-cols", "display")).toBe("grid");
    expect(decl(css, ".td-cols", "grid-template-columns")).toBe("minmax(0,1fr)");
    expect(decl(css, ".td-cols", "grid-template-columns", C960)).toBe("minmax(0,7fr) minmax(0,5fr)");
    expect(decl(css, ".td-cols", "align-items", C960)).toBe("start");
  });
  it("puts Due soon and Pages side by side from 536px", () => {
    expect(decl(css, ".td-pair", "grid-template-columns")).toBe("minmax(0,1fr)");
    expect(decl(css, ".td-pair", "grid-template-columns", C536)).toBe("repeat(2,minmax(0,1fr))");
  });
  it("keeps the old two-column page grid gone", () => {
    expect(ruleCount(css, ".td-grid")).toBe(0);
  });
  it("draws the day strip with a full-width axis and a now line", () => {
    expect(decl(css, ".td-strip", "position")).toBe("relative");
    expect(decl(css, ".td-nowl", "position")).toBe("absolute");
    expect(decl(css, ".td-mk", "position")).toBe("absolute");
  });
  it("hides the strip labels on narrow containers, where they cannot fit", () => {
    expect(decl(css, ".td-sl", "display", "@container td (max-width:639px)")).toBe("none");
  });
  it("folds finished tasks into a disclosure", () => {
    expect(ruleCount(css, ".td-done")).toBeGreaterThan(0);
    expect(ruleCount(css, ".td-grp")).toBeGreaterThan(0);
  });
  it("drops the old tile row and rail column", () => {
    expect(ruleCount(css, ".td-tiles")).toBe(0);
    expect(ruleCount(css, ".td-rail-col")).toBe(0);
  });
  it("leaves the timeline rail alone", () => expect(decl(css, ".td-rail", "width")).toBe("12px"));
});

describe("Today task rows", () => {
  const CQ = "@container tdcard (max-width:440px)";
  it("makes each card a named size container", () => {
    expect(decl(css, ".td-card", "container")).toBe("tdcard / inline-size");
  });
  it("uses the compact menu in narrow cards", () => {
    expect(decl(css, ".trow .tfocus", "display", CQ)).toBe("none");
    expect(decl(css, ".trow .tact", "display", CQ)).toBe("none");
    expect(decl(css, ".trow .tmore", "display", CQ)).toBe("grid");
    expect(decl(css, ".trow .tmore", "width", CQ)).toBe("44px");
    expect(decl(css, ".trow .tmore:active", "background", CQ)).toBe("var(--bg-hover)");
  });
});

describe("Pages search focus", () => {
  it("shows an accent border and halo on keyboard focus", () => {
    expect(decl(css, ".pg-search:focus-within", "border-color")).toBe("var(--accent)");
    expect(decl(css, ".pg-search:focus-within", "box-shadow")).toBe("0 0 0 3px var(--accent-soft)");
  });
});

describe("dead css", () => {
  const dead: Record<string, string[]> = {
    "misc unused": ["atl", "auth-note", "banner", "bigadd", "callout", "dh", "does-ic", "ev-join", "fld", "foot", "frow", "hab", "hc", "hcard", "hcard-h", "hr", "is-handled", "legend", "menu-btn", "mny", "newtask", "nt-hint", "ob-opt", "ob-opt-ic", "ob-opts", "opt", "remrow", "sp-mail", "tl", "tm", "vault-select"],
    "old briefing list": ["bf-item", "bf-item-body", "bf-item-meta", "bf-item-text", "bf-list", "bf-acts", "bf-add", "bf-all", "bf-chip", "bf-done", "bf-foot", "bf-from", "bf-more", "bf-src", "bf-stale"],
    "old review": ["rvw", "rv-card", "rv-grid", "rv-lead", "rv-side", "rv-list", "rv-avg", "rv-bars", "rv-c", "rv-cm", "rv-eyebrow", "rv-when"],
    "old landing": ["why-grid", "why-copy", "why-name", "faq-wrap", "faq-item", "faq-chev"],
    "old about": ["about-grid", "about-copy", "about-id", "about-av", "about-quote", "about-side", "about-dev", "now-list"],
    "unused dashboard widget": ["wb", "wc-4", "wc-6", "wc-12", "wh", "w3"],
  };
  for (const [group, names] of Object.entries(dead)) {
    it(`has no ${group} selectors`, () => {
      for (const n of names) expect(selectorsUsing(css, n), n).toEqual([]);
    });
  }
  it("keeps the live review and briefing siblings", () => {
    expect(ruleCount(css, ".rv-set .rv-form")).toBeGreaterThan(0);
    expect(ruleCount(css, ".bf-body")).toBeGreaterThan(0);
  });
  it("keeps the live widget grid selectors", () => {
    for (const sel of [".grid", ".w", ".grip"]) expect(ruleCount(css, sel), sel).toBeGreaterThan(0);
  });
});

describe("Vault watch links layout", () => {
  it("lets the inline editor and its controls wrap within a narrow card", () => {
    expect(decl(css, ".vault-watch-controls", "flex-wrap")).toBe("wrap");
    expect(decl(css, ".vault-watch-in", "flex-wrap")).toBe("wrap");
    expect(decl(css, ".vault-watch-in input", "min-width")).toBe("0");
    expect(decl(css, ".vault-other-links a", "overflow-wrap")).toBe("anywhere");
  });

  it("contains the links editor in the sheet and the Resume label in the footer", () => {
    expect(decl(css, ".vault-link-row", "min-width")).toBe("0");
    expect(decl(css, ".vault-link-row", "grid-template-columns")).toBe("minmax(0,1fr)");
    expect(decl(css, ".vault-foot .vault-act", "height")).toBe("auto");
    expect(decl(css, ".vault-foot .vault-act", "min-height")).toBe("44px");
  });
});
