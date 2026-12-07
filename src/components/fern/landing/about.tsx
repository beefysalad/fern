import Link from "next/link";
import { Icon, type IconName } from "../icon";
import { Rv } from "./reveal";
import { AboutNav } from "./site-nav";
import { SiteFooter } from "./site-footer";

const DOES: [IconName, string, string][] = [
  ["sun", "A Today view", "What is due, planned and worth doing, on one page, in the order you will actually do it."],
  ["tasks", "Tasks and reminders", "Capture a thought in a sentence. Fern sorts it into overdue, today and upcoming."],
  ["cal", "A calendar", "Two-way sync with Google Calendar, with events next to your tasks, so you can see if the day really fits."],
  ["flame", "Habits", "Daily, weekday or weekly habits, with amounts and streaks that stay out of your way."],
  ["money", "Money", "Bills and subscriptions in the order they hit, so a due date never sneaks up on you."],
  ["doc", "Pages", "Notes, plans and longer writing in nested pages, with headings, to-dos and tables. Pin the ones you want on Today."],
];

const FAQ: [string, string][] = [
  ["What is Fern?", "Fern is a calm life dashboard in your browser. It pulls tasks, reminders, your calendar, habits and money into a single Today view."],
  ["Is Fern free?", "Yes. Fern is free to use. The person who builds it believes software should be free, and that is the whole idea."],
  ["Do I need an account?", "Yes. You sign up with your email and a password, or with Google. It takes a few seconds, and your page is yours alone."],
  ["Is my data private?", "Your account lives in a Postgres database and every account is kept separate from every other. Nobody else sees your page."],
  ["Does it connect to Google Calendar?", "Google Calendar, yes: connect it in Settings and events sync both ways. Gmail is not connected."],
  ["Can I use it on my phone?", "Yes. Fern works in any modern browser, including on a phone. There is no separate app yet."],
  ["Who makes Fern?", "One software engineer, as a side project. You can read more at the bottom of this page."],
];

export function AboutPage() {
  return (
    <div id="aboutPage">
      <AboutNav />

      <section className="sec about-top">
        <div className="wrap">
          <Rv className="eyebrow" always>About Fern</Rv>
          <Rv as="h1" always>What is Fern?</Rv>
          <Rv as="p" className="sub" always>
            Fern is one calm page for your whole day. It brings your tasks, calendar, habits and money into a single Today view, so nothing slips and nothing needs a tab of its own.
          </Rv>
        </div>
      </section>

      <section className="sec about-sec" id="what">
        <div className="wrap">
          <Rv className="eyebrow">What Fern does</Rv>
          <Rv as="h2">Everything for today, in one place.</Rv>
          <div className="does-grid">
            {DOES.map(([icon, title, text]) => (
              <Rv className="acard does" key={title}>
                <span className="does-ic">
                  <Icon n={icon} />
                </span>
                <h3>{title}</h3>
                <p>{text}</p>
              </Rv>
            ))}
          </div>
        </div>
      </section>

      <section className="sec about-sec" id="why">
        <div className="wrap">
          <Rv className="eyebrow">Why Fern</Rv>
          <Rv as="h2">Life should not need six tabs.</Rv>
          <div className="why-grid">
            <Rv className="why-copy">
              <p>
                A to-do app, a calendar, a notes file, a banking app, a pile of unread email. Each one is fine alone, and together they make you the one holding it all in your head.
              </p>
              <p>
                Fern is the single page that holds it together, built to be quiet: no streak guilt, no notification storms, no dashboards that need their own dashboard.
              </p>
            </Rv>
            <Rv className="acard">
              <h3>
                <Icon n="spark" />
                Why the name
              </h3>
              <p className="why-name">
                A fern starts as a tight coil and opens slowly, one leaflet at a time, and each frond is made of smaller copies of itself. That is how a good day goes too: small pieces, unfurling in order. Ferns also grow happily in the shade and have been around for hundreds of millions of years. Quiet, steady and hard to knock over is exactly what we want from a tool you open every morning.
              </p>
            </Rv>
          </div>
        </div>
      </section>

      <section className="sec about-sec" id="faq">
        <div className="wrap faq-wrap">
          <Rv className="eyebrow">FAQ</Rv>
          <Rv as="h2">Questions, answered.</Rv>
          <Rv className="faq">
            {FAQ.map(([q, a]) => (
              <details className="faq-item" name="faq" key={q}>
                <summary>
                  {q}
                  <span className="faq-chev" aria-hidden="true">
                    <Icon n="chevr" />
                  </span>
                </summary>
                <p>{a}</p>
              </details>
            ))}
          </Rv>
        </div>
      </section>

      <section className="sec about-sec about-dev" id="developer">
        <div className="wrap">
          <Rv className="eyebrow">About the developer</Rv>
          <Rv as="h2">Hi, I&apos;m Patrick!</Rv>
          <Rv as="p" className="sub">Software should be free, and a little delightful.</Rv>
          <div className="about-grid">
            <Rv className="about-copy">
              <div className="about-id">
                <span className="about-av">
                  <Icon n="check" />
                </span>
                <span>
                  <b>Patrick</b>
                  <small>Software engineer · maker · tinkerer</small>
                </span>
              </div>
              <p>
                I&apos;m a software engineer who believes <b>software should be free</b>. Free to use, free to poke at, free of the nagging feeling that you are the product. That belief is why I love building cool things that make someone&apos;s ordinary Tuesday a bit lighter.
              </p>
              <p>
                Fern is one of those things. I was tired of keeping my life in six tabs, so I built one calm page that holds it together. It is built the way I like to work: small steps, honest defaults, and a lot of sketching before any code.
              </p>
              <p>
                Most of what I make starts as a tiny annoyance. A reminder that never fired, a bill I almost missed. If a small tool can fix it, I want to build it and give it away.
              </p>
              <div className="about-quote">The best software gets out of the way and quietly gives you your evening back.</div>
            </Rv>
            <div className="about-side">
              <Rv className="acard">
                <h3>
                  <Icon n="clock" />
                  Currently
                </h3>
                <ul className="now-list">
                  <li>
                    <span className="k">Building</span>
                    <span>
                      <b>Fern</b> and a few other side projects such as <b>Kaze</b> and <b>Shima</b>
                    </span>
                  </li>
                  <li>
                    <span className="k">Reading</span>
                    <span>About AI and how it can improve my day to day</span>
                  </li>
                  <li>
                    <span className="k">Trying</span>
                    <span>To do better every day</span>
                  </li>
                </ul>
              </Rv>
              <Rv className="acard">
                <h3>
                  <Icon n="pulse" />
                  A short timeline
                </h3>
                <ul className="atl">
                  <li>
                    <span className="y">As a kid</span>
                    <b>Loved playing games</b>, and played a lot of them.
                  </li>
                  <li>
                    <span className="y">Growing up</span>Got curious how games were built, and how the code behind applications actually works.
                  </li>
                  <li>
                    <span className="y">Then</span>
                    <b>Built my own computers</b> and took a computer engineering degree.
                  </li>
                  <li>
                    <span className="y">Along the way</span>Fell in love with coding.
                  </li>
                  <li>
                    <span className="y">Now</span>Here, building software and giving it away.
                  </li>
                </ul>
              </Rv>
              <Rv className="acard">
                <h3>
                  <Icon n="code" />
                  How I work
                </h3>
                <p style={{ color: "var(--text-2)", fontSize: 14.5, marginBottom: 12 }}>
                  Paper sketch first, prototype second, polish last. I keep a notes file open all day and ship small things often.
                </p>
                <div className="tools">
                  <span>A plain text editor</span>
                  <span>The terminal</span>
                  <span>Geist, obviously</span>
                  <span>Graph paper</span>
                  <span>Strong tea</span>
                </div>
              </Rv>
            </div>
          </div>
        </div>
      </section>

      <section className="cta" style={{ background: "none", borderTop: "1px solid var(--line)" }}>
        <h2 style={{ fontSize: "clamp(28px,4.5vw,48px)", marginBottom: 24 }}>Want to see what it built?</h2>
        <Link className="btn btn-a" href="/auth">
          Get started <Icon n="arrow" />
        </Link>
      </section>
      <p style={{ textAlign: "center", fontSize: 13, color: "var(--text-3)", padding: "0 20px 24px" }}>
        <a href="https://www.themoviedb.org" target="_blank" rel="noopener noreferrer" style={{ color: "inherit", textDecoration: "underline" }}>
          Movie and series data from TMDB
        </a>
      </p>
      <SiteFooter />
    </div>
  );
}
