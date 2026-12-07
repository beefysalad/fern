import Link from "next/link";
import { Rv } from "./reveal";
import { AboutNav } from "./site-nav";
import { SiteFooter } from "./site-footer";

type Entry = { date: string; title: string; points: string[] };

const LOG: Entry[] = [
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
                  <time className="mono">{e.date}</time>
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
