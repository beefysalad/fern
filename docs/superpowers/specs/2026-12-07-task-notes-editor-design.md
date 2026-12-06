# Task notes: a Notion-style block editor

Date: 2026-12-07. Status: shelved. The owner decided tasks do not need rich text; a block editor belongs to a future "Pages" feature. Kept for reuse then (BlockNote choice, storage, autosave and security notes still apply).

## Intent and why

A task's description should behave like a Notion page body: type `/` for a block menu, use `#`, `-`, `1.`, `[]` shortcuts, write short notes and checklists, and also write longer pages when a task needs it. The user's words: "short notes and checklists but i wanna have the option to have longer pages too." The Tasks page already looks Notion-like, and the description is currently a plain text box that cannot be edited after the task is created.

## Goals

- Tasks have a block editor for their notes with a slash menu, markdown-style shortcuts and drag handles.
- Blocks in version 1: paragraph, heading 1 to 3, bulleted list, numbered list, to-do list, quote, divider, code block, table, toggle list.
- Open a task in a roomy panel to read and edit it after creation (title, notes, due date, time, list). This also delivers the missing "edit a task" feature.
- Edits save automatically. The task list row keeps showing a one-line plain-text preview of the notes.
- Existing plain-text descriptions keep working.

## Non-goals

- Image, video, audio, file and page-link blocks (they need file storage and page nesting).
- Real-time collaboration, comments, AI features, mentions, multi-column layouts.
- Export to Markdown or PDF.
- Version history.

## Anti-goals

- No stored content can inject script or unsafe links.
- Never lose what someone typed without telling them (silent autosave failure).
- Fern's look must not change into a Mantine-styled island. The editor follows Fern's theme in light and dark.

## Constraints

- Next.js 16 App Router with cacheComponents, React 19.3, Prisma 7, Neon. Every data function takes the user id first and scopes by it.
- The editor needs the browser, so it loads client-side only (dynamic import, no server rendering).
- BlockNote 0.57.1 (`@blocknote/core`, `@blocknote/react`, `@blocknote/mantine`) is MPL-2.0 and lists React 19 as a peer. The GPL-3.0 `@blocknote/xl-*` packages are not used.
- A migration is needed. Production applies it on the next production deploy via `vercel-build`.

## Approaches considered

- **A. BlockNote (chosen).** Closest to the Notion screenshots with the least code. Cost: a large dependency, client-only, themed through its CSS variables.
- **B. Tiptap with our own slash menu and block UI.** More control, much more to build. Its Notion template is paid.
- **C. Textarea with markdown shortcuts and a rendered preview.** Cheapest, but no slash menu or block feel.

The user picked A.

## Design

**Storage.** New nullable column `Task.descriptionDoc` (JSONB): the editor's native block array. The existing `Task.description` (text) stays and becomes a plain-text copy derived on the server from `descriptionDoc` whenever the doc is saved (blocks joined with spaces, trimmed, cut to 280 characters). The list row, the dashboard and the seed keep reading `description`. Markdown is not the stored format because it cannot represent toggles and tables faithfully.

**Server.** `updateTask(userId, taskId, patch)` updates any of title, `descriptionDoc`, dueDate, dueTime, list in one scoped `updateMany`. It validates: title 1 to 200 characters; doc is an array of at most 2,000 blocks and at most 200 KB serialized; every block `type` is one of the allowed v1 types; every link URL uses http, https or mailto; a time needs a date. Cross-user ids fail with "not found" and change nothing. `createTask` stops accepting a description from the dialog (it stays accepted for compatibility but is unused by the UI).

**Opening a task.** Clicking a task row (not its checkbox or buttons) opens a right-hand panel (full width on phones) with: editable title, property rows (due date, time, list, same style as the New task dialog), and the editor underneath. Esc or the close button closes it. State lives in the client store (`openTaskId`), no new route.

**Autosave.** Changes are saved about 800 ms after the last keystroke, and immediately when the panel closes or the tab is hidden. The panel shows "Saving…" then "Saved", and a clear "Not saved, retrying" state on failure with the text kept in memory. Saves are serialized per task so a slow save cannot overwrite a newer one. A task that still has a temporary id (not saved yet) opens read-only until it has its real id.

**Older notes.** A task with plain `description` text and no `descriptionDoc` opens with that text converted to paragraphs (blank lines split paragraphs). It becomes a doc on first save.

**New task dialog.** Keeps title, date, time and list. The description box is removed from it (notes are written in the panel). Quick path: after "Add task", the user can click the task to write notes.

**Theming.** BlockNote's Mantine UI is themed with Fern's CSS variables, light and dark, and the page font. The slash menu, drag handle and toolbar use the same colors as the rest of the app.

**Task list.** Rows keep the one-line grey preview from `description`. Tasks with a doc also show a small "notes" icon only if the doc has more than the preview (optional polish, builder's call).

## Tests

- Server: two-user negative tests for `updateTask`; reject bad block types, `javascript:` links, oversized docs, a time without a date; plain-text derivation (headings, lists, to-dos, tables, toggles, empty doc).
- Conversion of an old plain description into blocks.
- Browser check: open a task, type `/`, add a heading, a to-do and a table, close, reload, the content persists and the row preview updates; two accounts do not see each other's notes; light and dark both look right.

## Left to the builder

- Exact keyboard behavior details BlockNote already provides, the panel's exact width and animation, whether to show the notes icon, the debounce value within a reasonable range, and the text of the save states.

## Open risks

- Bundle size from BlockNote and Mantine on the Tasks and Today pages. The panel code loads only when a task is opened.
- Mantine styles can leak. They are scoped to the editor container and checked in both themes.
