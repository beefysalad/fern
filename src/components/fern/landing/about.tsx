import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { Icon, type IconName } from "../icon";
import { LikeButton } from "./like-button";
import { Frond, Unfurl } from "./frond";
import { Rv } from "./reveal";
import { ScrollFx } from "./scroll-fx";
import { AboutNav } from "./site-nav";
import { SiteFooter } from "./site-footer";

const OLD_TABS = ["To-do app", "Calendar", "Notes file", "Banking app", "Habit tracker", "Unread email"];

/** icon, title, text, accent tint (--tc) */
const DOES: [IconName, string, string, string][] = [
  ["tasks", "Tasks and reminders", "Capture a thought in a sentence. Fern sorts it into overdue, today and upcoming.", "var(--neon-mint)"],
  ["cal", "A calendar", "Two-way sync with Google Calendar, with events next to your tasks, so you can see if the day really fits.", "var(--neon-cyan)"],
  ["flame", "Habits", "Daily, weekday or weekly habits, with amounts and streaks that stay out of your way.", "var(--neon-amber)"],
  ["money", "Money", "Bills and subscriptions in the order they hit, so a due date never sneaks up on you.", "var(--neon-pink)"],
];

const PROMISES: [string, string, string][] = [
  ["01", "No streak guilt", "Streaks are there if you want them. They never nag."],
  ["02", "No notification storms", "A reminder is a reminder, not a campaign."],
  ["03", "No dashboard that needs its own dashboard", "One Today view. Everything else is a click away."],
];

const FAQ: [string, string][] = [
  ["What is Fern?", "Fern is a calm life dashboard in your browser. It pulls tasks, reminders, your calendar, habits and money into a single Today view."],
  ["Is Fern free?", "Yes. Fern is free to use."],
  ["Do I need an account?", "Yes. You sign up with your email and a password, or with Google. It takes a few seconds, and your page is yours alone."],
  ["Is my data private?", "Your account lives in a Postgres database and every account is kept separate from every other. Nobody else sees your page."],
  ["Does it connect to Google Calendar?", "Google Calendar, yes: connect it in Settings and events sync both ways. Gmail is not connected."],
  ["Can I use it on my phone?", "Yes. Fern works in any modern browser, including on a phone. There is no separate app yet."],
  ["Who makes Fern?", "One software engineer, as a side project. You can meet them on the developer page."],
];

const at = (i: number): CSSProperties => ({ "--i": i }) as CSSProperties;

function Cell({ i = 0, className = "", children }: { i?: number; className?: string; children: ReactNode }) {
  return (
    <Rv className={`ab-cell ${className}`.trim()} style={at(i)}>
      {children}
    </Rv>
  );
}

function Feature({ icon, title, text, tc, children }: { icon: IconName; title: string; text: string; tc?: string; children?: ReactNode }) {
  return (
    <article className="ab-card" style={tc ? ({ "--tc": tc } as CSSProperties) : undefined}>
      <span className="ab-ic"><Icon n={icon} /></span>
      <h3>{title}</h3>
      <p>{text}</p>
      {children}
    </article>
  );
}

export function AboutPage() {
  return (
    <div id="aboutPage" className="ab">
      <ScrollFx />
      <AboutNav tabs />

      <section className="ab-hero">
        <div className="ab-in ab-cols">
          <div>
            <Rv className="ab-eye" always>About Fern</Rv>
            <Rv as="h1" always>One calm page for your whole day.</Rv>
            <Rv as="p" className="ab-lead" always>
              Fern brings your tasks, calendar, habits and money into a single Today view, so nothing slips and nothing needs a tab of its own.
            </Rv>
            <Rv className="ab-row" always>
              <Link className="btn btn-a ab-btn" href="/auth">Get started <Icon n="arrow" /></Link>
              <Link className="btn btn-s ab-btn" href="/developer">Meet the developer</Link>
            </Rv>
            <Rv as="p" className="ab-note" always>Free to use. Works in any modern browser, phone included.</Rv>
          </div>
          <div className="ab-art"><Frond /></div>
        </div>
      </section>

      <section className="ab-band" aria-label="Instead of six tabs">
        <div className="ab-in">
          <Rv className="ab-strip">
            <div className="ab-eye ab-eye-2">Instead of six tabs</div>
            <div className="ab-olds" data-parx="0.07">
              {OLD_TABS.map((t, i) => (
                <span key={t} className="ab-old" style={at(i)}>{t}</span>
              ))}
              <span className="ab-arrow" aria-hidden="true"><Icon n="arrow" /></span>
              <span className="ab-new">Fern</span>
            </div>
          </Rv>
        </div>
      </section>

      <section className="ab-s" id="what">
        <div className="ab-in">
          <Rv className="ab-eye">What Fern does</Rv>
          <Rv as="h2">Everything for today, in one place.</Rv>
          <div className="ab-bento">
            <Cell className="ab-w2">
              <Feature icon="sun" title="A Today view" text="What is due, planned and worth doing, on one page, in the order you will actually do it." tc="var(--accent)">
                <div className="ab-mini" aria-hidden="true">
                  <div className="ab-mini-k">Today</div>
                  <div className="ab-mini-r"><i />Call the dentist<b>Overdue</b></div>
                  <div className="ab-mini-r"><i />Draft the Friday update<b>10:00</b></div>
                  <div className="ab-mini-r"><i />Pay the electricity bill<b>Due Fri</b></div>
                  <div className="ab-mini-r done"><i><Icon n="check" /></i>Evening run</div>
                </div>
              </Feature>
            </Cell>
            {DOES.map(([icon, title, text, tc], i) => (
              <Cell key={title} i={i + 1}>
                <Feature icon={icon} title={title} text={text} tc={tc}>
                  {icon === "tasks" && (
                    <div className="ab-chips" aria-hidden="true"><span>Overdue</span><span>Today</span><span>Upcoming</span></div>
                  )}
                  {icon === "cal" && (
                    <div className="ab-days" aria-hidden="true">
                      {"MTWTFSS".split("").map((d, j) => (<span key={j} className={j === 3 ? "on" : undefined}>{d}</span>))}
                    </div>
                  )}
                  {icon === "flame" && (
                    <div className="ab-dots" aria-hidden="true">
                      {Array.from({ length: 7 }, (_, j) => (<span key={j} className={j < 5 ? "on" : undefined} style={at(j)} />))}
                    </div>
                  )}
                  {icon === "money" && (
                    <div className="ab-bills" aria-hidden="true">
                      <div><span>Rent</span><span>1st</span></div>
                      <div><span>Phone plan</span><span>9th</span></div>
                      <div><span>Streaming</span><span>14th</span></div>
                    </div>
                  )}
                </Feature>
              </Cell>
            ))}
            <Cell className="ab-w3" i={5}>
              <article className="ab-card ab-pages" style={{ "--tc": "var(--neon-cyan)" } as CSSProperties}>
                <div>
                  <span className="ab-ic"><Icon n="doc" /></span>
                  <h3>Pages</h3>
                  <p>Notes, plans and longer writing in nested pages, with headings, to-dos and tables. Pin the ones you want on Today.</p>
                </div>
                <div className="ab-tree" aria-hidden="true">
                  <div>Plans</div><div className="l1">Trips</div><div className="l2">Packing list</div><div className="l1">Reading</div><div>Notes</div>
                </div>
              </article>
            </Cell>
          </div>
        </div>
      </section>

      <section className="ab-s alt" id="why">
        <div className="ab-in ab-cols ab-top">
          <div>
            <Rv className="ab-eye">Why Fern</Rv>
            <Rv as="h2">Life should not need six tabs.</Rv>
            <Rv as="p" className="ab-p ab-gap">
              A to-do app, a calendar, a notes file, a banking app, a pile of unread email. Each one is fine alone, and together they make you the one holding it all in your head.
            </Rv>
            <Rv as="p" className="ab-p">Fern is the single page that holds it together, built to be quiet.</Rv>
          </div>
          <div className="ab-prom">
            {PROMISES.map(([n, t, d], i) => (
              <Rv className="ab-pr" key={n} style={at(i)}>
                <span>{n}</span>
                <div>
                  <h3>{t}</h3>
                  <p>{d}</p>
                </div>
              </Rv>
            ))}
          </div>
        </div>
      </section>

      <section className="ab-s" id="name">
        <div className="ab-in ab-cols">
          <div>
            <Rv className="ab-eye">Why the name</Rv>
            <Rv as="h2">Small pieces, unfurling in order.</Rv>
            <Rv as="p" className="ab-p ab-gap">
              A fern starts as a tight coil and opens slowly, one leaflet at a time. That is how a good day goes too. Ferns also grow happily in the shade and have been around for hundreds of millions of years.
            </Rv>
            <Rv as="p" className="ab-p">Quiet, steady and hard to knock over is exactly what we want from a tool you open every morning.</Rv>
          </div>
          <div className="ab-card ab-stages" data-par="0.03">
            <Unfurl
              Wrap={({ i, children }) => (
                <Rv className="ab-stage" style={at(i)} key={i}>
                  {children}
                </Rv>
              )}
            />
          </div>
        </div>
      </section>

      <section className="ab-s alt" id="faq">
        <div className="ab-in ab-faqgrid">
          <div>
            <Rv className="ab-eye">FAQ</Rv>
            <Rv as="h2">Questions, answered.</Rv>
            <Rv as="p" className="ab-p ab-gap">Short answers to the things people ask first.</Rv>
          </div>
          <Rv className="ab-faq">
            {FAQ.map(([q, a], i) => (
              <details className="ab-q" name="faq" key={q} open={i === 0}>
                <summary>
                  {q}
                  <span className="ab-chev" aria-hidden="true"><Icon n="chevr" /></span>
                </summary>
                <p>{a}</p>
              </details>
            ))}
          </Rv>
        </div>
      </section>

      <section className="ab-s">
        <div className="ab-in">
          <Rv className="ab-cta">
            <div className="ab-cta-bg" data-par="0.08" aria-hidden="true" />
            <h2>Give your day one page.</h2>
            <p>Free to use. Sign up with your email or Google and start with Today.</p>
            <div className="ab-row ab-center">
              <Link className="btn ab-btn ab-btn-w" href="/auth">Get started <Icon n="arrow" /></Link>
              <Link className="btn ab-btn ab-btn-g" href="/review">Read the reviews</Link>
            </div>
            <div className="ab-row ab-center ab-like-row"><LikeButton /></div>
          </Rv>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}
