import Link from "next/link";
import { Icon } from "../icon";
import { Rv } from "./reveal";
import { AboutNav } from "./site-nav";

export function AboutPage() {
  return (
    <div id="aboutPage">
      <AboutNav />
      <section className="sec about-top">
        <div className="wrap">
          <Rv className="eyebrow" always>About the developer</Rv>
          <Rv as="h1" always>Hi, I&apos;m Patrick!</Rv>
          <Rv as="p" className="sub" always>Software should be free, and a little delightful.</Rv>
          <div className="about-grid">
            <Rv className="about-copy" always>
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
                Fern is one of those things. I was tired of keeping my life in six tabs, so I built one calm page that holds it together. It is a prototype today, and it is built the way I like to work: small steps, honest defaults, and a lot of sketching before any code.
              </p>
              <p>
                Most of what I make starts as a tiny annoyance. A reminder that never fired, a bill I almost missed. If a small tool can fix it, I want to build it and give it away.
              </p>
              <div className="about-quote">The best software gets out of the way and quietly gives you your evening back.</div>
            </Rv>
            <div className="about-side">
              <Rv className="acard" always>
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
              <Rv className="acard" always>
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
              <Rv className="acard" always>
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
        <Link className="btn btn-a" href="/today">
          Open the demo <Icon n="arrow" />
        </Link>
      </section>
      <footer className="foot">
        <div>
          <span>Fern · prototype</span>
          <Link href="/">Back to site</Link>
          <span>Made by Patrick</span>
        </div>
      </footer>
    </div>
  );
}
