"use client";

import { projectAsMarkdown } from "@/app/actions/projects";
import { useFernDesktop } from "@/lib/fern/desktop";
import type { ProjectView } from "@/lib/fern/tickets";
import { orMessage } from "../../hooks/project-writes";
import { Icon } from "../../icon";
import { useFern } from "../../store";

/** Menu item: the project and its tickets as one Markdown file. The desktop window cannot save files, so there it is copied. */
export function ExportProject({ project }: { project: Pick<ProjectView, "id" | "key" | "name"> }) {
  const { toast } = useFern();
  const { present } = useFernDesktop();
  const read = async () => {
    const reply = await orMessage(projectAsMarkdown({ key: project.key, id: project.id }), { missing: "That project is no longer there", failed: "Could not export the project. Please try again." });
    if (!reply.ok) throw new Error(reply.message);
    return new Blob([reply.markdown], { type: present ? "text/plain" : "text/markdown" });
  };
  const run = async () => {
    // A copy has to start with the press itself, so it is given the text while that is still being read.
    let failure = "";
    const blob = read().catch((error: Error) => { failure = error.message; throw error; });
    try {
      if (present) {
        await navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })]);
        return toast(`${project.name} copied as Markdown`);
      }
      const url = URL.createObjectURL(await blob);
      const link = Object.assign(document.createElement("a"), { href: url, download: `${project.key}.md` });
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      blob.catch(() => {});
      toast(failure || "Could not export the project. Please try again.");
    }
  };
  return <button type="button" onClick={() => void run()}><Icon n="doc" />{present ? "Copy project as Markdown" : "Download as Markdown"}</button>;
}
