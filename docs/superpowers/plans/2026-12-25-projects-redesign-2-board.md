# Projects redesign, phase 2: Projects page and board. Plan

**Spec:** `docs/superpowers/specs/2026-12-25-projects-redesign-design.md` (Screens: Projects, Board). Mockup: https://claude.ai/artifact/FN3dpjUcAW257WtU4UGYVV. Approved by the owner on 2026-12-25. Built inline, tests first. No database changes.

1. **Project numbers.** `listProjects` adds `next`, `backlog`, `overdue`, `blocked`, `nextDue`, `lastActivity`, `focus` (two in Doing, else Next), `due` (within two weeks, late ones too) and `today` in the account's time zone. No epics, no Won't do. Cards gain `noteCount`.
2. **Projects page.** Compact cards, search, sort, due list, parked rows with "Bring back".
3. **Board cards and header.** Every field of the mockup's card, and a Card fields menu.
4. **Filters.** Type, priority, label, epic. With grouping, card fields and view, kept per project in this browser.
5. **Swimlanes.** By epic, priority or type. A drop that changes column and field is one save (`moveTicket` takes `fields`) and one Undo. A sub-ticket is refused in another epic's lane.
6. **Quick view and adding in place.** Replaces the quick add line; `bug:` still picks the type.
7. **Keys and phone.** Arrows move, Space quick view, M menu, C new, `/` search. Never while typing.
8. **Finish.** Changelog, PR text, all checks, browser: light, dark, phone, keyboard.

**Stays:** order, neighbour, filtered-drop, failed-move and Undo rules with their tests; the List view until phase 3. **Not shown:** Timeline, Import.

**Review focus:** a half-saved lane drop; a filter naming a label or epic that is gone; keys firing while typing or in an open menu; a new ticket hidden by the filters; focus after a card is drawn anew.
