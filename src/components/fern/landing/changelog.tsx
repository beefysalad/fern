import Link from "next/link";
import { Rv } from "./reveal";
import { AboutNav } from "./site-nav";
import { SiteFooter } from "./site-footer";

type Entry = { date: string; title: string; points: string[]; version?: string };

const LOG: Entry[] = [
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
