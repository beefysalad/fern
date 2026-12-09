"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { toDbDate, utcToZoned, zonedTimeToUtc } from "@/lib/fern/dates";
import { allPresets, clockLabel, FLOW_PRESET_LIMITS, samePreset } from "@/lib/fern/flow";
import { fmtDuration } from "@/lib/fern/sleep";
import { fmt, openTasks } from "@/lib/fern/utils";
import type { FlowSummary } from "@/server/flow";
import { Icon } from "../icon";
import { useFlowTimer, useTaskFocus } from "../hooks/flow";
import { useModal, useOpener } from "../hooks/modal";
import { PageHeader } from "./shared";
import { PageIntro } from "../intro/page-intro";
import { inPopup } from "@/lib/fern/fields";
import { Input } from "@/components/ui/input";
import { Choice, TimeChoice } from "../fields";
import { PresetForm } from "./flow-presets";
import { useFern } from "../store";

const localTime = (iso: string, tz: string) => fmt(utcToZoned(new Date(iso), tz).minutes);
const weekday = (ymd: string) => toDbDate(ymd).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short" });

/** The ring: progress of the session (or break) as a stroke around the countdown. */
function Ring({ share, onBreak, children }: { share: number; onBreak: boolean; children: React.ReactNode }) {
  const r = 92, c = 2 * Math.PI * r;
  return (
    <div className={"fl-ring" + (onBreak ? " brk" : "")}>
      <svg viewBox="0 0 200 200" aria-hidden="true">
        <circle cx="100" cy="100" r={r} className="fl-ring-bg" />
        <circle cx="100" cy="100" r={r} className="fl-ring-fg" strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(1, Math.max(0, share)))} />
      </svg>
      <div className="fl-ring-in">{children}</div>
    </div>
  );
}

export function FlowView() {
  const flow = useFlowTimer();
  const { summary: s, phase, remaining, total, start } = flow;
  const { s: fern, openEvent } = useFern();
  const [label, setLabel] = useState("");
  const [taskId, setTaskId] = useState("");
  const [full, setFull] = useState(false);
  const [logging, setLogging] = useState(false);
  const closeLog = useCallback(() => setLogging(false), []);

  // /flow?start=1 (from Quick find): start once, then drop the query.
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !s || new URLSearchParams(window.location.search).get("start") !== "1") return;
    started.current = true;
    if (!s.active) start({});
    window.history.replaceState(null, "", "/flow");
  }, [s, start]);

  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !inPopup(e) && setFull(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [full]);

  const tasks = openTasks(fern);
  const tz = s?.prefs.timeZone ?? "UTC";
  const begin = () => start({ label: label.trim() || null, taskId: taskId || null });

  const timer = s && <TimerCard s={s} flow={flow} label={label} setLabel={setLabel} taskId={taskId} setTaskId={setTaskId} tasks={tasks} onBegin={begin} onFull={() => setFull(true)} />;

  return (
    <div className="page mn fl">
      <PageIntro page="flow" />
      <PageHeader title="Flow" sub={s ? (s.todaySessions.length ? `${fmtDuration(s.todayMinutes)} in flow today` : "No sessions yet today") : " "} />

      {s && (
        <>
          <div className="fl-grid">
            {timer}
            <div className="fl-side">
              <div className="mn-card" data-tour="flow-today">
                <div className="mn-head fl-head">
                  <h3>Today</h3>
                  <span className="fl-goal">{s.todaySessions.length} {s.todaySessions.length === 1 ? "session" : "sessions"}</span>
                </div>
                <ul className="fl-log">
                  {s.todaySessions.map((x) => (
                    <li key={x.id}>
                      <span className="fl-log-t">{localTime(x.startedAt, tz)}</span>
                      <span className="fl-log-l">{x.label || "Flow session"}</span>
                      <span className="fl-log-m">{fmtDuration(x.minutes ?? 0)}</span>
                      <button type="button" className="icon-btn fl-del" aria-label={`Delete the ${localTime(x.startedAt, tz)} session`} onClick={() => flow.remove(x.id)}><Icon n="x" /></button>
                    </li>
                  ))}
                  {s.todaySessions.length === 0 && <li className="fl-empty">Finished sessions show up here.</li>}
                </ul>
                <button type="button" className="link fl-add" onClick={() => setLogging(true)}>+ Log a past session</button>
              </div>

              <div className="mn-card">
                <div className="mn-head"><h3>Planned</h3><p>Block time from your calendar.</p></div>
                <ul className="fl-log">
                  {s.planned.map((p) => (
                    <li key={p.id + p.startsAt}>
                      <span className="fl-log-t">{localTime(p.startsAt, tz)}</span>
                      <span className="fl-log-l">{p.title}</span>
                      <button type="button" className="btn btn-s btn-sm" disabled={phase === "running" || phase === "paused"} onClick={() => start({ eventId: p.id })}>Start</button>
                    </li>
                  ))}
                  {s.planned.length === 0 && <li className="fl-empty">Nothing planned for the rest of today.</li>}
                </ul>
                <button
                  type="button"
                  className="link fl-add"
                  onClick={() => {
                    const m = utcToZoned(new Date(), tz).minutes;
                    openEvent({ day: 0, start: Math.min(1410, Math.ceil((m + 1) / 30) * 30), dur: 30, kind: "focus", title: "", isNew: true });
                  }}
                >
                  + Plan a session
                </button>
              </div>
            </div>
          </div>

          <div className="mn-card fl-lists" data-tour="flow-lists">
            <div className="mn-head"><h3>Or start right away on a list</h3></div>
            <div className="fl-tiles">
              {s.lists.map((l) => (
                <button key={l.id} type="button" className="fl-tile" disabled={phase === "running" || phase === "paused"} onClick={() => start({ listId: l.id, label: label.trim() || null })}>
                  <i style={{ background: l.color }} aria-hidden="true" />
                  <b>{l.name}</b>
                  <span>{fmtDuration(s.week.byList.find((b) => b.listId === l.id)?.minutes ?? 0)} this week</span>
                </button>
              ))}
            </div>
          </div>

          <WeekCard s={s} />
          <TaskTimeCard s={s} />

          <p className="sl-note">The chime and notification come while Fern is open in a tab or as the app.</p>
        </>
      )}

      {full && s && createPortal(
        <div className="fl-full" role="dialog" aria-modal="true" aria-label="Flow, full screen">
          <button type="button" className="btn btn-s btn-sm fl-full-x" onClick={() => setFull(false)}>Back</button>
          <Ring share={phase === "idle" ? 0 : 1 - remaining / total} onBreak={phase === "break"}>
            <div className="fl-big">{clockLabel(remaining)}</div>
            <div className="fl-what">{phase === "break" ? "Break" : s.active?.label || "Flow session"}</div>
          </Ring>
          <Controls s={s} flow={flow} onBegin={begin} />
        </div>,
        document.body,
      )}

      <LogDialog open={logging} timeZone={tz} onClose={closeLog} />
    </div>
  );
}

type Timer = ReturnType<typeof useFlowTimer>;

function Controls({ s, flow, onBegin }: { s: FlowSummary; flow: Timer; onBegin: () => void }) {
  const { phase } = flow;
  if (phase === "break") {
    return (
      <div className="fl-ctrls">
        <button type="button" className="btn btn-s" onClick={flow.skip}>Skip break</button>
      </div>
    );
  }
  if (phase === "idle") {
    const next = s.last && s.last.endedAt && flow.now - Date.parse(s.last.endedAt) < 3 * 3_600_000 ? s.last : null;
    return (
      <div className="fl-ctrls">
        <button type="button" className="btn btn-a fl-go" onClick={onBegin}><Icon n="play" />Start</button>
        {next && (
          <button type="button" className="btn btn-s" onClick={() => flow.start({ label: next.label, taskId: next.taskId, listId: next.listId })}>
            Start next{next.label ? `: ${next.label}` : ""}
          </button>
        )}
      </div>
    );
  }
  return (
    <div className="fl-ctrls">
      {phase === "paused"
        ? <button type="button" className="btn btn-a fl-go" onClick={flow.resume}><Icon n="play" />Resume</button>
        : <button type="button" className="btn btn-a fl-go" onClick={flow.pause}><Icon n="pause" />Pause</button>}
      <button type="button" className="btn btn-s" onClick={flow.finish}>Finish early</button>
      <button type="button" className="btn btn-s fl-discard" onClick={flow.discard}>Discard</button>
    </div>
  );
}

function TimerCard(props: {
  s: FlowSummary; flow: Timer; label: string; setLabel: (v: string) => void; taskId: string; setTaskId: (v: string) => void;
  tasks: { id: string; title: string }[]; onBegin: () => void; onFull: () => void;
}) {
  const { s, flow, label, setLabel, taskId, setTaskId, tasks, onBegin, onFull } = props;
  const { phase, remaining, total } = flow;
  const open = phase === "running" || phase === "paused";
  const [customOpen, setCustomOpen] = useState(false);
  const presets = allPresets(s.prefs.presets);
  const current = { focus: s.prefs.focusMinutes, break: s.prefs.breakMinutes };
  const onPreset = presets.some((p) => samePreset(p, current));
  const choose = (p: { focus: number; break: number }) => flow.settings({ focusMinutes: p.focus, breakMinutes: p.break, dailyGoal: s.prefs.dailyGoal });
  const what = phase === "break" ? "Break" : s.active ? s.active.label || "Flow session" : "Ready when you are";
  return (
    <div className={"mn-card fl-timer" + (phase === "break" ? " brk" : "")} data-tour="flow-timer">
      <div className="fl-timer-top">
        <div className="fl-presets" role="group" aria-label="Session length">
          {presets.map((p) => {
            const on = samePreset(p, current);
            return (
              <button key={`${p.focus}/${p.break}`} type="button" className={"fl-preset" + (on ? " on" : "")} aria-pressed={on} disabled={!!s.active}
                onClick={() => { choose(p); setCustomOpen(false); }}>
                {p.focus} / {p.break}
              </button>
            );
          })}
          <button type="button" className={"fl-preset" + (!onPreset ? " on" : "")} aria-pressed={!onPreset} aria-expanded={customOpen} disabled={!!s.active}
            onClick={() => setCustomOpen(!customOpen)}>
            {onPreset ? "Custom" : `Custom ${current.focus} / ${current.break}`}
          </button>
        </div>
        <button type="button" className="icon-btn" aria-label="Full screen" title="Full screen" onClick={onFull}><Icon n="expand" /></button>
      </div>
      {customOpen && !s.active && (
        <PresetForm
          idPrefix="flow-custom"
          initial={current}
          saved={s.prefs.presets}
          actions={[
            { label: "Use", primary: true, onClick: (p) => { choose(p); setCustomOpen(false); } },
            ...(s.prefs.presets.length < FLOW_PRESET_LIMITS.max
              ? [{ label: "Save preset", save: true, onClick: (p: { focus: number; break: number }) => { void flow.savePresets([...s.prefs.presets, p]).then((ok) => { if (ok) { choose(p); setCustomOpen(false); } }); } }]
              : []),
          ]}
        />
      )}
      {customOpen && !s.active && s.prefs.presets.length >= FLOW_PRESET_LIMITS.max && (
        <p className="fl-hint">You have saved {FLOW_PRESET_LIMITS.max} presets. Remove one in Settings to save another.</p>
      )}
      <Ring share={phase === "idle" ? 0 : 1 - remaining / total} onBreak={phase === "break"}>
        <div className="fl-big" aria-live="off">{clockLabel(remaining)}</div>
        <div className="fl-what">{what}{phase === "paused" ? " · paused" : ""}</div>
      </Ring>
      {!open && phase !== "break" && (
        <div className="fl-working">
          <Input className="h-9" aria-label="Working on" placeholder="What are you working on?" maxLength={120} value={label} onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => e.key === "Enter" && onBegin()} />
          <Choice ariaLabel="Link a task" className="h-9 w-full" value={taskId} onChange={setTaskId} options={[{ value: "", label: "No task" }, ...tasks.map((t) => ({ value: t.id, label: t.title }))]} />
        </div>
      )}
      <Controls s={s} flow={flow} onBegin={onBegin} />
      <p className="fl-hint">{s.prefs.focusMinutes} min focus, then a {s.prefs.breakMinutes} min break.</p>
    </div>
  );
}

/** Where this week's focus time went, task by task: the five with the most minutes. */
function TaskTimeCard({ s }: { s: FlowSummary }) {
  const { s: app } = useFern();
  const since = zonedTimeToUtc(s.week.days[0].ymd, 0, s.prefs.timeZone).toISOString();
  const focus = useTaskFocus(since);
  const rows = app.tasks
    .flatMap((t) => { const f = focus.get(t.id); return f ? [{ t, ...f }] : []; })
    .sort((a, b) => b.minutes - a.minutes)
    .slice(0, 5);
  return (
    <div className="mn-card fl-tasks" data-tour="flow-tasks">
      <div className="mn-head"><h3>By task</h3><p>Focus time this week.</p></div>
      {rows.length === 0 ? (
        <div className="fl-empty">Press Focus on a task and it shows up here.</div>
      ) : (
        <ul className="fl-split">
          {rows.map(({ t, sessions, minutes }) => (
            <li key={t.id}>
              <i style={{ background: t.done ? "var(--good)" : "var(--accent)" }} aria-hidden="true" />
              <span>{t.title}</span>
              <b>{fmtDuration(minutes)}<small> · {sessions} {sessions === 1 ? "session" : "sessions"}</small></b>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function WeekCard({ s }: { s: FlowSummary }) {
  const max = Math.max(60, ...s.week.days.map((d) => d.minutes));
  const nameOf = (id: string | null) => s.lists.find((l) => l.id === id);
  return (
    <div className="mn-card fl-week">
      <div className="mn-head"><h3>This week</h3></div>
      <div className="stats mn-stats fl-stats">
        <div className="stat mn-stat"><span className="lb">In flow</span><div className="big">{s.week.total ? fmtDuration(s.week.total) : "0m"}</div></div>
        <div className="stat mn-stat"><span className="lb">Sessions</span><div className="big">{s.week.sessions}</div></div>
        <div className="stat mn-stat"><span className="lb">Streak</span><div className="big">{s.week.streak}<small> {s.week.streak === 1 ? "day" : "days"}</small></div></div>
      </div>
      <div className="fl-bars">
        {s.week.days.map((d) => (
          <div key={d.ymd} className={"fl-bar" + (d.ymd === s.today ? " today" : "")} title={`${weekday(d.ymd)}: ${fmtDuration(d.minutes)}`}>
            <span className="fl-bar-track"><i style={{ height: `${(d.minutes / max) * 100}%` }} /></span>
            <span className="fl-bar-d">{weekday(d.ymd)}</span>
          </div>
        ))}
      </div>
      {s.week.byList.length > 0 && (
        <ul className="fl-split">
          {s.week.byList.map((b) => (
            <li key={b.listId ?? "none"}>
              <i style={{ background: nameOf(b.listId)?.color ?? "var(--line)" }} aria-hidden="true" />
              <span>{nameOf(b.listId)?.name ?? "No list"}</span>
              <b>{fmtDuration(b.minutes)}</b>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const LENGTHS = [5, 10, 15, 20, 25, 30, 45, 50, 60, 75, 90, 120, 150, 180];

/** Log a session done without the timer, earlier today. */
function LogDialog({ open, timeZone, onClose }: { open: boolean; timeZone: string; onClose: () => void }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !inPopup(e) && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (typeof document === "undefined") return null;
  return createPortal(
    <div className={"scrim" + (open ? " open" : "")} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      {open && <LogBody timeZone={timeZone} onClose={onClose} />}
    </div>,
    document.body,
  );
}

function LogBody({ timeZone, onClose }: { timeZone: string; onClose: () => void }) {
  const box = useRef<HTMLFormElement>(null);
  useModal(box, true, useOpener());
  const { log } = useFlowTimer();
  const now = utcToZoned(new Date(), timeZone);
  // The latest 5-minute mark that leaves room for a 25-minute session before now.
  const [start, setStart] = useState(Math.max(0, Math.floor((now.minutes - 25) / 5) * 5));
  const [minutes, setMinutes] = useState(25);
  const [label, setLabel] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const startedAt = zonedTimeToUtc(now.ymd, start, timeZone);
    if (startedAt.getTime() + minutes * 60_000 > Date.now()) return setError("That session hasn't finished yet.");
    setBusy(true);
    const ok = await log({ startedAt: startedAt.toISOString(), minutes, label: label.trim() || null });
    setBusy(false);
    if (ok) onClose();
    else setError("That time overlaps another session, or couldn't be saved.");
  };

  return (
    <form className="dlg ntask mn-dlg" role="dialog" aria-modal="true" ref={box} aria-label="Log a past session" onSubmit={submit} noValidate>
      <div className="mn-titlebox">
        <span className="hb-ic big sl-ic" aria-hidden="true"><Icon n="timer" /></span>
        <div className="sl-dlg-title"><b>Log a past session</b><span>Earlier today</span></div>
      </div>
      <div className="nt-props">
        <div className="nt-row">
          <label className="nt-k" htmlFor="flStart"><Icon n="clock" />Started</label>
          <div className="nt-v"><TimeChoice id="flStart" step={5} value={start} onChange={(m) => { setStart(m); setError(""); }} /></div>
        </div>
        <div className="nt-row">
          <label className="nt-k" htmlFor="flLen"><Icon n="timer" />Minutes</label>
          <div className="nt-v"><Choice id="flLen" value={minutes} onChange={(m) => { setMinutes(m); setError(""); }} options={LENGTHS.map((m) => ({ value: m, label: fmtDuration(m) }))} /></div>
        </div>
        <div className="nt-row">
          <label className="nt-k" htmlFor="flLabel"><Icon n="tasks" />Working on</label>
          <div className="nt-v"><Input id="flLabel" className="max-w-64" maxLength={120} value={label} placeholder="Optional" onChange={(e) => setLabel(e.target.value)} /></div>
        </div>
      </div>
      <div className="dact">
        <span className="mn-err" role="alert">{error}</span>
        <button type="button" className="btn btn-s btn-sm" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn btn-a btn-sm" disabled={busy}>Save</button>
      </div>
    </form>
  );
}
