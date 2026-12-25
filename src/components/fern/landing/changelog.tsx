import Link from "next/link";
import { Rv } from "./reveal";
import { AboutNav } from "./site-nav";
import { SiteFooter } from "./site-footer";

type Entry = { date: string; title: string; points: string[]; version?: string };

const LOG: Entry[] = [
  {
    date: "December 26, 2026",
    title: "A new welcome, and bills that repeat",
    points: [
      "Signing up now happens inside your Virtual Home. You choose your character, set your wake time and walk through the rooms. On a phone it is four short steps, without the home.",
      "Signed up on a phone? The first time you open Virtual Home on a computer, it asks you to choose your character.",
      "Bills can repeat every month or every year. When you mark one paid, the next one is added with the same reminders.",
      "If the amount changes each time, turn on Amount changes. Fern asks what you paid, and the next bill starts from that.",
      "Press the name of a bill or subscription to edit it, reminders included. You can undo after you pay, skip, edit or remove one.",
      "Paid bills are kept in a Paid list, where you can mark one unpaid. Bills more than two months away show too.",
    ],
  },
  {
    date: "December 25, 2026",
    title: "Things you earn in Virtual Home",
    points: [
      "Keep a habit for 30 days in a row and a cup goes on the shelf in the gym. It stays, also when the streak ends.",
      "Everything you finish in your Vault becomes a book on a shelf in the library.",
      "Finish an epic and its picture goes up in the office.",
      "It counts what you already did. Press a shelf or a picture to see what it is for.",
    ],
  },
  {
    date: "December 25, 2026",
    title: "Your Virtual Home reacts to your day",
    points: [
      "A clock at the top left shows the time. Morning, day, sunset and night follow it, and the lamps come on after dark.",
      "Keep your habits and the plants bloom. Miss a lot of them and they dry out, but they never die.",
      "The office whiteboard shows today's tasks and tickets, and a purple note when a ticket is in Doing.",
      "An envelope lies on the hallway table when a bill is due within 3 days, or late.",
      "Press any of them to see more. Names and amounts only show on the card you open.",
      "Fixed: coming back from another page could leave the home small, in the corner.",
    ],
  },
  {
    date: "December 25, 2026",
    title: "Cleaner project logos in dark mode",
    points: [
      "Project logos no longer show a thin white rim around their corners on project cards or in the sidebar.",
      "Your existing logos get the fix automatically. No need to upload them again.",
    ],
  },
  {
    date: "December 25, 2026",
    title: "A brighter Virtual Home, with a pet",
    points: [
      "Your home has lighter floors, softer colors, and grass and trees outside.",
      "A cat lives there now. It wanders between the rooms, naps on the rugs, and comes to see you now and then.",
      "Prefer a dog, or no pet? Press Your character, then Change how you look, and pick one under Pet.",
      "Press your pet for a heart. When you go to bed, it sleeps next to you.",
    ],
  },
  {
    date: "December 25, 2026",
    title: "See what you are listening to in Virtual Home",
    points: [
      "Connect Spotify at the music deck. When you play something, a small note floats over your character in any room.",
      "Press your character, or Your character below the room, to see the song, the artist and the cover. Press the song to open it in Spotify.",
      "Fern only sees what is playing. It cannot play or change anything, does not save what you listen to, and shows it only to you.",
      "Changing how your character looks is on the same card now.",
      "Spotify limits this to a few people for now. For everyone else, the music deck still opens Spotify in a new tab.",
    ],
  },
  {
    date: "December 25, 2026",
    title: "A bigger Virtual Home, and fixes",
    points: [
      "The room fills the page now, so you see more of your home.",
      "On Today, Due soon and Pages moved under Focus, so there is no empty space on the left.",
      "Using the bed again late at night never replaces the bedtime you already noted.",
      "Ending or discarding a Flow session never touches a newer one you started on another device.",
      "Today and Virtual Home still work when your browser blocks storage. They only forget where your character stood.",
    ],
  },
  {
    date: "December 25, 2026",
    title: "Fewer buttons in Virtual Home",
    points: [
      "The rooms are one row now, with the room you are in marked. Next to it are only the things you can use in that room.",
      "The tip about W, A, S and D stays on screen.",
      "The hallway has no label or button any more. You still walk through it.",
    ],
  },
  {
    date: "December 25, 2026",
    title: "Your Virtual Home on Today",
    points: [
      "Today now has a small window into the room your character is in. Press it to go there.",
      "It says what you are doing in general, such as Watching or In Flow, and never which film, article or ticket.",
      "Don't want it? Hide it with the X. You can bring it back in Settings, under Workspace.",
      "Like Virtual Home itself, it is for computers only.",
    ],
  },
  {
    date: "December 25, 2026",
    title: "Choose your character",
    points: [
      "Press Your character in Virtual Home to change its body, skin, hair, clothes and glasses, and their colors.",
      "You see every change on your character right away. Nothing is kept until you press Save.",
      "Your look is saved to your account, so it is the same on every computer.",
    ],
  },
  {
    date: "December 25, 2026",
    title: "Claude and Codex have desks in your Virtual Home",
    points: [
      "Assistants you connected to Fern now live in the office. They sit at their desk when they used Fern in the last 5 minutes, and walk around when they did not.",
      "Click one, or use its desk, to see when it last used Fern. It never shows what it did.",
      "Any other assistant gets a desk too, if one of the two is free.",
      "No assistant connected? The desks are empty, with a link to connect one.",
    ],
  },
  {
    date: "December 25, 2026",
    title: "Your character follows you",
    points: [
      "Start Flow or press Going to bed anywhere in Fern, and your character in Virtual Home walks to the PC or the bed. It does the same when an assistant does it for you.",
      "The last thing you did wins, and your own keys always do: walk away and it stays where you put it.",
      "Reload or come back later in the same browser, and your character is where you left it, still watching or reading if it was.",
      "It gets up when the session ends, at noon, or when you log your night.",
      "What happens on another device shows after about a minute for Flow, and up to 5 minutes for bedtime.",
      "The dev room is now called the office.",
    ],
  },
  {
    date: "December 25, 2026",
    title: "Watch, read, listen and move in Virtual Home",
    points: [
      "Use the TV to pick a movie, series or video from your Vault, or the reading chair to pick an article. Your character sits down with it, and the card has the link that opens it.",
      "Picking something changes nothing in your Vault. For a series, press Start watching to mark it there.",
      "The music deck opens Spotify in a new tab. Fern does not know what you play, and saves nothing.",
      "The treadmill shows today's habits. Mark them done or add an amount right there.",
      "Your character stops when you press I'm done, start a Flow session or go to bed, or after 4 hours.",
    ],
  },
  {
    date: "December 25, 2026",
    title: "Virtual Home has six rooms and a new look",
    points: [
      "There is a music room, a lounge, a library and a gym to walk around now, and a hallway that joins all the rooms.",
      "The bedroom and the dev room are redrawn, with new furniture, wooden floors, wallpaper and rugs.",
      "Every room has its own button under the picture, so you can walk there without the keys.",
      "Go to bed and the lamp goes out, and it turns to night outside the window.",
      "Your PC is now the middle desk. Its screen lights up while you work.",
      "Only the bed and the PC do something so far. The other rooms are just for walking around.",
    ],
  },
  {
    date: "December 25, 2026",
    title: "Use the bed and the PC in Virtual Home",
    points: [
      "Walk up to the bed or the PC and press E, click it, or use its button under the rooms. A small card opens, and nothing is saved until you choose something on it.",
      "On the bed, press Going to bed: Fern notes the time and your character falls asleep. From 6 AM to 6 PM it is only a nap, and nothing is saved.",
      "On the PC, pick a ticket you have in Doing to start a Flow session, or see the time left and end the one that is running. You can walk around while it runs.",
      "Pressed Going to bed too early? It now has an Undo, everywhere in Fern.",
    ],
  },
  {
    date: "December 25, 2026",
    title: "Walk around your Virtual Home",
    points: [
      "Virtual Home is a new page under Today: a small pixel-art home with a bedroom and a dev room, and a character you walk around.",
      "Use W, A, S and D or the arrow keys, click where you want to go, or press a Go to button.",
      "It works on computers only, in the browser and the desktop app. You won't see it on your phone.",
      "This is the first part: the furniture does not do anything yet.",
      "Don't want it? Switch it off in Settings, under Workspace.",
      "Pressing Going to bed on a reminder now works while Projects or Briefings is open. Before, it opened the Sleep page instead.",
    ],
  },
  {
    date: "December 25, 2026",
    title: "Give your projects a logo",
    points: [
      "Add a logo when you create or edit a project. It shows on the Projects page, at the top of the project, and beside it in the sidebar if you pinned it.",
      "Use a PNG, JPG or WebP of up to 10 MB. The whole picture is kept, so nothing is cut off.",
      "Only you can see your logos. Projects without one still show their first letter.",
    ],
  },
  {
    date: "December 25, 2026",
    title: "A shorter sidebar",
    points: [
      "The sidebar now shows only the projects you pin. Nothing is pinned at first: open a project card's menu on the Projects page and choose Pin to sidebar.",
      "Your lists moved to the top of the Tasks page, where they filter both the list and the board. Settings decides which ones you see there.",
      "On a computer, press your name to find Settings and Sign out. On a phone they are still under More.",
      "Numbers stay beside Today, All tasks and Habits only.",
      "On a ticket, notes from Claude and Codex show their logo, each note has its own box, and the history is a quieter list around them.",
    ],
  },
  {
    date: "December 25, 2026",
    title: "Claude and Codex can edit part of a page",
    points: [
      "Ask a connected assistant to update one section of a page, such as the plan in your project notes. It replaces what is under that heading and leaves the rest of the page alone.",
      "If you changed the page after the assistant read it, nothing is replaced, so your edit is safe.",
      "Sections with colors, underline, toggles, quotes or dividers are left as they are, because an assistant could not put those back.",
      "It needs a connection that may make changes and use Pages. There is no undo for a replaced section.",
    ],
  },
  {
    date: "December 25, 2026",
    title: "Bring your GitHub issues to Fern",
    points: [
      "Connect GitHub in Settings, under Connections, or press Import from GitHub on the Projects page. You pick which repositories Fern may read, and it cannot change anything there.",
      "Choose up to 100 issues at a time and set their status, type, priority and labels before importing. They go into a project you have or a new one.",
      "Comments come along as notes with their author and date. Comments by bots are left out.",
      "Issues that are already in the project are marked and never added twice. Undo import removes the new tickets, but keeps any you have changed since.",
      "Importing is one way: later changes on GitHub do not reach the ticket. In the desktop app, connecting happens in your browser.",
      "Take your work out too: copy a ticket as Markdown, or download a whole project as one file. The desktop app copies the project instead.",
    ],
  },
  {
    date: "December 25, 2026",
    title: "A ticket table and a timeline",
    points: [
      "A project's List is now a table. Press a cell to change it there: status, priority, type, size, epic, labels or due date. The pencil renames a ticket.",
      "Tick several tickets, or hold Shift to take a whole range, and change or delete up to 200 at once. One Undo puts them all back.",
      "Sort by any column, and group by status, epic, priority or type. The browser remembers both for each project.",
      "Timeline shows epics and their tickets over time, with a line for today. Late work is red, and a ticket with one date is a mark on that day.",
      "A narrow window shows fewer columns. On a phone the table keeps the type, title, status and due date.",
      "In every date picker, the arrow keys now move between days.",
    ],
  },
  {
    date: "December 25, 2026",
    title: "A new board and Projects page",
    points: [
      "Each project card shows what is in progress, where you left off, how many tickets are overdue or blocked, and when something last changed. Below them is everything due in the next two weeks.",
      "Board cards show the epic, labels, due date, blockers, steps, sub-tickets, pull request and notes. Pick what they show under Card fields.",
      "Filter by type, priority, label or epic, and group the board by epic, priority or type. Dragging a card into another group changes that field too. Each project remembers your choices in this browser.",
      "Quick view opens a ticket beside the board, so you can read it and change its fields without leaving. It is not on phones.",
      "Add a ticket right in a column. Start with \"bug:\", \"feature:\", \"idea:\" or \"chore:\" to pick its type.",
      "New keys on a project's board: / searches, C adds a ticket, Space opens quick view and M opens a card's menu. On a phone, use that menu to move cards.",
    ],
  },
  {
    date: "December 25, 2026",
    title: "Richer tickets",
    points: [
      "Group tickets under an epic, or split a ticket into sub-tickets. Both show how much is done.",
      "New fields: start date, an Urgent priority and a link to a GitHub issue. A ticket can be blocked by several others and related to more. Close one you will not do as Won't do.",
      "The ticket page is redesigned. Every field is in one panel and changes in place, with where you left off at the top. On a new ticket, Create another keeps the fields for the next one.",
      "Write notes on a ticket, and change or delete them later. A history shows what changed and whether you or your assistant did it.",
      "In descriptions and notes, codes like FERN-12 become links. So do issue numbers like #185, when a ticket links to that issue or the project has a GitHub repository.",
      "Claude and Codex can read and set the new fields too.",
    ],
  },
  {
    date: "December 24, 2026",
    title: "Hand a ticket to Claude or Codex",
    points: [
      "Claude and Codex can now work on your tickets: add them to a project you have made, change them, tick off steps and leave notes in the ticket's activity. Adding or changing anything only works if you let them make changes.",
      "Open a ticket, press Copy “Work on FERN-12” (with your ticket's code) and paste it to your assistant.",
      "Apps you connected before cannot see your projects yet. Connect them again, or make a new token, with Projects allowed.",
      "They cannot delete tickets, or make, park or delete projects.",
      "A ticket's linked Fern page is only shown to them, or set by them, if Pages is allowed too.",
    ],
  },
  {
    date: "December 24, 2026",
    title: "Tickets on Today and in Ctrl K",
    points: [
      "Turn on Show on Today and a ticket appears on Today. One with a due date appears by itself when that day comes.",
      "Check it off there, or press Done in the evening wrap-up, to finish it. Undo is there for a few seconds.",
      "Press Ctrl K and type \"fern bug: undo gets stuck\" (a project's name or short code, then bug, feature, idea or chore and a colon) to add a ticket to its Backlog.",
      "Type a ticket's code, like FERN-12, to open it. You can also find tickets and projects there by name.",
      "Tickets from parked projects stay off Today and out of Ctrl K.",
    ],
  },
  {
    date: "December 24, 2026",
    title: "Projects and tickets",
    points: [
      "Projects is a new page for the things you are building. Give a project a name and a short code, and its tickets are numbered like FERN-1, FERN-2.",
      "Write a ticket in Markdown with steps to tick off, and note where you left off. Add only what you need: priority, due date, size, labels, a GitHub PR, a Fern page and more.",
      "Move tickets through Backlog, Next, Doing and Done by dragging, with the arrow buttons or with the keyboard. There is a list view, type filters and search.",
      "Park a project to set it aside. A deleted ticket has Undo for a few seconds; deleting a project removes it and its tickets for good.",
      "Unsaved ticket text is kept in your browser and offered back, and a new ticket you have not created yet stays as a draft.",
      "Projects are just for you. There is no sharing or assigning.",
    ],
  },
  {
    date: "December 21, 2026",
    title: "Quick add understands what you type",
    points: [
      "Press Ctrl K and type something like \"call mom tomorrow 6pm\". Fern picks out the day and time, shows you what it understood, and saves it when you press Enter.",
      "Give it a start and end, like \"dentist fri 2-3pm\", and it becomes a calendar event. With just a time it is a task, and the event is one arrow key down.",
      "Add #work, #personal, #health or #home to choose the list.",
      "Changed your mind? Undo is there for a few seconds after you add something. Ctrl+Z works too.",
      "For more choices, pick Open the full form. What you typed is already filled in.",
    ],
  },
  {
    date: "December 20, 2026",
    title: "Use Codex with Fern",
    points: [
      "Codex can now connect to Fern, next to Claude Code. In Settings, under Connections, pick Claude Code or Codex and copy the command shown. Fern remembers your pick in that browser.",
      "In the Codex command line, run the command and approve the connection in your browser. You choose read only or read and write, and which areas it can reach. Changes are off until you allow them.",
      "The last step of setup and New briefing on the Briefings page have the same picker. For Codex, New briefing gives you a full prompt in plain words to paste in.",
      "Briefings now say \"your assistant\" instead of naming Claude.",
      "Connected apps are now one row per app. Open a row to see each connection, and disconnect the unused ones together. Claude and Codex show their own logos.",
    ],
  },
  {
    date: "December 19, 2026",
    title: "Vault: open it where you watch it",
    points: [
      "Add up to five watch links to any Vault item, the page on the site where you actually watch it, each with an optional name. The card opens the first one, and the edit window lets you manage them.",
      "A series you are watching that has a watch link shows Resume, with your place when you have set one. Series you are watching come first when the list is sorted by newest or oldest.",
      "Episode links change as you go: tap Change link on the card and paste the new address. After you tap Next episode, Fern offers to update your link right away.",
      "Paste an IMDb title link into the Vault and Fern saves the matching movie or series, with its poster, year and length when they are available. If it cannot find a match, the link is saved as before.",
      "Delete something by mistake and Undo brings its watch links back too.",
      "Claude can add a watch link when it saves something, and set or clear an item's first link.",
    ],
  },
  {
    date: "December 19, 2026",
    title: "Fern for desktop, and a steadier Google Calendar",
    points: [
      "Fern now has an optional desktop app for Mac and Windows: the same Fern in its own window, away from your browser tabs. Get it from the Download page, or the new button on the home page. Mac needs macOS 14 or later.",
      "The app is not signed with a paid Apple or Microsoft certificate, so your computer asks you to confirm the first time you open it. The Download page walks you through it.",
      "Google sign-in and connecting Google Calendar happen in your browser, then bring you back to the app.",
      "Calendar: connecting Google returns you to the Connections tab, and Fern only says connected once the first sync has worked.",
      "Calendar: reconnecting no longer treats every event as edited and pushes an old copy over a newer change in Google.",
      "Events imported from Google show their link and repeat as locked, because only the title and times go back to Google.",
      "Editing an overnight event keeps its real length (renaming 23:30 to 01:00 no longer shortens it to midnight), and editing an event no longer unlinks its task.",
      "Quick find starts a Flow session even when Flow is already open, and Rename works on the page you are already on.",
      "\"Send it again\" on the confirmation email now keeps where you were headed, such as approving Claude.",
    ],
  },
  {
    date: "December 16, 2026",
    title: "A calmer Today, a new logo, and changes that show at once",
    points: [
      "Today is redesigned. Your day is one full-width 24-hour strip (Flow sessions, events and a line for now), with tasks and habits as rows beneath it, and two columns on wide screens. No more tall empty column.",
      "A new Fern logo, a frond, across the app, the install icons, the emails and the tour video.",
      "Ticking a habit, paying a bill, adding an expense, pinning or trashing a page and starting Flow now show up immediately, then settle with the server. If a save fails, the screen goes back to what Fern really holds.",
      "Fern refreshes when a new day starts and when you come back to the tab.",
      "Claude: a Markdown table you give it becomes a real table on a page and reads back as a table.",
      "Pages cannot be embedded in other sites any more, and the home and sign-in pages load less code.",
    ],
  },
  {
    date: "December 15, 2026",
    title: "A sleeker Flow timer",
    points: [
      "The focus timer has rolling digits, presets that slide, and a start button that morphs. All of it respects reduced motion.",
      "Passwords: you can now cancel a reset.",
    ],
  },
  {
    date: "December 14, 2026",
    title: "Passwords",
    points: [
      "A private place to save passwords and copy them back: add a name and a password, find it by search, copy it with a tap. Common services show their logo.",
      "Everything is locked in your browser with a master password before it leaves it, so Fern's server and database never see a name or password in readable form.",
      "A recovery key, shown once, covers a forgotten master password. If you lose both, nobody can get your passwords back, including me.",
      "Claude cannot see or change anything in Passwords.",
    ],
  },
  {
    date: "December 12, 2026",
    title: "Vault: search, favourites and a pick for you",
    points: [
      "Search your saved titles, sites and notes, sort by newest, oldest or shortest, and filter to favourites.",
      "Press Enter to save the highlighted result, with the arrow keys to move it. A title you type by hand asks for its type first.",
      "Pick something for me chooses from your current type and time filters, with Try another.",
      "Add a note on why you saved something, mark favourites, and track series by season and episode while you watch.",
      "Items with no length get an Add length button, and article times are shown as estimates.",
    ],
  },
  {
    date: "December 11, 2026",
    title: "Pages that save when you say so, and a menu for phones",
    points: [
      "Press Ctrl+S or Cmd+S to save the open page right now.",
      "Bold code no longer crashes the editor, and signing out never throws away page text that has not saved without telling you.",
      "On phones the header has a menu, so every public page is reachable.",
      "Claude can page through all your pages, not just the first ones.",
    ],
  },
  {
    date: "December 10, 2026",
    title: "About, Developer and Reviews",
    points: [
      "The About page is split into About Fern, Developer and Reviews, with a bit of motion as you scroll.",
      "A like button for Fern in the closing banner, one like per visitor.",
    ],
  },
  {
    date: "December 10, 2026",
    title: "Tell Claude what you did, and change things",
    points: [
      "Claude can now log part of a habit. \"I drank 1 liter of water\" adds a liter to today's total instead of filling the whole goal, and it can correct a count or reopen or skip a day.",
      "Tell Claude \"I'm going to bed\" and it records the same Going to bed tap as the button in Sleep. It can also fix a night you logged wrong.",
      "Claude can edit and reopen tasks, change events (including repeating ones), pay a bill, mark a Vault item finished, pause and resume your focus timer, and add to, rename, move, trash or restore a page.",
      "Claude still has no way to delete your tasks, events, money or pages for good. A page it removes goes to the trash and can be restored.",
      "What Claude changes now comes back with the new state, so a wrong call shows up at once, and apps that ask before risky actions will ask before these.",
      "Habits: names no longer wrap into a sliver or run under the streak on the two-column page. The week and the buttons sit on their own line when the card is narrow.",
    ],
  },
  {
    version: "0.2.0",
    date: "December 9, 2026",
    title: "Sleep, Claude, themes and a real welcome",
    points: [
      "Sleep: log your nights, see your sleep debt, and get a bedtime for tonight. A new Flow timer sits beside it.",
      "Connect Claude to Fern with a sign-in you approve. It can read your day, add tasks and log habits, and you can disconnect any time in Settings.",
      "Briefings: Claude reads your other apps, like Slack, and writes a short daily or weekly summary. Today shows the top few things, and the Briefings page has the rest.",
      "Colour themes for the inside of the app, and Settings split into tabs.",
      "A tour on each page the first time you open it, redesigned add dialogs, and Fern installs on your phone like an app.",
      "A better welcome: it asks your time zone, wake time and sleep goal, and starts you off with a few example tasks, two habits and a sample Netflix subscription. Connecting Claude is optional, at the end.",
    ],
  },
  {
    date: "December 8, 2026",
    title: "Vault, and a calmer Today",
    points: [
      "New Vault: save movies, series, videos and articles, by title search or by pasting a link.",
      "Filter Vault by the time you have, and undo marking something finished.",
      "Pages gained subpages, page icons in the tree, breadcrumbs and search.",
      "Today shows brand logos on Due soon, and empty cards shrink to small tiles.",
      "Signing up now links the Terms of Service and Privacy Policy.",
    ],
  },
  {
    date: "December 8, 2026",
    title: "Pages",
    points: [
      "Notes, plans and longer writing in nested pages, with headings, to-dos and tables.",
      "Pin pages to Today, and restore anything from the trash.",
    ],
  },
  {
    date: "December 7, 2026",
    title: "Reminders, reviews and account emails",
    points: [
      "In-app reminders with a bell, and a single timeline on Today.",
      "A public review page and a feedback card in Settings.",
      "Confirmation and password reset emails, with a clear screen when you sign in before confirming.",
      "Money and habits arrived, with bills in the order they hit and streaks.",
    ],
  },
];

const NEXT: [string, string][] = [
  ["Video length in Vault", "Read a YouTube video's length so the time filter covers videos too."],
  ["A Vault tile on Today", "Surface one thing that fits the evening."],
  ["Save from your phone", "Send a link to Vault from the share sheet."],
];

export function ChangelogPage() {
  return (
    <div id="aboutPage">
      <AboutNav current="changelog" />

      <section className="sec about-top">
        <div className="wrap">
          <Rv className="eyebrow" always>Changelog</Rv>
          <Rv as="h1" always>What is new in Fern.</Rv>
          <Rv as="p" className="sub" always>
            Fern is built by one person, in small steps. Here is what shipped, and what is being considered next.
          </Rv>
        </div>
      </section>

      <section className="sec about-sec">
        <div className="wrap cl-wrap">
          <Rv className="eyebrow">Shipped</Rv>
          <ol className="cl-list">
            {LOG.map((e) => (
              <li key={e.title}>
                <Rv className="cl-item">
                  <time className="mono">{e.version ? `${e.date} · v${e.version}` : e.date}</time>
                  <div>
                    <h2>{e.title}</h2>
                    <ul>
                      {e.points.map((p) => (
                        <li key={p}>{p}</li>
                      ))}
                    </ul>
                  </div>
                </Rv>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="sec about-sec" id="roadmap">
        <div className="wrap cl-wrap">
          <Rv className="eyebrow">Roadmap</Rv>
          <Rv as="h2">Being considered next.</Rv>
          <Rv as="p" className="sub">Ideas, not promises. Order and timing can change.</Rv>
          <div className="does-grid cl-next">
            {NEXT.map(([h, p]) => (
              <Rv className="acard does" key={h}>
                <h3>{h}</h3>
                <p>{p}</p>
              </Rv>
            ))}
          </div>
        </div>
      </section>

      <section className="cta" style={{ background: "none", borderTop: "1px solid var(--line)" }}>
        <h2>Have an idea for Fern?</h2>
        <Link className="btn btn-a" href="/review">
          Leave feedback
        </Link>
      </section>
      <SiteFooter />
    </div>
  );
}
