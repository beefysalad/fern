"use client";

import { useSyncExternalStore } from "react";
import { BlockNoteSchema, defaultBlockSpecs } from "@blocknote/core";
import { BlockNoteView } from "@blocknote/mantine";
import { getDefaultReactSlashMenuItems, SuggestionMenuController, useCreateBlockNote } from "@blocknote/react";
import "@blocknote/mantine/style.css";
import { dropMarksOnCode, type PageBlock } from "@/lib/fern/page-doc";
import { linkifyDoc } from "@/lib/fern/page-links";
import { curTheme } from "../store";

// Only the blocks a page may hold. Images, video, audio and files are left out until uploads exist.
const { image: _image, video: _video, audio: _audio, file: _file, ...blockSpecs } = defaultBlockSpecs;
void _image; void _video; void _audio; void _file;
const schema = BlockNoteSchema.create({ blockSpecs });

function subscribe(cb: () => void) {
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  const mq = matchMedia("(prefers-color-scheme: dark)");
  mq.addEventListener("change", cb);
  return () => { mo.disconnect(); mq.removeEventListener("change", cb); };
}

export default function PageEditor({ initial, editable, onDoc }: { initial: PageBlock[]; editable: boolean; onDoc: (doc: PageBlock[]) => void }) {
  const dark = useSyncExternalStore(subscribe, () => curTheme() === "dark", () => false);
  const editor = useCreateBlockNote({
    schema,
    // An empty list is not valid starting content, so a blank page starts from the editor's own empty line.
    // Addresses written as plain text open as links; they are saved as links with the next edit.
    initialContent: initial.length ? (linkifyDoc(dropMarksOnCode(initial)) as never) : undefined,
  });
  return (
    <BlockNoteView
      editor={editor}
      editable={editable}
      theme={dark ? "dark" : "light"}
      slashMenu={false}
      onChange={() => onDoc(JSON.parse(JSON.stringify(editor.document)) as PageBlock[])}
    >
      <SuggestionMenuController
        triggerCharacter="/"
        getItems={async (query) => {
          const q = query.toLowerCase();
          return getDefaultReactSlashMenuItems(editor)
            // Pages keep headings to three levels.
            .filter((item) => !/Heading [456]$/.test(item.title))
            .filter((item) => !q || item.title.toLowerCase().includes(q) || item.aliases?.some((a) => a.toLowerCase().includes(q)));
        }}
      />
    </BlockNoteView>
  );
}
