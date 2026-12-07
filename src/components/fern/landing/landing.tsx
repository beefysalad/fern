"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { BRANDS } from "@/lib/fern/data";
import { clamp } from "@/lib/fern/utils";
import { Icon } from "../icon";
import { ThemeToggle } from "../theme";
import { originOf, setTheme } from "../store";
import { Rv } from "./reveal";
import { TourVideo } from "./tour-video";
import { LogoLink } from "./site-nav";

const HEAT = (() => {
  let seed = 7;
  const r = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  return [...Array(14 * 5)].map((_, i) => {
    const v = r() * (0.55 + i / 160);
    return v > 0.75 ? "l3" : v > 0.5 ? "l2" : v > 0.28 ? "l1" : "";
  });
})();

const MARQUEE = [...Array(3)].flatMap(() => BRANDS);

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
            <button onClick={() => jump("connect")}>Integrations</button>
            <Link href="/about">About</Link>
          </div>
          <div className="nav-r">
            <ThemeToggle />
            <Link className="btn btn-s btn-sm" href="/auth">
              Sign in
            </Link>
            <Link className="btn btn-p btn-sm" href="/today">
              Open app
            </Link>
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
            <b>New</b>Email turns into tasks automatically
          </div>
          <h1 className="rise" style={{ animationDelay: ".12s" }}>
            Your whole life,
            <br />
            <em>on one calm page.</em>
          </h1>
          <p className="lead rise" style={{ animationDelay: ".2s" }}>
            Fern pulls your inbox, tasks, reminders and calendar into a single Today view, so nothing slips and nothing needs a tab of its own.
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
        </div>

        <div className="stage rise" style={{ animationDelay: ".4s" }} ref={stage}>
          <div className="chip c1" data-depth=".16">
            <div>
              <span className="ic" style={{ background: "var(--accent-soft)", color: "var(--accent)" }}>
                <Icon n="mail" />
              </span>
              <span>
                <b>Lease renewal for 14B</b>
                <small>Added to Tasks · due today</small>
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
                  Inbox <em>4</em>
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
                    <b style={{ color: "var(--text)", fontWeight: 500 }}>5 tasks and 3 meetings today.</b> Next up is the design review at 11:00 AM. Two emails need a reply.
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
          <Rv className="eyebrow">The 60-second tour</Rv>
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
                ["01", "A Today page that builds itself", "Tasks due, meetings, reminders and habits land in one view each morning. Drag blocks around the way you would in a doc."],
                ["02", "Email turns into to-dos", "Fern reads your inbox, spots the deadlines and requests, and offers them as tasks. One click and the email is handled."],
                ["03", "Reminders that find you", 'Type "call mom tomorrow 6pm" and it is scheduled. Snooze from the page, or block time for it on your calendar.'],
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
                  <Icon n="mail" />
                  Inbox
                </div>
                <div className="sp-mail">
                  <b>Marcus Webb · Lease renewal for 14B</b>
                  <p>Hi, your lease ends on Jan 31. Could you let me know by end of day today whether you plan to renew? I&apos;ll send the paperwork once you confirm.</p>
                </div>
                <div className="sp-detect">
                  <Icon n="spark" style={{ color: "var(--accent)" }} />
                  <span className="t">
                    Reply to landlord about lease<small>Due today · found in this email</small>
                  </span>
                  <span className="addbtn">
                    <span className="before">Add to tasks</span>
                    <span className="after">Added</span>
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
              <h3>Habits at a glance</h3>
              <p>A heatmap that shows consistency, not guilt.</p>
              <div className="viz">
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
          </div>
        </div>
      </section>

      <section className="marq" id="connect" ref={connect}>
        <Rv as="h2">Connects to the tools you already use.</Rv>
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
      <footer className="foot">
        <div>
          <span>Fern</span>
          <Link href="/about">About the developer</Link>
          <Link href="/privacy">Privacy Policy</Link>
          <Link href="/terms">Terms of Service</Link>
        </div>
      </footer>
    </div>
  );
}
