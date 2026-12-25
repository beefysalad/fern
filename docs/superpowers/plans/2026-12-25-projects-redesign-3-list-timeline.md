# Projects redesign, phase 3: list and timeline

**Goal:** Work through many tickets at once in a table, and see epics and tickets over time.

**Spec:** `docs/superpowers/specs/2026-12-25-projects-redesign-design.md` (List, Timeline). **Look:** the approved mockup.

**Approach:** One server function changes up to 200 tickets of a project, each with its own fields and place, in one transaction. Inline edits, bulk edits and Undo all use it. Sorting, grouping, selecting and the timeline's scale are plain functions with tests; the screens only draw them.

## Constraints

- No migration and no new dependency.
- A bulk change is all or nothing, at most 200 tickets, with one Undo. The number of queries does not grow with the number of tickets.
- Every query is scoped by `userId`. A ticket is named by id and number.
- Filters, search and what a browser remembers are shared with the board.
- Dates are never changed by dragging.

## Review focus

1. A ticket and its parent are both selected and get an epic: the sub-ticket stays under its parent.
2. One refused ticket (an epic given a parent, a start date after the due date): nothing changes, and the message names the ticket.
3. Undo of a bulk move: each ticket gets back its column, place, finish time, Won't do and Today setting.
4. Selected tickets that a filter then hides are not changed.
5. A date years away does not make the timeline endless.

## Tasks

- [ ] **1. Change many (server).** `src/server/ticket-bulk.ts`: `changeTickets(userId, key, changes)`, `deleteTickets(userId, key, tickets)`, `restoreTickets(userId, key, tickets)`. A change is `{ id, number, move?, patch? }`; `patch` holds type, priority, size, labels, due date, parent, color and Today. Checks run on the final state. History lines are the same as for one ticket. Cards get `updatedAt`. DB tests for the list above, another user's ticket, a missing ticket, 200 and 201 tickets.
- [ ] **2. Change many (browser).** `changeMany(tickets, make, message)` and `removeMany(tickets)` in `hooks/tickets.ts`: shown at once, put back when refused, one Undo. Tests with the existing fake server.
- [ ] **3. List rules.** `src/lib/fern/list-view.ts`: `sortTickets`, `listGroups`, `selectRange`, `bulkChange`. The remembered setup gains `listGroup` and `sort`, and older stored setups still load. Tests.
- [ ] **4. List screen.** A table with sortable headers, a menu on each cell, title editing in place, grouping, Shift to select a range, and the bulk bar. Done shows its latest 20 until asked. Narrow screens drop columns; a phone keeps title, status and due date.
- [ ] **5. Timeline rules.** `src/lib/fern/timeline.ts`: `timelineRange`, `timelineTicks`, `barOf`, `timelineRows`. Weeks up to half a year, months up to two years, quarters after that, and at most two years back and three ahead. Tests.
- [ ] **6. Timeline screen.** Epics as rows with their tickets as bars, a line for today, one mark for a single date, and "Set a due date" where there is none. It opens at today.
- [ ] **7. Finish.** Changelog, PR text, full suite, type check, lint, build, and a browser check in light, dark, at phone width and by keyboard only.
