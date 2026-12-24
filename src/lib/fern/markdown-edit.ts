// What the format bar does to the text of a Markdown field and to its selection.

export type Format = "bold" | "italic" | "code" | "heading" | "list" | "step" | "link";

type Edit = { text: string; from: number; to: number };
type Inline = "bold" | "italic" | "code";
type Line = "heading" | "list" | "step";

const MARKS = { bold: "**", italic: "*" };

/** Bold and italic share a character, so how many there are says which are on: `***` is both. */
const isOn = (format: "bold" | "italic", run: number) => (format === "bold" ? run >= 2 : run % 2 === 1);

function runAt(text: string, at: number, step: 1 | -1, char: string): number {
  let count = 0;
  while (text[at + count * step] === char) count++;
  return count;
}

/** Whether no run of asterisks inside would close the outer mark, as the first one in `**a** and **b**` does. */
function isOneRun(inner: string, format: "bold" | "italic"): boolean {
  let open = 0;
  for (const match of inner.matchAll(/\*+/g)) {
    if (!isOn(format, match[0].length)) continue;
    if (/\S/.test(inner[match.index - 1] ?? "")) {
      if (open === 0) return false;
      open--;
    } else open++;
  }
  return true;
}

/** Takes the format off the selection, or null when it does not have it. */
function unwrap(text: string, from: number, to: number, format: "bold" | "italic"): Edit | null {
  const chosen = text.slice(from, to);
  const size = MARKS[format].length;
  if (isOn(format, Math.min(runAt(text, from - 1, -1, "*"), runAt(text, to, 1, "*")))) {
    return { text: text.slice(0, from - size) + chosen + text.slice(to + size), from: from - size, to: to - size };
  }
  // The marks may have been selected along with the words.
  const lead = runAt(chosen, 0, 1, "*");
  const trail = runAt(chosen, chosen.length - 1, -1, "*");
  if (lead + trail > chosen.length || !isOn(format, Math.min(lead, trail))) return null;
  const bare = chosen.slice(size, -size);
  return isOneRun(bare, format) ? { text: text.slice(0, from) + bare + text.slice(to), from, to: from + bare.length } : null;
}

/** A code span ends at the next run of backticks as long as the one that opened it. */
const hasRun = (text: string, length: number) => (text.match(/`+/g) ?? []).some((run) => run.length === length);
/** A span whose text starts or ends with a backtick needs a space inside the fence. */
const needsPad = (text: string) => text.startsWith("`") || text.endsWith("`");

function unwrapCode(text: string, from: number, to: number): Edit | null {
  const chosen = text.slice(from, to);
  const pad = needsPad(chosen) && text[from - 1] === " " && text[to] === " " ? 1 : 0;
  const open = runAt(text, from - 1 - pad, -1, "`");
  if (open > 0 && open === runAt(text, to + pad, 1, "`") && !hasRun(chosen, open)) {
    const size = open + pad;
    return { text: text.slice(0, from - size) + chosen + text.slice(to + size), from: from - size, to: to - size };
  }
  const lead = runAt(chosen, 0, 1, "`");
  if (lead === 0 || lead * 2 > chosen.length || lead !== runAt(chosen, chosen.length - 1, -1, "`")) return null;
  let bare = chosen.slice(lead, -lead);
  if (hasRun(bare, lead)) return null;
  if (bare.startsWith(" ") && bare.endsWith(" ") && needsPad(bare.slice(1, -1))) bare = bare.slice(1, -1);
  return { text: text.slice(0, from) + bare + text.slice(to), from, to: from + bare.length };
}

const remove = (text: string, from: number, to: number, format: Inline) =>
  format === "code" ? unwrapCode(text, from, to) : unwrap(text, from, to, format);

function add(text: string, from: number, to: number, format: Inline): Edit {
  const chosen = text.slice(from, to);
  const mark = format === "code" ? "`".repeat(Math.max(0, ...(chosen.match(/`+/g) ?? []).map((run) => run.length)) + 1) : MARKS[format];
  const pad = format === "code" && needsPad(chosen) ? " " : "";
  const shift = mark.length + pad.length;
  return { text: text.slice(0, from) + mark + pad + chosen + pad + mark + text.slice(to), from: from + shift, to: to + shift };
}

/** The selection without the spaces at its ends: just inside the marks they would stop them working. */
function trimmed(text: string, from: number, to: number): [number, number] {
  while (from < to && /\s/.test(text[from])) from++;
  while (to > from && /\s/.test(text[to - 1])) to--;
  return [from, to];
}

/** The selected part of each line that has text, after the line's own mark. */
function parts(text: string, from: number, to: number): [number, number][] {
  const several = text.slice(from, to).includes("\n");
  const char = (at: number) => text[at] === "*" || text[at] === "`";
  const found: [number, number][] = [];
  let at = text.slice(0, from).lastIndexOf("\n") + 1;
  for (const row of text.slice(at).split("\n")) {
    if (at >= to) break;
    let [start, end] = trimmed(text, Math.max(from, at + LINE_START.exec(row)![0].length), Math.min(to, at + row.length));
    if (start < end) {
      // After pressing once, the marks of the first and last line lie partly outside the selection.
      if (several) {
        while (start > at && char(start - 1)) start--;
        while (end < at + row.length && char(end)) end++;
      }
      found.push([start, end]);
    }
    at += row.length + 1;
  }
  return found;
}

/** The text unchanged, selecting the words of an already formatted part and not marks that were inside it. */
function keep(text: string, from: number, to: number, without: Edit): Edit {
  const inside = without.from === from ? (text.length - without.text.length) / 2 : 0;
  return { text, from: from + inside, to: to - inside };
}

function inline(text: string, from: number, to: number, format: Inline): Edit {
  if (from === to) return remove(text, from, to, format) ?? add(text, from, to, format);
  const lines = parts(text, from, to);
  if (lines.length === 0) return { text, from, to };
  const removing = lines.every(([start, end]) => remove(text, start, end, format));
  let out = { text, from, to };
  let shift = 0;
  for (const [i, [start, end]] of lines.entries()) {
    const [a, b] = [start + shift, end + shift];
    const had = remove(out.text, a, b, format);
    // A line that already has the format is left as it is while the others get it.
    const next = removing ? had! : had ? keep(out.text, a, b, had) : add(out.text, a, b, format);
    shift += next.text.length - out.text.length;
    out = { text: next.text, from: i === 0 ? next.from : out.from, to: next.to };
  }
  return out;
}

const PREFIXES: Record<Line, { add: string; has: RegExp }> = {
  heading: { add: "## ", has: /^#{1,6} $/ },
  list: { add: "- ", has: /^(?:[-*+]|\d+[.)]) $/ },
  step: { add: "- [ ] ", has: /^(?:[-*+]|\d+[.)]) \[[ xX]\] $/ },
};

/** A line's indent and quote marks, then whichever line mark it already starts with. */
const LINE_START = /^([ \t]*(?:>[ \t]*)*)(#{1,6} |(?:[-*+]|\d+[.)]) (?:\[[ xX]\] )?)?/;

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
