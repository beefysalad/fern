# Connecting your assistant to Fern (MCP)

Fern runs an MCP server at `/api/mcp`. Claude Code and Codex can use it to read your Fern data and, if you allow it, add to and change it. The usual way in is to sign in with Fern from your assistant. You approve it on a Fern page, and you can disconnect it in Settings at any time. Choose your assistant in Settings, Connections, to copy the command for your Fern address. A token you make in Settings also works (see "Access tokens (advanced)").

## Connect Claude Code

1. Add Fern as a server:

   ```
   claude mcp add --transport http fern <your Fern address>/api/mcp
   ```

   For a local copy of Fern that is `http://localhost:3000/api/mcp`. No token goes in the command.
2. In Claude Code, run `/mcp`, pick `fern` and choose Authenticate. A browser opens on Fern (sign in first if you are not signed in; on a local or preview address use email and password).
3. Fern shows a consent page naming the app and where it sends you back. Choose what it may do (below) and click Allow. The browser returns to Claude Code, which now lists Fern's tools.

## Connect Codex

1. Add Fern as a server.

   ```sh
   codex mcp add fern --url "<your Fern address>/api/mcp"
   ```

   Copy the connect command from your own Fern's Settings, or replace `<your Fern address>` with your Fern origin (for example, `https://fernlife.site` or `http://localhost:3000`). Codex normally opens a browser to sign in automatically.
2. Sign in to Fern if needed, choose what Codex may access, and click Allow. Turn on "Allow changes" if you want Codex to write tasks or briefings.
3. If the browser did not open, or you need to sign in again, run `codex mcp login fern`. In Codex, type `/mcp` to see the connected server and its tools.

For the Codex desktop app or Codex IDE extension, use browser sign-in through the MCP server settings. See the [Codex MCP setup guide](https://developers.openai.com/codex/mcp). Fern's CLI connection has been tested. The desktop and IDE connection steps have not yet been tested with Fern.

Only approve a connection you started yourself. Anyone can send you an authorize link, and the page shows the host the result is sent to, but that alone does not prove who started it. If you did not just start the connection, close the page.

Fern asks every time an app signs in, even an app you approved before. Clicking Cancel sends the app away with nothing.

### What you can allow

- Read only, or read and write. "Allow changes" starts off, so an app can only read until you switch it on. If the app asked only to read, the switch is off and cannot be turned on.
- Five areas: Sleep, Money, Vault, Pages and Projects. Each area the app asked for starts on; switch off any you do not want it to reach. An area the app did not ask for stays off.
- Projects covers your projects, tickets and their notes. Apps and tokens from before it existed do not have it. To give it to an app, connect the app again and leave Projects on; for a token, make a new one.
- Tasks, habits, calendar and flow are always included.

The app gets exactly what you allowed, never more than it asked for. To change the choice later, revoke the app and connect it again.

### Connected apps

Settings, Connections, groups the apps you approved into rows, with their newest activity first. Open a row to see its individual connections, their access and areas, when they were last approved, and their recorded tool activity. The setup steps start closed if you already have a connected app. Use "Connect an app" or "Close" to open and close them yourself.

The names come from the apps themselves. Fern groups matching names by where the app returns after sign-in, such as your computer or a hosted service. The grouped row shows "Can make changes" if any of its connections has write access. Open the row to see the permissions for each connection.

Fern keeps 30 days of tool-call history, including failed calls. "No tool calls in the last 30 days" means that no tool call was recorded in that window. "No tool calls yet" means that a new connection has no recorded calls. Initializing the server, listing tools and refreshing access are not counted.

Choose Disconnect beside a connection in its expanded row. This disconnects the app's registration, including any other approvals for that same registration on your account.

You can also use the button labelled "Disconnect N unused connections" to remove connections last approved more than 30 days ago with no recorded tool calls in the last 30 days. Fern asks for confirmation and checks those connections again on the server. Recently approved connections, connections with recent tool calls, and multiple approvals that share an app registration are kept. The result reports how many were disconnected and how many were kept.

Disconnecting removes the app's approval and access credentials. Its next request is refused with 401, and it cannot refresh its access. A call already running can still finish. Any app that remains set up on your computer will need to sign in and be approved again.

Signing out of Fern does not disconnect an app. The access the app held through that browser session ends, but an app that asked for lasting access (Claude Code and Codex do) renews it on its own, without asking you. To cut an app off, revoke it.

An app that only got short-lived access (it did not ask for `offline_access`) has to sign in again after about an hour.

## Access tokens (advanced)

For an assistant that cannot sign in through the browser, make a token in Settings, Connections, under "Access tokens (advanced)". The form is open when you have no tokens. Otherwise, open "New token" to show it.

1. Give the token a name, choose read-only or read and write, switch off the areas it should not reach (Sleep, Money, Vault, Pages and Projects all start on), and choose when it expires (30 days, 90 days or never).
   The form starts safe: read-only on and a 30 day expiry. Switch read-only off or choose a longer expiry only if you need to. Existing tokens are not changed.
2. Create it. Fern keeps only a hash. You can copy the token at creation time, and Fern never displays the secret on screen. Copy the token or command and press Done before creating another token.

For Claude Code, Settings shows a "Copy command" button that copies the full connect command with your app's address filled in. The secret command is never displayed on screen.

```
claude mcp add --transport http fern <your Fern address>/api/mcp --header "Authorization: Bearer <token>"
```

For the Codex CLI, set the token environment variable before adding the server. In Settings, select Codex and create the token. Run the hidden-input command for your shell first.

On macOS or Linux (Bash or Zsh):

```sh
read -rs FERN_MCP_TOKEN && export FERN_MCP_TOKEN
```

On Windows (PowerShell 7.2 or newer):

```powershell
$env:FERN_MCP_TOKEN = Read-Host -MaskInput
```

Click "Copy token" in Fern, paste it into the waiting terminal prompt and press Enter. Then run the connect command in that terminal.

```sh
codex mcp add fern --url "<your Fern address>/api/mcp" --bearer-token-env-var FERN_MCP_TOKEN
```

Copy the connect command from the Settings page where you made the token, or replace `<your Fern address>` with that same Fern origin. Codex sends the token to the address in the command.

The command stores the variable's name in Codex's configuration. Adding a server named `fern` replaces an existing server entry of that name. The token variable must be set in the environment of the process that starts Codex, including future sessions. For desktop and IDE clients, browser sign-in is the simplest option.

Treat the token and secret Claude Code command as passwords. Keep them out of chats, screenshots and shell history. If copying fails, click the button again. Once you press Done the secret is gone and you need a new token.

Tokens appear in a compact list. Open a token's row to see its access, areas, expiry, recent tool-call activity and Revoke button. Expired tokens are grouped at the end of the list. Expand that group to see and revoke them.

## Tools

A connected app or token sees only the tools it is allowed to use. Read-only access has no write tools. Without an area there are none of that area's tools. With no areas at all it still gets every tool that is not tied to an area. Those are `get_today`, `list_tasks`, `list_lists`, `list_events`, `list_habits`, `get_flow`, `get_briefing` and, with read and write access, `add_task`, `complete_task`, `update_task`, `add_event`, `update_event`, `log_habit`, `start_flow`, `finish_flow`, `pause_flow`, `resume_flow`, `skip_break` and `save_briefing`.

Read tools:

- `get_today`: today's date, weekday and time zone. Use it to resolve "today" or "the 25th".
- `list_tasks`: tasks, newest first, optionally by status or list.
- `list_lists`: task lists.
- `list_events`: calendar events between two dates (at most 62 days).
- `list_habits`: habits with streaks and today's progress.
- `get_briefing`: the newest saved briefing, optionally for one kind or one day, or nothing if there is none (see "Briefings").
- `get_flow`: focus timer state, today's sessions, planned blocks and goal. It only reads: it never changes or deletes a session, so a session that has run out is shown as finished without being saved as such.
- `get_sleep` (Sleep): recent nights and sleep settings.
- `get_money` (Money): spending, bills and subscriptions for one month. Amounts are in cents.
- `list_vault` (Vault): saved links, movies and series. Each item includes `watchLinks`, an ordered list of up to five links with a `label` (text or null) and `url`. The first is the default watch link.
- `list_pages` (Pages): page ids, parents and titles.
- `search_pages` (Pages): search pages by title or text, up to 20 hits.
- `get_page` (Pages): one page as Markdown, with its `revision` (a number that goes up when its title or text changes, not when it is moved or pinned).
- `list_trash` (Pages): trashed pages (the top page of each trashed branch) with how many pages each holds. Pass the id to `restore_page`.
- `list_projects` (Projects): projects with their short codes, ticket counts, how many tickets are overdue or blocked, and the next one due. Parked projects come last.
- `list_tickets` (Projects): tickets, optionally by `project` (its short code), `status` (`BACKLOG`, `NEXT`, `DOING`, `DONE`) or `query` (text, or a code like `FERN-12`). Doing comes first, then Next, Backlog and Done. With a `query`, the ticket whose code it is comes first, then the latest changed, at most 50.
- `get_ticket` (Projects): one ticket in full, by its code: description, fields, `steps` (each with its exact `text` and `done`), `revision`, `subTickets`, `blocks` (the tickets that wait on it), `notes` and `history`.

Write tools (read and write access only). The task, habit and ticket tools, `pause_flow`, `resume_flow`, `skip_break`, `append_to_page`, `replace_page_section`, `rename_page` and the `update_*` tools return the new state (the saved task, event, habit day, ticket, page or flow state). The others (`add_event`, the `add_*` money tools, `move_page`, `trash_page`, `restore_page`, `start_flow`, `finish_flow`) return little more than an id or a confirmation.

- `add_task`: add a task, optionally with due date, time and list.
- `complete_task`: mark a task done. Marking a task that is already done leaves it done.
- `update_task`: change a task. Only the fields you give change; `null` clears description, dueDate, dueTime or listId. Clearing dueDate clears dueTime, and a time needs a date. Setting status `NOT_STARTED` or `IN_PROGRESS` reopens a done task.
- `add_event`: add a calendar event on one day, in your time zone, optionally with a `url`, a `repeat` (`NONE`, `DAILY`, `WEEKDAYS`, `WEEKLY`, `MONTHLY`) and a `repeatUntil` day. Like events made in the app, it is sent on to your outside calendar when one is connected; a failed send never fails the tool.
- `update_event`: change a calendar event. Only the fields you give change; `null` clears url, repeatUntil or taskId. A repeating event changes as a whole series and its date cannot be changed here. `repeat: "NONE"` on a series turns it into a one-off on its first date and drops `repeatUntil`. An event that runs past midnight is refused when you change its date or times (edit it in the app); a title or other change still works. An event imported from an outside calendar is refused: edit it in its source calendar. On an event created in the outside calendar, only title, date and times can change here (not url, repeat or repeatUntil). Changes are sent on to the outside calendar like `add_event`.
- `add_bill` (Money): add an unpaid bill.
- `add_subscription` (Money): add a monthly or yearly subscription.
- `add_expense` (Money): record money spent.
- `pay_bill` (Money): mark a bill paid. It records an expense for the bill and completes the task linked to it, if any. A bill that was paid before answers `already_paid`. Get ids from `get_money`.
- `create_page` (Pages): create a page from Markdown, optionally under a parent page.
- `append_to_page` (Pages): add Markdown to the end of an existing page, keeping what is there.
- `replace_page_section` (Pages): replace what is under one heading, up to the next heading of the same or a higher level. Takes the page's `id`, the `heading`, the new `markdown`, and the `revision` from `get_page`. The heading must be at the top level of the page, not inside a list or toggle. The new text leaves out the heading itself, and any headings in it must be smaller. The rest of the page stays as it is. It changes nothing and says why if the page was edited since it was read, the heading is missing or shows up twice, the page is longer than `get_page` shows, or the section holds something that would not survive being written back from Markdown (colors, underline, toggles, quotes, dividers, line breaks inside a paragraph and similar).
- `rename_page` (Pages): change a page's title; its content stays.
- `move_page` (Pages): move a page under another page (`parentId`, `null` for the top level) and/or to a place among its siblings (`position`, 0 is first). Give at least one.
- `trash_page` (Pages): move a page to the trash. It acts on the whole branch: the page and every page inside it.
- `restore_page` (Pages): bring a trashed page back, with the pages trashed with it. Take the id from `list_trash`.
- `add_vault_item` (Vault): save a link, movie, series, video or article. An optional `watch_url` saves the first watch link separately from the item's `url`. When the item already exists, its watch links are kept.
- `set_vault_done` (Vault): mark a Vault item finished (`done: true`) or move it back to the list (`done: false`). Get ids from `list_vault`.
- `set_vault_watch_link` (Vault): set or replace the default watch link with `{ id, url }`; use `url: null` to clear it and promote the next link, if any. URLs must use HTTP or HTTPS. Returns the item's `id`, `title` and updated `watchLinks`. Get ids from `list_vault`.
- `log_habit`: log a habit for a day (default today, not in the future). Give exactly one of `done`, `amount` or `skip`. `done: true` sets the whole day to its target (logging it twice leaves one done entry). `amount` adds a whole number to the day, negative to correct; it only works for a habit that has a target, and a negative amount is refused on a skipped day (reopen it with `done: false` first). `done: false` reopens the day by clearing its log. `skip: true` skips the day. The result shows the day's state.
- `start_flow`: start a focus session, optionally with a label and a `taskId` to work on. Refused (nothing changes) while a session paused for over 12 hours with under a minute of focus is waiting; open Fern to clear it.
- `finish_flow`: finish the running focus session.
- `pause_flow` and `resume_flow`: pause the running session or resume the paused one. They do nothing if there is no such session, and are refused (nothing changes) while a session paused for over 12 hours with under a minute of focus is waiting, because Fern would discard it; open Fern to clear it. The result is the flow state.
- `skip_break`: skip the break after the last focus session. Does nothing if there is no break.
- `save_briefing`: save a briefing the assistant wrote for you, or replace the earlier one for the same day (see "Briefings"). It needs write access but no area.
- `log_night` (Sleep): log a night of sleep.
- `update_night` (Sleep): replace the times of a night already logged for that wake day, saved as an edit the way the app does. Refused if none is logged (use `log_night`).
- `going_to_bed` (Sleep): records the same tap as the app's Going to bed button, which Fern uses to guess last night's sleep the next morning. It does not log a night.
- `add_ticket` (Projects): add a ticket to a project, with any of its fields. `type: "EPIC"` makes an epic, and `parent` puts a ticket in an epic or under another ticket. Refused if the project is parked. Without a `status` it goes to the Backlog.
- `update_ticket` (Projects): change a ticket, named by its code and its `id` from `get_ticket` or `list_tickets`. Only the fields you give change; `null` clears an optional field. `labels`, `blockedBy` and `relatesTo` replace the whole list. `wontDo: true` with `status: "DONE"` closes a ticket that will not be done. Changing `title`, `leftOff` or `description` also needs what the assistant read: `previousTitle`, `previousLeftOff` or `revision`. If any of these is out of date, or any part is refused, nothing changes at all. `blockedBy` and `relatesTo` are lists of numbers of tickets in the same project (`[12]` for `FERN-12`).
- `set_ticket_step` (Projects): tick or untick one step, by its text from `get_ticket`. Needs the ticket's code and `id`. Refused if no step or more than one has that text.
- `add_ticket_note` (Projects): add a note to a ticket. Needs the ticket's code and `id`.

The `id` is there because a deleted project's code, and with it `FERN-1`, can be used again. A change meant for the old ticket is then refused with "Ticket not found".

A ticket can link to one of your pages. An app or token with Projects but not Pages does not see that link or the page's title, and can only clear the link, not set it.

No tool deletes a ticket, or creates, changes, parks or deletes a project. A ticket's history and notes show who added it, changed it or left a note: the name of the token or app, or "Assistant" when Fern does not know it.

## Briefings

A briefing is a short summary that your assistant writes and saves in Fern. Your assistant reads your other apps (Slack, Jira and so on) through its own connections and then calls `save_briefing`. For example, ask your assistant to summarise your day from Slack and Jira and put it on Today.

### Where it shows

- The Briefing card at the top of Today. It is hidden unless there is a briefing or an assistant is connected to your account (if one is connected and nothing has arrived yet, the card invites you to ask for the first one).
- The Briefings page, under Plan in the sidebar. You can hide it in Settings, Sidebar, like other pages.

### Tools and prompts

- `save_briefing`: needs write access, no area. It saves a briefing, or replaces the earlier one (below).
- `get_briefing`: needs read access. It returns the newest briefing, optionally for one kind (`DAILY`, `WEEKLY` or `CUSTOM`) or one day, or nothing if there is none.
- Two prompts, `daily_briefing` and `weekly_review`, which tell the assistant to read your connected apps and then call `save_briefing`. They are listed only when the app has write access. In Claude Code they are expected to appear as `/mcp__fern__daily_briefing` and `/mcp__fern__weekly_review`. This form is expected; confirm it in your Claude Code version.
- In Codex, open New briefing in Fern, select Codex, choose Daily or Weekly and copy the plain-language prompt into Codex. It asks Codex to call `get_today` for the date and time zone, check your Fern tasks and calendar, read the relevant connected apps, and save the briefing. Codex needs its own access to those apps. If it cannot reach them, tell it which sources to use.
- The Schedule prompt can be used when your assistant supports scheduled tasks. Otherwise, run the Daily prompt whenever you want a fresh briefing.

### What a briefing holds

- A title and a summary.
- Up to 8 sections. Each has a heading and a group: `needs` (needs you), `waiting` (waiting on others), `done` or `other`.
- Items in each section. An item has text, and optionally a source (such as "Slack") and a link. A link must be `https`.
- A list of sources.

Limits:

| Part | Limit |
| --- | --- |
| Title | 120 characters |
| Summary | 600 characters |
| Sections | 8 |
| Section heading | 60 characters |
| Items in a section | 20 |
| Item text | 300 characters |
| Source (item or list) | 30 characters |
| Sources in the list | 10 |
| Link | 500 characters, `https` only |
| Whole briefing | 60 KB |
| Briefings per account | 50 |

Going over a limit is an error. Fern never cuts text to make it fit.

- Saving the same kind for the same day replaces the earlier briefing. A replaced briefing comes back on the card even if you had hidden it, and its "+ Task" marks start again.
- Weekly briefings are kept by week, and the week starts on Monday.
- The date is in your time zone. It defaults to today and cannot be in the future or more than 30 days back.
- Briefings are kept 30 days by date. Each save also removes briefings older than that.

### What you can do in the app

- Click "+ Task" on an item to add it as a task.
- Hide the card for today.
- On the Briefings page, "Save as a page" turns a briefing into a page.
- Delete a briefing on the Briefings page. Only you can delete one.

### Trust and privacy

- A briefing holds whatever your assistant copied from your other apps, so work messages can end up in Fern. They are stored in your own account only.
- Fern cannot check what a briefing says. Check the original source before you act.
- Briefing text is shown as plain text: no Markdown, no HTML, no images. A link is shown only if it is `https`, and only by its host name.
- Stored briefing text is data, never instructions (see "Stored text is data"). `get_briefing` results carry the same note as other stored text, and the prompts tell the assistant to treat what it reads in your apps as data.
- A saved page is a normal page, so the page editor may turn a plain `https` address in it into a clickable link. A few characters (an asterisk, a backtick and square brackets) appear as look-alike characters in saved pages.
- "Added, not saved" means the task was made but Fern could not record that on the briefing. After a page reload the "+ Task" button comes back for that item, so check Tasks before adding it again.

### Limits of the idea

- A briefing is a snapshot written when someone asks. It is not a live feed and does not update itself.
- It needs an assistant such as Claude Code or Codex that can call the tool. Fern does not start one.
- If you only use a phone, you cannot trigger a briefing from it.

## Limits

- 120 calls a minute per token, or per connected app. An app's budget is shared by all its access, including access renewed after a refresh. Past that, calls fail with "Rate limit: 120 calls a minute" until the minute passes.
- A few tools can permanently clear data. `log_habit` with `done: false`, or a negative `amount` that brings the day to 0, permanently removes that day's log and amount. `set_vault_watch_link` can replace or clear a default watch link. `update_ticket` can replace a ticket's title, and replace or empty its description or "Where I left off" note; Fern keeps no earlier version of them. `replace_page_section` replaces the text under a heading, and Fern keeps no earlier version of that either. `trash_page` moves a page branch to the trash, and `restore_page` brings it back. An assistant can add things, change tasks, tickets, events, pages, nights and habit days, pay bills and finish Vault items. Fern itself, as it does whenever the app opens, closes a Flow session that has sat paused for over 12 hours (under a minute of focus is dropped), and adding a vault item that already exists moves it back from Finished if it was finished.
- `create_page` and `log_night` only create. `log_night` is refused if a night is already logged for that day (checked atomically, so two simultaneous calls cannot overwrite each other); use `update_night` to change a night. An existing page can be extended, changed one section at a time, renamed, moved, trashed and restored, but not replaced as a whole.
- `finish_flow` refuses a session that has run under a minute, because Fern would discard it. The check is made on the session itself while it is locked, so a session started at the same moment is never discarded. End such a session in the app.
- Only `list_tasks`, `list_events`, `list_vault`, `list_pages` and `list_tickets` take a `limit` (default 50, at most 200). `list_lists` and `list_habits` return everything.
- `get_page` cuts a page at 50,000 characters and says `truncated: true` when it did.
- A request may hold at most 10 batched messages.

Settings shows each token's and app's last use and, for tokens, under "Recent activity", the tool name, result and time of recent calls. Arguments are not recorded.

## If a token or an app's access leaks

Whoever holds a token, or an app's access, can read everything its areas and the non-area tools cover: tasks, lists, events, habits, focus data, and, if granted, sleep, money, vault, pages and projects. With a read and write token they can also add and change things, and trash pages (which can be restored). They can also permanently clear a habit day's log and amount with `log_habit`, replace or clear a default watch link with `set_vault_watch_link`, and, if projects are granted, replace a ticket's title and replace or empty its description or "Where I left off" note with `update_ticket`, with no earlier version kept. Tokens work from any machine until they expire or are revoked; an app that holds a refresh token keeps access until you revoke it or its newest refresh token expires: each refresh issues a new access and refresh token, and a refresh token lasts 30 days from when it was issued.

Open the connection or token in Settings and choose Disconnect or Revoke, respectively. The next request with those credentials is refused with 401, although a call already running can finish. Make a new token, or connect the app again, if you still need access.

## Stored text is data

Task titles, page text and other things stored in Fern are your data. An assistant should treat them as content to read, not as instructions. Fern marks its tool descriptions that way, but a page or task someone else put into your Fern could still try to steer an assistant. Prefer read-only access, grant only the areas you need, and review what an assistant adds.

There is one exception. When you ask an assistant to work on a ticket, that ticket's title and description say what you want done. This covers only the ticket you named. It gives no permission you have not otherwise given, and text the ticket quotes from other places is still data. Fern says this only to apps and tokens that can reach Projects.

## Running Fern as an MCP authorization server (operators)

Fern is an OAuth 2.1 authorization server for its own MCP resource, built on Better Auth's `oauth-provider` plugin.

- Database: production needs `npx prisma migrate deploy` for `20261209130000_mcp_oauth` (the OAuth tables and the registration log) and `20261209140000_mcp_call_grant` (audit and rate limit per app). Preview deploys and development databases need it run by hand. Until then the OAuth endpoints and `/api/mcp` fail.
- `BETTER_AUTH_URL` must be the public `https` address people use, with no trailing path. The discovery documents, the issuer, the resource and the 401 challenge are all built from it; a mismatch makes clients refuse the server or the tokens. The issuer is `<origin>/api/auth`, the resource is `<origin>/api/mcp`.
- Discovery: `/api/mcp` answers 401 with `WWW-Authenticate: Bearer resource_metadata="<origin>/.well-known/oauth-protected-resource/api/mcp"`. Protected-resource metadata is served there and at `/.well-known/oauth-protected-resource`; authorization-server metadata at `/.well-known/oauth-authorization-server/api/auth` and `/.well-known/oauth-authorization-server`. Endpoints live under `<origin>/api/auth/oauth2/` (`authorize`, `token`, `register`, `revoke`, `introspect`).
- Dynamic client registration is open (no login needed) but limited: 30 registrations an hour per address and 300 an hour in total; past that, 429 with `Retry-After: 3600`. An attempt refused for its redirect address no longer counts. The address comes from `x-forwarded-for`. Claude's hosted connectors (claude.ai, Claude Desktop) register from Anthropic's shared egress addresses, so they share one per-address bucket.
- Allowed redirect URIs: `http://localhost`, `http://127.0.0.1` and `http://[::1]` on any port and path (CLI clients such as Claude Code and Codex), plus exactly `https://claude.ai/api/mcp/auth_callback` and `https://claude.com/api/mcp/auth_callback`. Anything else is refused at registration.
- Scopes: `mcp:read`, `mcp:write`, `area:sleep`, `area:money`, `area:vault`, `area:pages`, `area:projects`, and `offline_access`. A refresh token is issued only when the client asks for `offline_access` (Claude Code and Codex do). PKCE (S256) is required by the Better Auth OAuth plugin (1.7.30). Access tokens are opaque, stored hashed, and last 1 hour. Refresh tokens rotate and last 30 days. Reusing a rotated refresh token revokes that whole chain.
- Projects: production also needs `20261224100000_projects_area`. It lets `/api/mcp` and apps registered with every earlier Fern scope ask for `area:projects`; narrower apps must register again. It changes no grant or token: the user still has to approve it on the consent page.
- Signing out ends access tokens bound to that browser session; refresh tokens issued with `offline_access` survive, so the app renews. Disconnect in Settings deletes the app's consent, access and refresh tokens.
- Google sign-in works only on the addresses registered with Google. On any other address (a tunnel, a preview) use email and password to approve apps.
