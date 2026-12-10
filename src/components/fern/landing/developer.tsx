import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { Icon, type IconName } from "../icon";
import { Rv } from "./reveal";
import { ScrollFx } from "./scroll-fx";
import { AboutNav } from "./site-nav";
import { SiteFooter } from "./site-footer";

const SITE = "https://patr1ck.dev";

const FACTS: [string, string][] = [
  ["Role", "Software engineer"],
  ["Studied", "Computer engineering"],
  ["Believes", "Software should be free"],
  ["Fuel", "Strong coffee or a white Monster"],
];

const TIMELINE: [string, string, string][] = [
  ["As a kid", "Loved playing games", "and played a lot of them."],
  ["Growing up", "Got curious", "how games were built, and how the code behind applications actually works."],
  ["Then", "Built my own computers", "and took a computer engineering degree."],
  ["Along the way", "Fell in love", "with coding."],
  ["Now", "Here", "building software and giving it away."],
];

const STEPS: [string, string, string][] = [
  ["01", "Paper sketch first", "A lot of sketching before any code. Graph paper helps."],
  ["02", "Prototype second", "Small steps and honest defaults, shipped often."],
  ["03", "Polish last", "Only once the idea has earned it."],
];

const TOOLS = ["A plain text editor", "The terminal", "Geist, obviously", "Graph paper", "Strong coffee", "White Monster"];

const at = (i: number): CSSProperties => ({ "--i": i }) as CSSProperties;

function Now({ icon, k, i, children }: { icon: IconName; k: string; i: number; children: ReactNode }) {
  return (
    <Rv className="ab-cell" style={at(i)}>
      <article className="ab-card">
        <span className="ab-ic"><Icon n={icon} /></span>
        <div className="ab-k">{k}</div>
        {children}
      </article>
    </Rv>
  );
}

export function DeveloperPage() {
  return (
    <div id="aboutPage" className="ab">
      <ScrollFx />
      <AboutNav tabs current="developer" />

      <section className="ab-hero">
        <div className="ab-in ab-cols">
          <div>
            <Rv className="ab-eye" always>About the developer</Rv>
            <Rv as="h1" always>Hi, I&apos;m Patrick.</Rv>
            <Rv as="p" className="ab-tag-line" always>Software should be free, and a little delightful.</Rv>
            <Rv as="p" className="ab-lead" always>
              I build small tools that make an ordinary Tuesday a bit lighter, then I give them away. Fern is the biggest one so far.
            </Rv>
            <Rv className="ab-row" always>
              <a className="btn btn-p ab-btn" href={SITE} target="_blank" rel="noopener noreferrer">See my website <Icon n="arrow" /></a>
            </Rv>
          </div>
          <Rv className="ab-facts-wrap" always>
            <div className="ab-card ab-facts" data-par="0.04">
              {FACTS.map(([k, v]) => (
                <div key={k}>
                  <span>{k}</span>
                  <b>{v}</b>
                </div>
              ))}
              <div>
                <span>Website</span>
                <a href={SITE} target="_blank" rel="noopener noreferrer">patr1ck.dev</a>
              </div>
            </div>
          </Rv>
        </div>
      </section>

      <section className="ab-s alt">
        <div className="ab-in">
          <Rv className="ab-eye">Why I build</Rv>
          <div className="ab-cols ab-top">
            <Rv as="h2" className="ab-quote">&ldquo;The best software gets out of the way and quietly gives you your evening back.&rdquo;</Rv>
            <div className="ab-essay" data-par="0.03">
              <Rv as="p" className="ab-p">
                I&apos;m a software engineer who believes <b>software should be free</b>. Free to use, free to poke at, free of the nagging feeling that you are the product. That belief is why I love building cool things.
              </Rv>
              <Rv as="p" className="ab-p">
                I was tired of keeping my life in six tabs, so I built one calm page that holds it together. Most of what I make starts as a tiny annoyance: a reminder that never fired, a bill I almost missed.
              </Rv>
              <Rv as="p" className="ab-p">If a small tool can fix it, I want to build it and give it away.</Rv>
            </div>
          </div>
        </div>
      </section>

      <section className="ab-s">
        <div className="ab-in">
          <Rv className="ab-eye">A short timeline</Rv>
          <Rv as="h2">How I got here.</Rv>
          <ol className="ab-tl" data-prog>
            {TIMELINE.map(([when, b, rest], i) => (
              <li key={when} data-at={(i / TIMELINE.length + 0.04).toFixed(2)}>
                <span className="ab-tl-dot" aria-hidden="true" />
                <div className="ab-k">{when}</div>
                <p><b>{b}</b> {rest}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="ab-s alt">
        <div className="ab-in">
          <Rv className="ab-eye">On my desk</Rv>
          <Rv as="h2">What I am up to.</Rv>
          <div className="ab-now">
            <Now icon="code" k="Currently building" i={0}>
              <div className="ab-pj"><span className="on">Fern</span><span>Kaze</span><span>Shima</span></div>
              <p>Fern, plus a few other side projects.</p>
            </Now>
            <Now icon="book" k="Currently reading" i={1}>
              <h3>About AI</h3>
              <p>And how it can improve my day to day.</p>
            </Now>
            <Now icon="spark" k="Currently trying" i={2}>
              <h3>To do better</h3>
              <p>Every day, a little.</p>
            </Now>
          </div>
        </div>
      </section>

      <section className="ab-s">
        <div className="ab-in">
          <Rv className="ab-eye">How I work</Rv>
          <Rv as="h2">Small things, shipped often.</Rv>
          <div className="ab-steps">
            {STEPS.map(([n, t, d], i) => (
              <Rv className="ab-step" key={n} style={at(i)}>
                <span className="ab-num" data-par="0.03">{n}</span>
                <h3>{t}</h3>
                <p>{d}</p>
              </Rv>
            ))}
          </div>
          <Rv className="ab-tools">
            <span className="ab-k">Tools</span>
            {TOOLS.map((t) => (<span key={t}>{t}</span>))}
          </Rv>
        </div>
      </section>

      <section className="ab-s alt">
        <div className="ab-in">
          <Rv className="ab-cta ab-cta-soft">
            <div>
              <h2>Tried Fern? Tell me how it is going.</h2>
              <p>Every note shapes what gets built next, and I read all of them.</p>
            </div>
            <Link className="btn btn-a ab-btn" href="/review">Leave a review <Icon n="arrow" /></Link>
          </Rv>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}
