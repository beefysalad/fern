import { readFileSync } from "node:fs";
import { join } from "node:path";

type Rule = { selectors: string[]; body: string; context: string | undefined };

export const loadFernCss = (): string => readFileSync(join(process.cwd(), "src/app/fern.css"), "utf8");

const norm = (s: string) => s.replace(/\s+/g, " ").trim();

function parse(css: string): Rule[] {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules: Rule[] = [];
  const ctx: string[] = [];
  let i = 0;
  let prelude = "";
  while (i < src.length) {
    const c = src[i];
    if (c === "{") {
      const head = norm(prelude);
      if (head.startsWith("@")) {
        ctx.push(head);
        prelude = "";
        i++;
      } else {
        let depth = 1;
        let j = i + 1;
        while (j < src.length && depth > 0) {
          if (src[j] === "{") depth++;
          else if (src[j] === "}") depth--;
          j++;
        }
        rules.push({
          selectors: head.split(",").map(norm).filter(Boolean),
          body: src.slice(i + 1, j - 1),
          context: ctx.length ? ctx[ctx.length - 1] : undefined,
        });
        prelude = "";
        i = j;
      }
    } else if (c === "}") {
      ctx.pop();
      prelude = "";
      i++;
    } else if (c === ";" && !prelude.trim().length) {
      i++;
    } else {
      prelude += c;
      i++;
    }
  }
  return rules;
}

/** Value of `prop` in the last rule listing `selector` (exact) in the given at-rule context. */
export function decl(css: string, selector: string, prop: string, context?: string): string | undefined {
  const ctx = context === undefined ? undefined : norm(context);
  let found: string | undefined;
  for (const r of parse(css)) {
    if (r.context !== ctx || !r.selectors.includes(selector)) continue;
    for (const d of r.body.split(";")) {
      const k = d.indexOf(":");
      if (k > 0 && d.slice(0, k).trim() === prop) found = d.slice(k + 1).trim();
    }
  }
  return found;
}

export function ruleCount(css: string, selector: string, context?: string): number {
  const ctx = context === undefined ? undefined : norm(context);
  return parse(css).filter((r) => r.selectors.includes(selector) && (context === undefined || r.context === ctx)).length;
}

/** Every selector (any context) containing `.className` as a whole class token. */
export function selectorsUsing(css: string, className: string): string[] {
  const re = new RegExp(`\\.${className.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])`);
  const out: string[] = [];
  for (const r of parse(css)) for (const s of r.selectors) {
    const m = re.exec(s);
    if (m && (m.index === 0 || !/[\w-]/.test(s[m.index - 1]))) out.push(s);
  }
  return out;
}
