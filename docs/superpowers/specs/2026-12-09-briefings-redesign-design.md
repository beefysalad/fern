# Briefings page redesign: design

Approved mockup (phone, clickable, plus desktop): https://claude.ai/artifact/26sFB7YLCfujy4toVjZv4T

## Why
The page was a wall: a purple "New briefing" panel with five copy rows pushed everything down, items carried two heavy buttons each, and handled items stayed struck through in place. It was desktop-first and cramped on a phone.

## Goals
- Mobile first. Phone is one column with 44px touch targets; desktop is the same parts in two columns.
- Calm: the page opens on the briefings, not on instructions for Claude.

## Non-goals
- No server, schema or MCP change. No change to the Today card (already redesigned). The Flow history page and the onboarding steps get their own mockups later.

## Design
- **Header:** title with a small Beta pill, a primary "New" button, one line of subtitle, a full-width All/Daily/Weekly segmented control.
- **New briefing:** a modal bottom sheet (centered dialog on desktop), closed by default. Tabs Daily / Weekly / Schedule, each with one prompt, one Copy button and a short hint. The "nobody reads it first" warning shows on the Schedule tab only. It also says Fern keeps briefings 30 days. The empty state shows the same content inline.
- **List:** today's briefings are cards (kind, time written, title, two-line summary, "n items need you"); older ones are slim rows (title, count). Count = open "needs" items that are neither handled nor added as tasks.
- **Detail:** back button on phone; title, kind chip, "Written by Claude · time"; summary. Needs-you items have a left circle to mark handled, text with source and age, and a right "+" to add a task (a green check once added). Handled or tasked items fade and sink to the bottom, no strikethrough. A dot marks top-priority open items. Waiting on others and Done are collapsed folds. Footer: Save as a page, Delete, and the existing "Fern cannot check it" note.

## Decisions I made
- Folds use native `<details>` (accessible, no state). The sheet is a portal with `useModal` (focus trap, restores focus), like the Flow dialogs.
- Tasked items are not markable as handled (the old UI hid Handled after adding a task).
