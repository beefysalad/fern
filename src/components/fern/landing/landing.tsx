"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { clamp } from "@/lib/fern/utils";
import { Icon } from "../icon";
import { ThemeToggle } from "../theme";
import { originOf, setTheme } from "../theme-dom";
import { Rv } from "./reveal";
import { TourVideo } from "./tour-video";
import { VaultDemo } from "./vault-demo";
import { McpDemo } from "./mcp-demo";
import { HeroDownload } from "./hero-download";
import { LogoLink } from "./site-nav";
import { MobileMenu } from "./mobile-menu";
import { SiteFooter } from "./site-footer";

const HEAT = (() => {
  let seed = 7;
  const r = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  return [...Array(14 * 5)].map((_, i) => {
    const v = r() * (0.55 + i / 160);
    return v > 0.75 ? "l3" : v > 0.5 ? "l2" : v > 0.28 ? "l1" : "";
  });
})();

const TOPICS = ["Tasks", "Board view", "Reminders", "Google Calendar sync", "Habits", "Streaks", "Bills", "Subscriptions", "Vault for movies and reading", "Quick capture", "Light and dark", "Keyboard shortcuts"];
const MARQUEE = [...Array(4)].flatMap(() => TOPICS);

function TypingDemo() {
  const text = "Call mom tomorrow 6pm";
  const [typed, setTyped] = useState("");
  const [shown, setShown] = useState(0);
  const anchor = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = anchor.current;
    if (!el) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      /* eslint-disable react-hooks/set-state-in-effect -- reduced motion shows the finished state straight away */
      setTyped(text);
      setShown(3);
      /* eslint-enable react-hooks/set-state-in-effect */
      return;
    }
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const later = (fn: () => void, ms: number) => {
      const t = setTimeout(() => {
        timers.delete(t);
        fn();
      }, ms);
      timers.add(t);
    };
    let started = false;
    const loop = () => {
      let i = 0;
      setTyped("");
      setShown(0);
      const tick = () => {
        if (i <= text.length) {
          setTyped(text.slice(0, i++));
          later(tick, 70 + Math.random() * 50);
        } else {
          [1, 2, 3].forEach((n, k) => later(() => setShown(n), k * 220));
          later(loop, 4200);
        }
      };
      tick();
    };
    const io = new IntersectionObserver(
      (es) => {
        if (es[0].isIntersecting && !started) {
          started = true;
          io.disconnect();
          loop();
        }
      },
      { threshold: 0.4 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      timers.forEach(clearTimeout);
    };
  }, []);

  return (
    <div className="capture">
      <div className="line">
        <span id="typed" ref={anchor}>
          {typed}
        </span>
        <span className="caret" />
      </div>
      <div className="parsed" id="parsed">
        {["Tomorrow", "6:00 PM", "Personal"].map((t, k) => (
          <span key={t} className={k < shown ? "show" : ""}>
            {t}
          </span>
        ))}
      </div>
    </div>
  );
}

export function Landing() {
  const prog = useRef<HTMLDivElement>(null);
  const hero = useRef<HTMLElement>(null);
  const heroCopy = useRef<HTMLDivElement>(null);
  const mock = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const connect = useRef<HTMLElement>(null);
  const mrow1 = useRef<HTMLDivElement>(null);
  const mrow2 = useRef<HTMLDivElement>(null);
  const cta = useRef<HTMLElement>(null);
  const ctaH = useRef<HTMLHeadingElement>(null);
  const [scrolled, setScrolled] = useState(false);
  const [step, setStep] = useState(0);
  const steps = useRef<(HTMLDivElement | null)[]>([]);

  /* parallax / progress / marquee motion */
  useEffect(() => {
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let ticking = false;
    const onScroll = () => {
      const y = scrollY, vh = innerHeight, max = document.documentElement.scrollHeight - vh;
      if (prog.current) prog.current.style.transform = `scaleX(${max > 0 ? y / max : 0})`;
      setScrolled(y > 20);
      const m = mock.current;
      if (!m) return;
      if (reduce) {
        m.style.transform = "none";
        return;
      }
      const p = clamp(y / (vh * 0.55), 0, 1), e = 1 - Math.pow(1 - p, 3);
      m.style.transform = `rotateX(${18 * (1 - e)}deg) scale(${0.93 + 0.07 * e}) translateY(${-y * 0.04}px)`;
      if (heroCopy.current) {
        heroCopy.current.style.transform = `translateY(${y * 0.18}px)`;
        heroCopy.current.style.opacity = String(1 - clamp(y / (vh * 0.9), 0, 1) * 0.9);
      }
      stage.current?.querySelectorAll<HTMLElement>(".chip").forEach((c) => {
        c.style.transform = `translate3d(0,${-y * parseFloat(c.dataset.depth || "0")}px,0)`;
      });
      if (connect.current) {
        const r = connect.current.getBoundingClientRect(), s = (vh - r.top) * 0.35;
        if (mrow1.current) mrow1.current.style.transform = `translateX(${-200 - s}px)`;
        if (mrow2.current) mrow2.current.style.transform = `translateX(${-1800 + s}px)`;
      }
      if (cta.current && ctaH.current) {
        const c = cta.current.getBoundingClientRect();
        ctaH.current.style.transform = `translateY(${clamp((vh - c.top) * -0.06 + 20, -30, 30)}px)`;
      }
    };
    const onScrollRaf = () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(() => {
          ticking = false;
          onScroll();
        });
      }
    };
    onScroll();
    addEventListener("scroll", onScrollRaf, { passive: true });
    addEventListener("resize", onScroll);
    return () => {
      removeEventListener("scroll", onScrollRaf);
      removeEventListener("resize", onScroll);
    };
  }, []);

  /* pinned story: the step crossing the viewport middle becomes active */
  useEffect(() => {
    const io = new IntersectionObserver(
      (es) =>
        es.forEach((en) => {
          if (en.isIntersecting) setStep(steps.current.indexOf(en.target as HTMLDivElement));
        }),
      { rootMargin: "-45% 0px -45% 0px" },
    );
    steps.current.forEach((s) => s && io.observe(s));
    return () => io.disconnect();
  }, []);

  const jump = (id: string) => {
    const el = document.getElementById(id);
    if (el)
      window.scrollTo({
        top: el.getBoundingClientRect().top + scrollY - 56,
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      });
  };

  return (
    <div id="landing">
      <div className="progress" id="prog" ref={prog} />
      <nav className={"nav" + (scrolled ? " scrolled" : "")} id="nav">
        <div className="nav-in">
          <LogoLink />
          <div className="nav-links">
            <button onClick={() => jump("story")}>How it works</button>
            <button onClick={() => jump("features")}>Features</button>
            <Link href="/about">About</Link>
          </div>
          <div className="nav-r">
            <ThemeToggle />
            <Link className="btn btn-s btn-sm nav-app" href="/auth">
              Sign in
            </Link>
            <Link className="btn btn-p btn-sm nav-app" href="/today">
              Open app
            </Link>
            <MobileMenu jumps={[["story", "How it works"], ["features", "Features"]]} onJump={jump} />
          </div>
        </div>
      </nav>

      <header
        className="hero"
        id="hero"
        ref={hero}
        onPointerMove={(e) => {
          const el = e.currentTarget;
          const r = el.getBoundingClientRect();
          el.style.setProperty("--mx", e.clientX - r.left + "px");
          el.style.setProperty("--my", e.clientY - r.top + "px");
        }}
      >
        <div className="hero-bg" id="heroBg" />
        <div className="hero-grid" />
        <div className="hero-copy" id="heroCopy" ref={heroCopy}>
          <div className="pill rise" style={{ animationDelay: ".05s" }}>
            <b>New</b>Two-way Google Calendar sync
          </div>
          <h1 className="rise" style={{ animationDelay: ".12s" }}>
            Your whole life,
            <br />
            <em>on one calm page.</em>
          </h1>
          <p className="lead rise" style={{ animationDelay: ".2s" }}>
            Fern brings your tasks, reminders, calendar, habits and bills into a single Today view, so nothing slips and nothing needs a tab of its own.
          </p>
          <div className="hero-cta rise" style={{ animationDelay: ".28s" }}>
            <Link className="btn btn-p" href="/auth">
              Get started <Icon n="arrow" />
            </Link>
            <button className="btn btn-s" onClick={() => jump("story")}>
              See how it works
            </button>
            <button className="btn btn-s" onClick={() => jump("tour")}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M6 3.5v17a1 1 0 001.5.86l14-8.5a1 1 0 000-1.72l-14-8.5A1 1 0 006 3.5z" />
              </svg>
              Watch the tour
            </button>
          </div>
          <div className="hero-dl-row rise" style={{ animationDelay: ".34s" }}>
            <HeroDownload />
          </div>
          <p className="hero-note rise" style={{ animationDelay: ".4s" }}>
            Free · email or Google sign-in · set up in about a minute
          </p>
        </div>

        <div className="stage rise" style={{ animationDelay: ".4s" }} ref={stage}>
          <div className="chip c1" data-depth=".16">
            <div>
              <span className="ic" style={{ background: "var(--accent-soft)", color: "var(--accent)" }}>
                <Icon n="cal" />
              </span>
              <span>
                <b>Design review</b>
                <small>Synced from Google Calendar</small>
              </span>
            </div>
          </div>
          <div className="chip c2" data-depth=".28">
            <div>
              <span className="ic" style={{ background: "var(--warn-soft)", color: "var(--warn)" }}>
                <Icon n="bell" />
              </span>
              <span>
                <b>Call mom</b>
                <small>Reminder · 6:00 PM</small>
              </span>
            </div>
          </div>
          <div className="chip c3" data-depth=".1">
            <div>
              <span className="ic" style={{ background: "var(--good-soft)", color: "var(--good)" }}>
                <Icon n="flame" />
              </span>
              <span>
                <b>12 day streak</b>
                <small>Workout</small>
              </span>
            </div>
          </div>

          <div className="mock" id="mock" ref={mock}>
            <div className="mock-bar">
              <i />
              <i />
              <i />
              <span>fern.app / today</span>
            </div>
            <div className="m-body">
              <div className="m-side">
                <div className="m-ws">
                  <i />
                  Personal
                </div>
                <div className="m-it on">Today</div>
                <div className="m-it">
                  Pages <em>3</em>
                </div>
                <div className="m-it">
                  Tasks <em>6</em>
                </div>
                <div className="m-it">Calendar</div>
                <div className="m-it">Habits</div>
                <div className="m-it">Money</div>
                <div style={{ height: 14 }} />
                <div className="m-it">
                  <span className="dot" style={{ background: "#2383e2" }} />
                  Work
                </div>
                <div className="m-it">
                  <span className="dot" style={{ background: "#0f7b6c" }} />
                  Health
                </div>
                <div className="m-it">
                  <span className="dot" style={{ background: "#d9730d" }} />
                  Home
                </div>
              </div>
              <div className="m-main">
                <h4>Good morning</h4>
                <div className="m-sub">Monday, December 7</div>
                <div className="m-call">
                  <Icon n="spark" />
                  <span>
                    <b style={{ color: "var(--text)", fontWeight: 500 }}>5 tasks and 3 meetings today.</b> Next up is the design review at 11:00 AM. Rent is due Friday.
                  </span>
                </div>
                <div className="m-grid">
                  <div className="m-card">
                    <h5>Focus</h5>
                    <div className="m-row d">
                      <span className="c on" />
                      <span>Gym: lower body</span>
                      <time>7:30 AM</time>
                    </div>
                    <div className="m-row">
                      <span className="c" />
                      <span>Reply to landlord</span>
                      <time>Today</time>
                    </div>
                    <div className="m-row">
                      <span className="c" />
                      <span>Review Q1 roadmap draft</span>
                      <time>Today</time>
                    </div>
                    <div className="m-row">
                      <span className="c" />
                      <span>Submit expense report</span>
                      <time>5:00 PM</time>
                    </div>
                  </div>
                  <div className="m-card">
                    <h5>Schedule</h5>
                    <div className="m-ev">
                      Standup<small>9:30 – 10:00</small>
                    </div>
                    <div className="m-ev">
                      Design review<small>11:00 – 12:00</small>
                    </div>
                    <div className="m-ev g">
                      Focus: roadmap<small>1:00 – 1:30</small>
                    </div>
                    <div className="m-ev">
                      Call with Priya<small>2:00 – 2:30</small>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div className="hero-fade" />
      </header>

      <section className="sec tour" id="tour">
        <div className="wrap">
          <Rv className="eyebrow">The 2-minute tour</Rv>
          <Rv as="h2">
            Five apps and a sticky note,
            <br />
            or one calm page.
          </Rv>
          <Rv className="tour-wrap">
            <TourVideo />
          </Rv>
        </div>
      </section>

      <section className="sec story" id="story">
        <div className="wrap">
          <Rv className="eyebrow">How it works</Rv>
          <Rv as="h2">
            Three things that
            <br />
            stop things slipping.
          </Rv>
          <div className="story-grid">
            <div className="steps" id="steps">
              {[
                ["01", "A Today page that builds itself", "Tasks due, events, reminders, habits and upcoming bills land in one view each morning. Drag blocks around the way you would in a doc."],
                ["02", "Your calendar, both ways", "Connect Google Calendar and your events sit next to your tasks. Make an event in Fern and it shows up in Google too."],
                ["03", "Reminders you set the timing for", 'Type "call mom tomorrow 6pm" and it is scheduled. Pick how early to be nudged, then snooze from the bell.'],
              ].map(([n, h, p], i) => (
                <div
                  key={n}
                  className={"step" + (step === i ? " on" : "")}
                  ref={(el) => {
                    steps.current[i] = el;
                  }}
                >
                  <div className="n">{n}</div>
                  <h3>{h}</h3>
                  <p>{p}</p>
                </div>
              ))}
            </div>
            <div className="sp" id="sp">
              <div className={"sp-card" + (step === 0 ? " on" : "")}>
                <div className="sp-h">
                  <Icon n="sun" />
                  Today · Monday, December 7
                </div>
                <div className="m-call" style={{ fontSize: 14 }}>
                  <Icon n="spark" />
                  <span>
                    5 tasks due and 3 meetings. Next up: <b style={{ color: "var(--text)", fontWeight: 500 }}>Design review at 11:00 AM</b>.
                  </span>
                </div>
                <div className="m-row d">
                  <span className="c on" />
                  <span>Gym: lower body</span>
                  <time>7:30 AM</time>
                </div>
                <div className="m-row">
                  <span className="c" />
                  <span>Reply to landlord about lease</span>
                  <time>Today</time>
                </div>
                <div className="m-row">
                  <span className="c" />
                  <span>Review Q1 roadmap draft</span>
                  <time>Today</time>
                </div>
                <div className="m-row">
                  <span className="c" />
                  <span>Submit expense report</span>
                  <time>5:00 PM</time>
                </div>
                <div className="m-row">
                  <span className="c" />
                  <span>Call mom</span>
                  <time>6:00 PM</time>
                </div>
              </div>
              <div className={"sp-card" + (step === 1 ? " on" : "")}>
                <div className="sp-h">
                  <Icon n="cal" />
                  Calendar · This week
                </div>
                <div className="m-ev">
                  Standup<small>Mon 9:30 – 10:00</small>
                </div>
                <div className="m-ev">
                  Design review<small>Mon 11:00 – 12:00</small>
                </div>
                <div className="m-ev g">
                  Focus: roadmap<small>Mon 1:00 – 1:30</small>
                </div>
                <div className="sp-detect" style={{ marginTop: 14 }}>
                  <Icon n="cal" style={{ color: "var(--accent)" }} />
                  <span className="t">
                    Dentist<small>Thu 4:00 PM · made in Fern</small>
                  </span>
                  <span className="addbtn">
                    <span className="before">Syncing</span>
                    <span className="after">In Google</span>
                  </span>
                </div>
              </div>
              <div className={"sp-card" + (step === 2 ? " on" : "")}>
                <div className="sp-h">
                  <Icon n="bell" />
                  Reminders
                </div>
                <div className="rem">
                  <span className="ic">
                    <Icon n="bell" />
                  </span>
                  <span className="t">
                    Submit expense report<small>5:00 PM today</small>
                  </span>
                  <span className="tag-s">Snooze 1h</span>
                </div>
                <div className="rem">
                  <span className="ic">
                    <Icon n="bell" />
                  </span>
                  <span className="t">
                    Call mom<small>6:00 PM today</small>
                  </span>
                  <span className="tag-s">Snooze 1h</span>
                </div>
                <div className="rem">
                  <span className="ic" style={{ background: "var(--accent-soft)", color: "var(--accent)" }}>
                    <Icon n="check" />
                  </span>
                  <span className="t">
                    Book dentist appointment<small>Tomorrow · created from &quot;dentist tmrw&quot;</small>
                  </span>
                  <span className="tag-s">Added</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="sec" id="features">
        <div className="wrap">
          <Rv className="eyebrow">Features</Rv>
          <Rv as="h2">
            Small details that make
            <br />
            it feel like yours.
          </Rv>
          <div className="bento">
            <Rv className="tile t4" style={{ transitionDelay: "0ms" }}>
              <h3>Quick capture, in plain language</h3>
              <p>
                Press <b className="mono" style={{ fontWeight: 500 }}>Ctrl K</b> anywhere. Dates, times and lists are picked out of what you type.
              </p>
              <div className="viz">
                <TypingDemo />
              </div>
            </Rv>
            <Rv className="tile t2" style={{ transitionDelay: "70ms" }}>
              <h3>Habits that fit your week</h3>
              <p>Daily, certain days or a weekly goal. Count amounts too, and see the streak.</p>
              <div className="viz">
                <div className="lm-amt"><b>Water</b><span className="lm-bar"><i /></span><small>1.5 / 2.5 L</small></div>
                <div className="heat" id="heat">
                  {HEAT.map((c, i) => (
                    <i key={i} className={c} />
                  ))}
                </div>
              </div>
            </Rv>
            <Rv className="tile t2" style={{ transitionDelay: "140ms" }}>
              <h3>A morning briefing</h3>
              <p>One paragraph, written from your data.</p>
              <div className="viz">
                <div className="brief">
                  <b>5 tasks</b> due and <b>3 meetings</b>. Reply to <b>Marcus</b> before noon, and <b>Priya</b> wants comments by Wednesday.
                </div>
              </div>
            </Rv>
            <Rv className="tile t2" style={{ transitionDelay: "0ms" }}>
              <h3>Light and dark</h3>
              <p>Try it. This page switches.</p>
              <div className="viz">
                <div className="themes">
                  <button className="th-l" onClick={(e) => setTheme("light", originOf(e))}>
                    Light
                  </button>
                  <button className="th-d" onClick={(e) => setTheme("dark", originOf(e))}>
                    Dark
                  </button>
                </div>
              </div>
            </Rv>
            <Rv className="tile t2" style={{ transitionDelay: "70ms" }}>
              <h3>Keyboard first</h3>
              <p>Everything is a shortcut away.</p>
              <div className="viz">
                <div className="kbds">
                  <kbd>Ctrl K</kbd>
                  <kbd>N</kbd>
                  <kbd>G T</kbd>
                  <kbd>G I</kbd>
                  <kbd>Esc</kbd>
                </div>
              </div>
            </Rv>
            <Rv className="tile t4" style={{ transitionDelay: "0ms" }}>
              <h3>Bills and renewals, in the order they hit</h3>
              <p>See what is overdue, what is due this week and what subscriptions cost per year. Mark a bill paid in one tap.</p>
              <div className="viz">
                <div className="lm-row"><span>Rent</span><small>Fri</small><b>$850</b><em>Bill</em></div>
                <div className="lm-row"><span>Electric</span><small>Dec 3</small><b>$64</b><em className="late">2 days late</em></div>
                <div className="lm-row"><span>Streaming</span><small>Dec 19</small><b>$15</b><em>Renewal</em></div>
              </div>
            </Rv>
            <Rv className="tile t2" style={{ transitionDelay: "70ms" }}>
              <h3>List or board</h3>
              <p>Switch tasks to a board when you want to see progress.</p>
              <div className="viz">
                <div className="lm-cols">
                  <div><b>To do</b><i /><i /></div>
                  <div><b>Doing</b><i /></div>
                  <div><b>Done</b><i /><i /><i /></div>
                </div>
              </div>
            </Rv>
          </div>
        </div>
      </section>

      <section className="sec" id="vault">
        <div className="wrap lv-grid">
          <div>
            <Rv className="eyebrow">Vault</Rv>
            <Rv as="h2">
              Save it now.
              <br />
              Watch it when you have time.
            </Rv>
            <Rv as="p" className="sub">
              Park a movie, a series, a video or an article in seconds, by searching a title or pasting a link. Then tell Vault how long you have and it shows only what fits.
            </Rv>
            <Rv as="ul" className="vault-pts">
              <li>Search movies and series, or paste any link</li>
              <li>Filter by 20 minutes, 1 hour or 2 hours</li>
              <li>Mark it watched, and undo if you slip</li>
            </Rv>
          </div>
          <Rv className="lv-card">
            <VaultDemo />
          </Rv>
        </div>
      </section>

      <section className="sec" id="assistant">
        <div className="wrap lv-grid flip">
          <Rv className="lv-card">
            <McpDemo />
          </Rv>
          <div>
            <Rv className="eyebrow">Claude Code and Codex</Rv>
            <Rv as="h2">
              Just tell your assistant.
              <br />
              It lands in Fern.
            </Rv>
            <Rv as="p" className="sub">
              Connect Claude Code or Codex once, then say what you did or what to change, in plain words: log your water, say you are going to bed, move a task, pay a bill, pause your focus timer, add to a page. No tab to switch to, no form to fill.
            </Rv>
            <Rv as="ul" className="vault-pts">
              <li>One command to connect, then approve on a Fern page. No token to paste</li>
              <li>You choose read only or read and write, and which of Sleep, Money, Vault, Pages and Projects it can reach</li>
              <li>It can add, edit and reopen things. It has no way to delete your tasks, events, money or pages for good (a removed page goes to the trash), and you can disconnect it in Settings</li>
            </Rv>
          </div>
        </div>
      </section>

      <section className="sec isnt" id="honest">
        <div className="wrap">
          <Rv className="eyebrow">Straight answers</Rv>
          <Rv as="h2">What Fern is not.</Rv>
          <div className="isnt-grid">
            {[
              ["Not a team tool", "Fern is one calm page for one person. No shared boards, no assignees, no notifications for other people."],
              ["Not a calendar replacement", "It syncs both ways with Google Calendar and sits next to it. Your calendar stays where it is."],
              ["Not a pile of integrations", "Google Calendar syncs, and Claude Code or Codex can connect over MCP. Gmail and others are not connected, and the page says so instead of implying more."],
              ["Not a streaming guide", "Vault remembers what you want to watch. It does not tell you where to stream it."],
            ].map(([h, p]) => (
              <Rv className="acard" key={h}>
                <h3>{h}</h3>
                <p>{p}</p>
              </Rv>
            ))}
          </div>
        </div>
      </section>

      <section className="marq" id="connect" ref={connect}>
        <Rv as="h2">Everything you keep track of, on one page.</Rv>
        <div className="mrow" id="mrow1" ref={mrow1}>
          {MARQUEE.map((b, i) => (
            <span key={i}>
              <i />
              {b}
            </span>
          ))}
        </div>
        <div className="mrow alt" id="mrow2" ref={mrow2}>
          {MARQUEE.map((b, i) => (
            <span key={i}>
              <i />
              {b}
            </span>
          ))}
        </div>
      </section>

      <section className="cta" ref={cta}>
        <h2 id="ctaH" ref={ctaH}>
          Start tomorrow
          <br />
          with a clear head.
        </h2>
        <Link className="btn btn-a" href="/auth">
          Get started <Icon n="arrow" />
        </Link>
      </section>
      <SiteFooter />
    </div>
  );
}
