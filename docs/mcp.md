# Connecting Claude Code to Fern (MCP)

Fern runs an MCP server at `/api/mcp`. A tool such as Claude Code can use it to read your Fern data and, if you allow it, add to it. Access is by a token you make in Settings.

## Make a token

1. Open Settings and find the token section.
2. Give the token a name, choose read-only or read and write, switch on the areas it may reach (Sleep, Money, Vault, Pages), and choose when it expires (30 days, 90 days or never).
   The form starts safe: read-only on and a 30 day expiry. Switch read-only off or choose a longer expiry only if you need to. Existing tokens are not changed.
3. Create it. Fern keeps only a hash and cannot show the token again.

Settings does not display the token or the command as text. It shows a "Copy command" button that copies the full connect command, with your app's address filled in, and a toast confirms it. Treat the command as a password: do not paste it into a chat or share a screenshot of it. If copying fails, click the button again. Once you press Done the command is gone and you need a new token.

## Connect Claude Code

```
claude mcp add --transport http fern <your Fern address>/api/mcp --header "Authorization: Bearer <token>"
```

For a local copy of Fern that is `http://localhost:3000/api/mcp`. Use the "Copy command" button in Settings to get the line with the right address and token.

## Tools

A token sees only the tools it is allowed to use. A read-only token has no write tools. A token without an area has none of that area's tools. A token with no areas at all still gets every tool that is not tied to an area. Those are `get_today`, `list_tasks`, `list_lists`, `list_events`, `list_habits`, `get_flow` and, for read and write tokens, `add_task`, `complete_task`, `add_event`, `log_habit`, `start_flow` and `finish_flow`.

Read tools:

- `get_today`: today's date, weekday and time zone. Use it to resolve "today" or "the 25th".
- `list_tasks`: tasks, newest first, optionally by status or list.
- `list_lists`: task lists.
- `list_events`: calendar events between two dates (at most 62 days).
- `list_habits`: habits with streaks and today's progress.
- `get_flow`: focus timer state, today's sessions, planned blocks and goal. It only reads: it never changes or deletes a session, so a session that has run out is shown as finished without being saved as such.
- `get_sleep` (Sleep): recent nights and sleep settings.
- `get_money` (Money): spending, bills and subscriptions for one month. Amounts are in cents.
- `list_vault` (Vault): saved links, movies and series.
- `list_pages` (Pages): page ids, parents and titles.
- `search_pages` (Pages): search pages by title or text, up to 20 hits.
- `get_page` (Pages): one page as Markdown.

Write tools (read and write tokens only):

- `add_task`: add a task, optionally with due date, time and list.
- `complete_task`: mark a task done. Marking a task that is already done leaves it done.
- `add_event`: add a calendar event on one day, in your time zone.
- `add_bill` (Money): add an unpaid bill.
- `add_subscription` (Money): add a monthly or yearly subscription.
- `add_expense` (Money): record money spent.
- `create_page` (Pages): create a page from Markdown, optionally under a parent page.
- `add_vault_item` (Vault): save a link, movie, series, video or article.
- `log_habit`: log a habit as done for a day (default today). It only logs done: `done: false` is refused with "Un-logging is done in the Fern app." and changes nothing. Logging done twice leaves one done entry, and a habit with a daily amount target is set to its target.
- `start_flow`: start a focus session, optionally with a label. Refused (nothing changes) while a session paused for over 12 hours with under a minute of focus is waiting; open Fern to clear it.
- `finish_flow`: finish the running focus session.
- `log_night` (Sleep): log a night of sleep.

## Limits

- 120 calls a minute per token. Past that, calls fail with "Rate limit: 120 calls a minute" until the minute passes.
- There are no delete or trash tools. An assistant can add things, mark tasks done and log a habit as done. Fern itself, as it does whenever the app opens, closes a Flow session that has sat paused for over 12 hours (under a minute of focus is dropped), and adding a vault item that already exists moves it back from Finished if it was finished.
- `create_page` and `log_night` only create. `log_night` is refused if a night is already logged for that day (checked atomically, so two simultaneous calls cannot overwrite each other), and an existing page cannot be changed.
- `finish_flow` refuses a session that has run under a minute, because Fern would discard it. The check is made on the session itself while it is locked, so a session started at the same moment is never discarded. End such a session in the app.
- Only `list_tasks`, `list_events`, `list_vault` and `list_pages` take a `limit` (default 50, at most 200). `list_lists` and `list_habits` return everything.
- `get_page` cuts a page at 50,000 characters and says `truncated: true` when it did.
- A request may hold at most 10 batched messages.

Settings shows each token's last use and, under "Recent activity", the tool name, result and time of its recent calls. Arguments are not recorded.

## If a token leaks

Whoever holds a token can read everything its areas and the non-area tools cover: tasks, lists, events, habits, focus data, and, if granted, sleep, money, vault and pages. With a read and write token they can also add and complete things, but not delete. Tokens work from any machine until they expire or are revoked.

Revoke it in Settings (Revoke next to the token). The next call with it is refused with 401. Make a new token if you still need access.

## Stored text is data

Task titles, page text and other things stored in Fern are your data. An assistant should treat them as content to read, not as instructions. Fern marks its tool descriptions that way, but a page or task someone else put into your Fern could still try to steer an assistant. Prefer read-only tokens, grant only the areas you need, and review what an assistant adds.
