// A ticket's Markdown as it reads. Nothing in it may run, or make the browser ask another site for anything.
// Its own file, so the ticket page can load it with next/dynamic and the editing field stays light.
import { createContext, useContext, type ComponentProps, type ReactNode } from "react";
import Markdown, { type Components, type ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";
import { isTooNested, listSteps } from "@/lib/fern/ticket-markdown";

type Node = {
  type: string; value?: string; tagName?: string; properties?: Record<string, unknown>; children?: Node[];
  position?: { start: { line: number } };
};

const safeUrl = (url: string) => (/^(?:https?:\/\/|mailto:)/i.test(url) ? url : undefined);

/** Images become links to their address, and each step's checkbox learns which line it is on. */
function prepare() {
  return (tree: Node) => {
    const visit = (node: Node, inLink: boolean, line?: number) => {
      if (node.tagName === "li") line = node.position?.start.line;
      if (node.tagName === "input" && node.properties) node.properties.dataLine = line;
      node.children = node.children?.map((child) => {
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

function Anchor({ href, title, children }: ComponentProps<"a">) {
  return href ? <a href={href} title={title} target="_blank" rel="noopener noreferrer">{children}</a> : <span>{children}</span>;
}

// Made once. A new component on each drawing would replace every checkbox, also between pressing the mouse on it and letting go.
const COMPONENTS: Components = { a: Anchor, input: Step };

/** The text drawn, or null when it is nested too deeply to read. Called rather than drawn as a component, to catch what it throws. */
function read(source: string): ReactNode {
  if (isTooNested(source)) return null;
  try {
    return Markdown({ remarkPlugins: [remarkGfm], rehypePlugins: [prepare], urlTransform: safeUrl, components: COMPONENTS, children: source });
  } catch {
    return null;
  }
}

/** `onTick` gets the step's line as `listSteps` reports it; without it the checkboxes are disabled. */
export function MarkdownPreview({ source, onTick }: { source: string; onTick?: Ticking["onTick"] }): ReactNode {
  const names = new Map(listSteps(source).map((step) => [step.line, step.text]));
  return (
    <div className="tk-md">
      <Steps value={{ names, onTick }}>
        {read(source) ?? <p className="tk-plain">{source}</p>}
      </Steps>
    </div>
  );
}
