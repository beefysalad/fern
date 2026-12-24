// A ticket's Markdown as it reads. Nothing in it may run, or make the browser ask another site for anything.
// Its own file, so the ticket page can load it with next/dynamic and the editing field stays light.
import type { ReactNode } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { listSteps } from "@/lib/fern/ticket-markdown";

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

/** `onTick` gets the step's line as `listSteps` reports it; without it the checkboxes are disabled. */
export function MarkdownPreview({ source, onTick }: { source: string; onTick?: (line: number, done: boolean) => void }): ReactNode {
  const names = new Map(listSteps(source).map((step) => [step.line, step.text]));
  return (
    <div className="tk-md">
      <Markdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[prepare]}
        urlTransform={safeUrl}
        components={{
          a: ({ href, title, children }) =>
            href ? <a href={href} title={title} target="_blank" rel="noopener noreferrer">{children}</a> : <span>{children}</span>,
          input: ({ node, checked }) => {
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
          },
        }}
      >
        {source}
      </Markdown>
    </div>
  );
}
