// Steps (`- [ ]`) inside a ticket's Markdown. The parser is the one Preview uses, so both agree on what a step is.
// The text is never rewritten: ticking changes the one character between the brackets.
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { RefusedError } from "./refused";

export type Step = { line: number; text: string; done: boolean };

type Node = {
  type: string; value?: string; alt?: string | null; checked?: boolean | null; children?: Node[];
  position?: { start: { line: number; offset?: number } };
};

/** A step with where its mark is, and its text with the line breaks kept. */
type Found = Step & { mark: number; lines: string };

const parser = unified().use(remarkParse).use(remarkGfm);

const collapse = (text: string) => text.replace(/\s+/g, " ").trim();

function visibleText(node: Node): string {
  if (node.type === "break") return "\n";
  return node.value ?? node.alt ?? (node.children ?? []).map(visibleText).join("");
}

const MOST_NESTED = 50;
/** The quote and list marks a line starts with. */
const MARKS = /[ \t]*(?:>|(?:[-+*]|\d{1,9}[.)])(?=[ \t]|$))/y;

/** Whether a line opens more quotes and lists inside each other than anyone writes. Reading those can take the parser many seconds, or all of the stack. */
export function isTooNested(markdown: string): boolean {
  return markdown.split(/[\r\n]/).some((line) => {
    MARKS.lastIndex = 0;
    let marks = 0;
    while (marks <= MOST_NESTED && MARKS.test(line)) marks++;
    return marks > MOST_NESTED;
  });
}

/** None in text that cannot be read, because every read of a board counts them. */
function findSteps(markdown: string): Found[] {
  // Most text has no step in it, and then there is nothing to parse.
  if (!/\[[ \t\r\nxX]\]/.test(markdown) || isTooNested(markdown)) return [];
  try {
    return readSteps(markdown);
  } catch {
    return [];
  }
}

function readSteps(markdown: string): Found[] {
  const steps: Found[] = [];
  const visit = (node: Node) => {
    if (node.type === "listItem" && typeof node.checked === "boolean" && node.position?.start.offset !== undefined) {
      const from = node.position.start.offset;
      // Only the list marker, spaces and quote marks can come before the first bracket.
      const box = /\[[ \t\r\nxX]\]/.exec(markdown.slice(from));
      const paragraph = node.children?.find((child) => child.type === "paragraph");
      if (box && paragraph) {
        const lines = visibleText(paragraph).split(/\r\n?|\n/).map((line) => line.trim()).join("\n").trim();
        steps.push({ line: node.position.start.line, text: collapse(lines), done: node.checked, mark: from + box.index + 1, lines });
      }
    }
    node.children?.forEach(visit);
  };
  visit(parser.parse(markdown));
  return steps;
}

const setMark = (markdown: string, mark: number, value: " " | "x") => markdown.slice(0, mark) + value + markdown.slice(mark + 1);
const tick = (markdown: string, step: Found, done: boolean) => (step.done === done ? markdown : setMark(markdown, step.mark, done ? "x" : " "));

export function listSteps(markdown: string): Step[] {
  return findSteps(markdown).map(({ line, text, done }) => ({ line, text, done }));
}

export function countSteps(markdown: string): { done: number; total: number } | null {
  const steps = findSteps(markdown);
  return steps.length ? { done: steps.filter((s) => s.done).length, total: steps.length } : null;
}

export function setStepAt(markdown: string, line: number, done: boolean): string {
  const step = findSteps(markdown).find((s) => s.line === line);
  return step ? tick(markdown, step, done) : markdown;
}

export function setStepByText(markdown: string, text: string, done: boolean): string {
  const wanted = collapse(text);
  const matches = findSteps(markdown).filter((s) => s.text === wanted);
  if (matches.length === 0) throw new RefusedError("No step matches that text");
  if (matches.length > 1) throw new RefusedError("More than one step matches that text");
  return tick(markdown, matches[0], done);
}

/** `mine` with the ticks of `latest` applied, or null when the two really conflict. */
export function mergeTicks(base: string, latest: string, mine: string): string | null {
  const before = findSteps(base);
  const after = findSteps(latest);
  const unticked = (markdown: string, steps: Found[]) => steps.reduce((out, s) => setMark(out, s.mark, " "), markdown);
  if (unticked(base, before) !== unticked(latest, after)) return null;

  // A line typed directly under a step becomes part of it, so a step may have grown by whole lines.
  const alike = (steps: Found[], step: Found) => steps.filter((s) => s.lines === step.lines || s.lines.startsWith(`${step.lines}\n`));
  const typed = findSteps(mine);
  let merged = mine;
  for (const [i, step] of before.entries()) {
    const { done } = after[i];
    if (step.done === done) continue;
    // Look-alikes in either text leave no way to know which one was meant.
    const matches = alike(typed, step);
    if (alike(before, step).length !== 1 || matches.length !== 1) return null;
    merged = tick(merged, matches[0], done);
  }
  return merged;
}
