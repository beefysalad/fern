import { describe, expect, it } from "vitest";
import { linkRefs, refsFor, type Refs } from "./ticket-refs";
import type { TicketCard } from "./tickets";

const refs: Refs = { keys: ["WAND"], repoUrl: "https://github.com/a/b", issues: new Map([[185, { key: "WAND", number: 3 }]]) };
const links = (text: string, over: Partial<Refs> = {}) => linkRefs(text, { ...refs, ...over }).flatMap((part) => ("href" in part ? [[part.text, part.href]] : []));

describe("linkRefs", () => {
  it("links an issue number to its ticket, or else to GitHub", () => {
    expect(linkRefs("see #185.", refs)).toEqual([{ text: "see " }, { text: "#185", href: "/projects/WAND/3" }, { text: "." }]);
    expect(links("(#9)")).toEqual([["#9", "https://github.com/a/b/issues/9"]]);
    expect(links("#9 and #185", { repoUrl: null })).toEqual([["#185", "/projects/WAND/3"]]);
    expect(links("#9", { repoUrl: "https://gitlab.com/a/b" })).toEqual([]);
    expect(links("#9", { repoUrl: "https://github.com/a/b.git/" })).toEqual([["#9", "https://github.com/a/b/issues/9"]]);
  });

  it("links a ticket's code", () => {
    expect(links("WAND-12, then WAND-3")).toEqual([["WAND-12", "/projects/WAND/12"], ["WAND-3", "/projects/WAND/3"]]);
  });

  it.each(["UTF-8", "a#185", "#1st", "WAND-012", "XWAND-1", "WAND-1-2", "WAND-99999999999", "&#185;", "/#185", ""])("leaves %s as text", (text) => {
    expect(linkRefs(text, refs)).toEqual(text ? [{ text }] : []);
  });
});

describe("refsFor", () => {
  it("knows an issue by its ticket, but not one of another repository", () => {
    const ticket = (number: number, issueUrl: string | null) => ({ key: "WAND", number, issueUrl }) as TicketCard;
    const tickets = [ticket(1, null), ticket(3, "https://github.com/A/b/issues/185"), ticket(4, "https://github.com/other/c/issues/9")];
    expect(refsFor([{ key: "WAND" }, { key: "FERN" }], "https://github.com/a/b", tickets)).toEqual({ ...refs, keys: ["WAND", "FERN"] });
    expect([...refsFor([], null, tickets).issues.keys()]).toEqual([185, 9]);
  });

  it("reads the numbers in an imported issue as those of its own repository", () => {
    const ticket = (number: number, issueUrl: string) => ({ key: "WAND", number, issueUrl }) as TicketCard;
    const tickets = [ticket(1, "https://github.com/a/b/issues/12"), ticket(2, "https://github.com/other/c/issues/12"), ticket(3, "https://github.com/other/c/issues/5")];
    const from = refsFor([], "https://github.com/a/b", tickets, tickets[2].issueUrl);
    expect(linkRefs("#12 #7", from).flatMap((part) => ("href" in part ? [part.href] : []))).toEqual(["/projects/WAND/2", "https://github.com/other/c/issues/7"]);
  });
});
