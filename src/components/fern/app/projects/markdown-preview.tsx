// A ticket's Markdown as it reads. Nothing in it may run, or make the browser ask another site for anything.
// Its own file, so the ticket page can load it with next/dynamic and the editing field stays light.
import { createContext, useContext, type ComponentProps, type ReactNode } from "react";
import Link from "next/link";
import Markdown, { type Components, type ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";
import { linkRefs, type Refs } from "@/lib/fern/ticket-refs";
import { isTooNested, listSteps } from "@/lib/fern/ticket-markdown";

type Node = {
  type: string; value?: string; tagName?: string; properties?: Record<string, unknown>; children?: Node[];
  position?: { start: { line: number } };
};

const safeUrl = (url: string) => (/^(?:https?:\/\/|mailto:)/i.test(url) ? url : undefined);

/** Images become links to their address, each step's checkbox learns which line it is on, and ticket codes and issue numbers become links. */
function prepare(refs?: Refs) {
  return (tree: Node) => {
    const visit = (node: Node, inLink: boolean, line?: number) => {
      if (node.tagName === "li") line = node.position?.start.line;
      if (node.tagName === "input" && node.properties) node.properties.dataLine = line;
      const isPlain = inLink || node.tagName === "a" || node.tagName === "code" || node.tagName === "pre";
      node.children = node.children?.flatMap((child): Node | Node[] => {
        if (refs && !isPlain && child.type === "text" && child.value) {
          return linkRefs(child.value, refs).map((part): Node => {
            const words: Node = { type: "text", value: part.text };
            // Not an `href`, which only takes full addresses. What someone writes cannot set this one.
            return "href" in part ? { type: "element", tagName: "a", properties: { dataRef: part.href }, children: [words] } : words;
          });
        }
        if (child.tagName !== "img") {
          visit(child, inLink || node.tagName === "a", line);
          return child;
        }
        const src = String(child.properties?.src ?? "");
        const words: Node = { type: "text", value: String(child.properties?.alt || src) };
        // A linked image is already a link; one cannot go inside another.
        return inLink || node.tagName === "a" ? words : { type: "element", tagName: "a", properties: { href: src }, children: [words] };
      });
    };
    visit(tree, false);
  };
}

type Ticking = { names: Map<number, string>; onTick?: (line: number, done: boolean) => void };
const Steps = createContext<Ticking>({ names: new Map() });

function Step({ node, checked }: ComponentProps<"input"> & ExtraProps) {
  const { names, onTick } = useContext(Steps);
  const line = Number(node?.properties.dataLine);
  return (
    <input
      type="checkbox"
      checked={!!checked}
      disabled={!onTick}
      aria-label={names.get(line) || "Step"}
      onChange={onTick && ((event) => onTick(line, event.target.checked))}
    />
  );
}

function Anchor({ node, href, title, children }: ComponentProps<"a"> & ExtraProps) {
  const ref = node?.properties.dataRef;
  if (typeof ref === "string") return ref.startsWith("/") ? <Link href={ref}>{children}</Link> : <a href={ref} target="_blank" rel="noopener noreferrer">{children}</a>;
  return href ? <a href={href} title={title} target="_blank" rel="noopener noreferrer">{children}</a> : <span>{children}</span>;
}

// Made once. A new component on each drawing would replace every checkbox, also between pressing the mouse on it and letting go.
const COMPONENTS: Components = { a: Anchor, input: Step };

/** The text drawn, or null when it is nested too deeply to read. Called rather than drawn as a component, to catch what it throws. */
function read(source: string, refs?: Refs): ReactNode {
  if (isTooNested(source)) return null;
  try {
    return Markdown({ remarkPlugins: [remarkGfm], rehypePlugins: [[prepare, refs]], urlTransform: safeUrl, components: COMPONENTS, children: source });
  } catch {
    return null;
  }
}

/** `onTick` gets the step's line as `listSteps` reports it; without it the checkboxes are disabled. */
export function MarkdownPreview({ source, onTick, refs }: { source: string; onTick?: Ticking["onTick"]; /** Without them, codes and numbers stay text. */ refs?: Refs }): ReactNode {
  const names = new Map(listSteps(source).map((step) => [step.line, step.text]));
  return (
    <div className="tk-md">
      <Steps value={{ names, onTick }}>
        {read(source, refs) ?? <p className="tk-plain">{source}</p>}
      </Steps>
    </div>
  );
}
