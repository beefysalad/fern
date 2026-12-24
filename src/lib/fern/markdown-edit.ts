// What the format bar does to the text of a Markdown field and to its selection.

export type Format = "bold" | "italic" | "code" | "heading" | "list" | "step" | "link";

type Edit = { text: string; from: number; to: number };
type Inline = "bold" | "italic" | "code";
type Line = "heading" | "list" | "step";

const MARKS: Record<Inline, string> = { bold: "**", italic: "*", code: "`" };

/** Bold and italic share a character, so how many there are says which are on: `***` is both. */
const isOn = (format: Inline, run: number) => (format === "bold" ? run >= 2 : format === "italic" ? run % 2 === 1 : run >= 1);

function runAt(text: string, at: number, step: 1 | -1, char: string): number {
  let count = 0;
  while (text[at + count * step] === char) count++;
  return count;
}

function inline(text: string, from: number, to: number, format: Inline): Edit {
  // A space just inside the marks would stop them working.
  while (from < to && /\s/.test(text[from])) from++;
  while (to > from && /\s/.test(text[to - 1])) to--;
  const mark = MARKS[format];
  const char = mark[0];
  const size = mark.length;
  const chosen = text.slice(from, to);
  const before = text.slice(0, from);
  const after = text.slice(to);

  if (isOn(format, Math.min(runAt(text, from - 1, -1, char), runAt(text, to, 1, char)))) {
    return { text: before.slice(0, -size) + chosen + after.slice(size), from: from - size, to: to - size };
  }
  // The marks may have been selected along with the words.
  const lead = runAt(chosen, 0, 1, char);
  const trail = runAt(chosen, chosen.length - 1, -1, char);
  if (lead + trail <= chosen.length && isOn(format, Math.min(lead, trail)) && !chosen.slice(lead, chosen.length - trail).includes(char)) {
    const bare = chosen.slice(size, -size);
    return { text: before + bare + after, from, to: from + bare.length };
  }
  return { text: before + mark + chosen + mark + after, from: from + size, to: to + size };
}

const PREFIXES: Record<Line, { add: string; has: RegExp }> = {
  heading: { add: "## ", has: /^#{1,6} $/ },
  list: { add: "- ", has: /^(?:[-*+]|\d+[.)]) $/ },
  step: { add: "- [ ] ", has: /^[-*+] \[[ xX]\] $/ },
};

/** A line's indent, then whichever line mark it already starts with. */
const LINE_START = /^([ \t]*)(#{1,6} |[-*+] \[[ xX]\] |(?:[-*+]|\d+[.)]) )?/;

function lines(text: string, from: number, to: number, format: Line): Edit {
  const start = text.slice(0, from).lastIndexOf("\n") + 1;
  // A selection that stops at the start of a line does not take that line in.
  const last = to > from && text[to - 1] === "\n" ? to - 1 : to;
  const next = text.indexOf("\n", last);
  const end = next < 0 ? text.length : next;
  const rows = text.slice(start, end).split("\n").map((row) => {
    const [whole, indent, old = ""] = LINE_START.exec(row)!;
    return { row, indent, old, rest: row.slice(whole.length) };
  });
  const single = rows.length === 1;
  const marked = rows.filter((r) => single || r.row.trim());
  const { add, has } = PREFIXES[format];
  const remove = marked.length > 0 && marked.every((r) => has.test(r.old));

  let oldAt = start;
  let newAt = start;
  let newFrom = from;
  let newTo = to;
  const out = rows.map((r) => {
    const prefix = !marked.includes(r) ? r.old : remove ? "" : has.test(r.old) ? r.old : add;
    const row = r.indent + prefix + r.rest;
    // Keeps a position beside the same character; one inside the old mark goes to just after the new one.
    const move = (position: number) => {
      const column = position - oldAt;
      if (column < r.indent.length) return newAt + column;
      return newAt + r.indent.length + prefix.length + Math.max(0, column - r.indent.length - r.old.length);
    };
    if (from >= oldAt && from <= oldAt + r.row.length) newFrom = move(from);
    if (to >= oldAt && to <= oldAt + r.row.length) newTo = move(to);
    oldAt += r.row.length + 1;
    newAt += row.length + 1;
    return row;
  });
  // The end may lie past the lines that changed.
  if (to > end) newTo = to + newAt - oldAt;
  return { text: text.slice(0, start) + out.join("\n") + text.slice(end), from: newFrom, to: newTo };
}

export function applyFormat(text: string, from: number, to: number, format: Format): { text: string; from: number; to: number } {
  if (format === "heading" || format === "list" || format === "step") return lines(text, from, to, format);
  if (format === "link") {
    const chosen = text.slice(from, to);
    return { text: `${text.slice(0, from)}[${chosen}]()${text.slice(to)}`, from: from + 1, to: to + 1 };
  }
  return inline(text, from, to, format);
}
