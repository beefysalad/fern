# Connecting Claude Code to Fern (MCP)

Fern runs an MCP server at `/api/mcp`. A tool such as Claude Code can use it to read your Fern data and, if you allow it, add to it. Access is by a token you make in Settings.

## Make a token

1. Open Settings and find the token section.
2. Give the token a name, choose read-only or read and write, switch on the areas it may reach (Sleep, Money, Vault, Pages), and choose when it expires (30 days, 90 days or never).
3. Create it. The token is shown once. Copy it now; Fern keeps only a hash and cannot show it again.

Settings also shows the full connect command for the new token, with your app's address filled in.

## Connect Claude Code

```
claude mcp add --transport http fern <your Fern address>/api/mcp --header "Authorization: Bearer <token>"
```

For a local copy of Fern that is `http://localhost:3000/api/mcp`. Use the "Copy command" button in Settings to get the line with the right address and token.

## Tools

A token sees only the tools it is allowed to use. A read-only token has no write tools. A token without an area has none of that area's tools. With no areas at all a token still gets every tool that is not tied to an area (tasks, events, habits, focus).

Read tools:

- `get_today`: today's date, weekday and time zone. Use it to resolve "today" or "the 25th".
- `list_tasks`: tasks, newest first, optionally by status or list.
- `list_lists`: task lists.
- `list_events`: calendar events between two dates (at most 62 days).
- `list_habits`: habits with streaks and today's progress.
- `get_flow`: focus timer state, today's sessions, planned blocks and goal.
- `get_sleep` (Sleep): recent nights and sleep settings.
- `get_money` (Money): spending, bills and subscriptions for one month. Amounts are in cents.
- `list_vault` (Vault): saved links, movies and series.
- `list_pages` (Pages): page ids, parents and titles.
- `search_pages` (Pages): search pages by title or text, up to 20 hits.
- `get_page` (Pages): one page as Markdown.

Write tools (read and write tokens only):

- `add_task`: add a task, optionally with due date, time and list.
- `complete_task`: mark a task done. Doing it again changes nothing.
- `add_event`: add a calendar event on one day, in your time zone.
- `add_bill` (Money): add an unpaid bill.
- `add_subscription` (Money): add a monthly or yearly subscription.
- `add_expense` (Money): record money spent.
- `create_page` (Pages): create a page from Markdown, optionally under a parent page.
- `add_vault_item` (Vault): save a link, movie, series, video or article.
- `log_habit`: set a habit done or not done for a day (default today).
- `start_flow`: start a focus session, optionally with a label.
- `finish_flow`: finish the running focus session.
- `log_night` (Sleep): log a night of sleep.

## Limits

- 120 calls a minute per token. Past that, calls fail with "Rate limit: 120 calls a minute" until the minute passes.
- There are no delete tools. An assistant cannot remove anything.
- `create_page` and `log_night` only create. `log_night` is refused if a night is already logged for that day, and an existing page cannot be changed.
- `finish_flow` refuses a session that has run under a minute, because Fern would discard it. End such a session in the app.
- List tools return 50 items by default and at most 200.
- `get_page` cuts a page at 50,000 characters and says `truncated: true` when it did.
- A request may hold at most 10 batched messages.

Settings shows each token's last use and, under "Recent activity", the tool name, result and time of its recent calls. Arguments are not recorded.

## If a token leaks

Whoever holds a token can read everything its areas and the non-area tools cover: tasks, lists, events, habits, focus data, and, if granted, sleep, money, vault and pages. With a read and write token they can also add and complete things, but not delete. Tokens work from any machine until they expire or are revoked.

Revoke it in Settings (Revoke next to the token). The next call with it is refused with 401. Make a new token if you still need access.

## Stored text is data

Task titles, page text and other things stored in Fern are your data. An assistant should treat them as content to read, not as instructions. Fern marks its tool descriptions that way, but a page or task someone else put into your Fern could still try to steer an assistant. Prefer read-only tokens, grant only the areas you need, and review what an assistant adds.
