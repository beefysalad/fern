"use client";

import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { searchTickets } from "@/app/actions/tickets";
import { authClient } from "@/lib/auth-client";
import { createKeptLine, createTicketFiler, markedIndex, searchLater, stepKey } from "@/lib/fern/palette";
import type { QuickTicket } from "@/lib/fern/quick-ticket";
import type { TicketCard } from "@/lib/fern/tickets";
import { LISTS as LIST_COLORS } from "@/lib/fern/data";
import type { EventKind, ListName, RepeatKind, TaskStatus } from "@/lib/fern/types";
import { Icon } from "./icon";
import { normalizeSetting, rulesToSetting, type ReminderSetting } from "@/lib/fern/reminders";
import { useModal } from "./hooks/modal";
import { useProjects } from "./hooks/projects";
import { createTicketActions } from "./hooks/tickets";
import { useReminderRules } from "./hooks/reminders";
import { RemindField } from "./remind-field";
import { Choice, DateChoice, MoreOptions, TimeChoice } from "./fields";

const toHhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const fromHhmm = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
const KIND_OPTIONS: { value: EventKind; label: string }[] = [{ value: "meeting", label: "Meeting" }, { value: "focus", label: "Focus time" }, { value: "personal", label: "Personal" }];
const REPEAT_OPTIONS: { value: RepeatKind; label: string }[] = [
  { value: "none", label: "Never" }, { value: "daily", label: "Every day" }, { value: "weekdays", label: "Every weekday" },
  { value: "weekly", label: "Every week" }, { value: "monthly", label: "Every month" },
];
const DURS = [["30", "30 min"], ["60", "1 hour"], ["90", "1.5 hours"], ["120", "2 hours"]] as const;
/** The four lengths, plus an event's own length when it is none of them. */
const durOptions = (cur: string) => [...DURS.map(([value, label]) => ({ value: value as string, label })), ...(DURS.some(([v]) => v === cur) ? [] : [{ value: cur, label: `${cur} min` }])];
import { inPopup } from "@/lib/fern/fields";
import type { QuickAdd, QuickNow } from "@/lib/fern/quick-add";
import { useWide } from "./hooks/wide";
import { palItems, useFern, useToastState, type PalItem } from "./store";

export function Overlays() {
  return (
    <>
      <Palette />
      <EventDialog />
      <TaskDialog />
      <Toast />
    </>
  );
}

function Toast() {
  const { msg, show, undo } = useToastState();
  // The button is far away in the tab order and soon gone, so the usual shortcut works too, except while writing.
  useEffect(() => {
    if (!show || !undo) return;
    const h = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "z") return;
      if (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.closest("input, textarea, select"))) return;
      e.preventDefault();
      undo();
    };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, [show, undo]);
  return (
    <div id="toast" className={(show ? "show" : "") + (undo ? " has-undo" : "")} role="status">
      <span>{msg}</span>
      {show && undo && (
        // It shows its own "deleted" message next, which takes the button away, so it cannot run twice.
        <button type="button" aria-keyshortcuts="Control+Z Meta+Z" onClick={undo}>Undo</button>
      )}
    </div>
  );
}

const PAL_ICON = { task: "tasks", event: "cal", form: "pen", theme: "moon", flow: "timer", nav: "back", ticket: "ticket", open: "arrow" } as const;
const palKey = (it: PalItem) => it.k + (it.href ?? it.label);
const findTickets = async (q: string) => {
  const reply = await searchTickets(q);
  return reply.ok ? reply.tickets : [];
};

function Palette() {
  const { s, palOpen, closePal, palRun, zonedNow, toast } = useFern();
  const wide = useWide();
  const { saveFor } = useReminderRules();
  // Read when the box opens and as you type, so a preview never changes between reading it and pressing Enter.
  const [now, setNow] = useState<QuickNow | null>(null);
  const [q, setQ] = useState("");
  // The marked row, by what it is, so projects or search results arriving cannot move the mark.
  const [marked, setMarked] = useState<string | null>(null);
  const [hits, setHits] = useState<{ q: string; tickets: TicketCard[] } | null>(null);
  // Empty while loading or after a failure, which leaves the box as it is without projects.
  const projects = useProjects().projects.filter((p) => !p.parked);
  const userId = authClient.useSession().data?.user.id ?? "";
  const client = useQueryClient();
  const [file] = useState(createTicketFiler);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  /** Goes up when the box closes, so a save knows whether the box that asked for it is still there. */
  const session = useRef({ times: 0 });
  const savingIn = useRef<number | null>(null);
  const [kept] = useState(createKeptLine);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useModal(box, palOpen);

  // reset and focus each time the palette opens
  useEffect(() => {
    if (!palOpen) return;
    const closes = session.current;
    // A line that failed while the box was closed comes back here, never over one being typed.
    const failed = kept.take();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the palette on open
    setQ(failed?.line ?? "");
    setProblem(failed?.problem ?? "");
    setSaving(false);
    setMarked(null);
    setHits(null);
    setNow(zonedNow());
    const t = setTimeout(() => input.current?.focus(), 20);
    return () => {
      clearTimeout(t);
      closes.times++;
    };
  }, [palOpen, zonedNow, kept]);

  const searching = palOpen && projects.length > 0;
  useEffect(() => (searching ? searchLater(q, findTickets, (asked, tickets) => setHits({ q: asked, tickets })) : undefined), [searching, q]);

  const found = hits && hits.q === q.trim() ? hits.tickets : [];
  const items = palOpen ? palItems(q, now, s.list === "all" ? "Personal" : s.list, { projects, found, phone: !wide }) : [];
  const keys = items.map(palKey);
  const cur = keys.length ? markedIndex(keys, marked) : -1;
  // Remember the row as soon as it is shown, before anything can arrive above it.
  if (keys.length && keys[cur] !== marked) setMarked(keys[cur]);
  // A task with a time reminds you at that time, the same as one made in the full form.
  const remind = async (id: string, quick: QuickAdd) => quick.time === null || saveFor("TASK", id, { leads: [0], atMinutes: null }, false, true);
  /** The box stays open until the ticket is saved, so a failed save keeps the typed line. */
  const addTicket = async (ticket: QuickTicket) => {
    const at = session.current.times;
    const line = q;
    savingIn.current = at;
    setSaving(true);
    setProblem("");
    const { add, remove } = createTicketActions(client, userId, toast);
    const result = await file(ticket, { add, remove, toast });
    const here = session.current.times === at;
    if (result.ok) {
      kept.filed(line);
      if (here) closePal();
      return;
    }
    savingIn.current = null;
    setSaving(false);
    if (here) setProblem(result.message);
    else {
      kept.keep({ line, problem: result.message });
      toast(result.message);
    }
  };
  const run = (it: PalItem | undefined) => {
    if (savingIn.current === session.current.times) return;
    if (it?.ticket) void addTicket(it.ticket);
    else palRun(it, remind);
  };
  // Enter acts on the marked row, so it is never left out of view.
  useEffect(() => {
    if (palOpen) document.getElementById("pal-" + cur)?.scrollIntoView({ block: "nearest" });
  }, [palOpen, cur]);

  useEffect(() => {
    if (!palOpen) return;
    const h = (e: KeyboardEvent) => {
      if (e.isComposing) return; // Enter and the arrows belong to the input method while it is composing a word
      if (e.key === "Escape") closePal();
      else if (e.key === "ArrowDown") {
        e.preventDefault();
        setMarked(stepKey(keys, marked, 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setMarked(stepKey(keys, marked, -1));
      } else if (e.key === "Enter") {
        e.preventDefault();
        run(items[cur]);
      }
    };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  });

  return (
    <div
      className={"scrim" + (palOpen ? " open" : "")}
      id="scrim"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closePal();
      }}
    >
      <div className="pal" role="dialog" aria-modal="true" aria-label="Quick add" ref={box}>
        <input
          id="palIn"
          ref={input}
          role="combobox"
          aria-label="Add a task or event, or jump to a page"
          aria-expanded={items.length > 0}
          aria-controls="palList"
          aria-activedescendant={items.length ? "pal-" + cur : undefined}
          maxLength={200}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setMarked(null);
            setHits(null);
            setProblem("");
            setNow(zonedNow());
          }}
          readOnly={saving}
          aria-busy={saving}
          placeholder="Try: call mom tomorrow 6pm"
          autoComplete="off"
        />
        {problem && <p className="vault-field-err" role="alert" style={{ margin: 0, padding: "8px 18px 0" }}>{problem}</p>}
        <ul id="palList" role="listbox" aria-label="Results">
          {items.map((it, i) => (
            <li key={palKey(it)} id={"pal-" + i} role="option" aria-selected={i === cur} className={i === cur ? "on" : ""} onClick={() => run(it)}>
              <Icon n={PAL_ICON[it.k]} />
              {it.facts ? (
                <span className="pal-add">
                  <b>{it.label}</b>
                  {it.facts.map((f, n) => (
                    <span key={n} className={f.got ? "got" : ""}>{f.text}</span>
                  ))}
                </span>
              ) : (
                it.label
              )}
              <small>{it.hint || ""}</small>
            </li>
          ))}
        </ul>
        <div className="foot2">
          <span>Enter to select</span>
          <span>Up and down to move</span>
          <span>Esc to close</span>
        </div>
      </div>
    </div>
  );
}

const toClock = (m: number) => String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
/** Minutes after midnight for an "HH:MM" value, or null when the field is empty or invalid. */
const fromClock = (v: string) => {
  const m = /^(\d{2}):(\d{2})$/.exec(v);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

function EventDialog() {
  const { evDraft, closeEvent, saveEvent, deleteEvent } = useFern();
  const open = !!evDraft;
  const locked = !!evDraft?.readOnly;
  const [title, setTitle] = useState("");
  const [start, setStart] = useState("09:00");
  const [dur, setDur] = useState("60");
  const [kind, setKind] = useState<EventKind>("meeting");
  const [url, setUrl] = useState("");
  const [repeat, setRepeat] = useState<RepeatKind>("none");
  const [until, setUntil] = useState("");
  const name = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useModal(box, open);

  useEffect(() => {
    if (!evDraft) return;
    /* eslint-disable react-hooks/set-state-in-effect -- load the draft into the form when the dialog opens */
    setTitle(evDraft.title);
    setStart(toClock(evDraft.start));
    setDur(String(evDraft.dur));
    setKind(evDraft.kind);
    setUrl(evDraft.url ?? "");
    setRepeat(evDraft.repeat ?? "none");
    setUntil(evDraft.until ?? "");
    /* eslint-enable react-hooks/set-state-in-effect */
    const t = setTimeout(() => name.current?.focus(), 20);
    return () => clearTimeout(t);
  }, [evDraft]);

  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !inPopup(e)) closeEvent();
    };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, [open, closeEvent]);

  const save = () => saveEvent({ title: title.trim() || "New event", start: fromClock(start) ?? evDraft?.start ?? 540, dur: +dur, kind, url, repeat, until: repeat === "none" ? undefined : until || undefined });

  return (
    <div
      className={"scrim" + (open ? " open" : "")}
      id="evScrim"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closeEvent();
      }}
    >
      <div className="dlg ntask" role="dialog" aria-modal="true" aria-labelledby="evHead" ref={box}>
        <h3 id="evHead" className="sr-only">{evDraft?.isNew === false ? (locked ? "Event" : "Edit event") : "New event"}</h3>
        {locked && <p className="managed">This event is managed in {evDraft?.source === "outlook" ? "Outlook" : "Google Calendar"}. Edit it there.</p>}
        <fieldset disabled={locked}>
          <input
            id="evName"
            className="nt-title"
            ref={name}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                save();
              }
            }}
            autoComplete="off"
            placeholder="New event"
            aria-label="Title"
          />
          <div className="nt-props">
            <div className="nt-row">
              <label className="nt-k" htmlFor="evStart"><Icon n="clock" />Starts</label>
              <div className="nt-v"><TimeChoice id="evStart" value={fromHhmm(start)} onChange={(m) => setStart(toHhmm(m))} /></div>
            </div>
            <div className="nt-row">
              <span className="nt-k" id="evDurLabel"><Icon n="timer" />Length</span>
              <div className="nt-v lp-row" role="radiogroup" aria-labelledby="evDurLabel">
                {durOptions(dur).map((o) => (
                  <label key={o.value} className={"lp" + (dur === o.value ? " on" : "")}>
                    <input type="radio" name="evDur" value={o.value} checked={dur === o.value} onChange={() => setDur(o.value)} />
                    {o.label}
                  </label>
                ))}
              </div>
            </div>
            <div className="nt-row">
              <span className="nt-k" id="evKindLabel"><Icon n="menu" />Type</span>
              <div className="nt-v lp-row" role="radiogroup" aria-labelledby="evKindLabel">
                {KIND_OPTIONS.map((o) => (
                  <label key={o.value} className={"lp" + (kind === o.value ? " on" : "")}>
                    <input type="radio" name="evKind" value={o.value} checked={kind === o.value} onChange={() => setKind(o.value)} />
                    {o.label}
                  </label>
                ))}
              </div>
            </div>
          </div>
          {evDraft?.imported && <p className="hint">Link and repeat come from {evDraft.source === "outlook" ? "Outlook" : "Google Calendar"}; change them there.</p>}
          <MoreOptions summary={[url ? "link" : "no link", repeat === "none" ? "does not repeat" : (REPEAT_OPTIONS.find((o) => o.value === repeat)?.label ?? "").toLowerCase()].join(" · ")} defaultOpen={!!url || repeat !== "none"}>
            <div className="nt-row">
              <label className="nt-k" htmlFor="evUrl"><Icon n="link" />Link</label>
              <div className="nt-v"><input id="evUrl" className="nt-in" disabled={evDraft?.imported} inputMode="url" autoComplete="off" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="meet.google.com/abc-defg-hij" /></div>
            </div>
            <div className="nt-row">
              <label className="nt-k" htmlFor="evRepeat"><Icon n="repeat" />Repeat</label>
              <div className="nt-v"><Choice<RepeatKind> id="evRepeat" value={repeat} onChange={setRepeat} options={REPEAT_OPTIONS} disabled={evDraft?.imported} /></div>
            </div>
            {repeat !== "none" && (
              <div className="nt-row">
                <label className="nt-k" htmlFor="evUntil"><Icon n="cal" />Until</label>
                <div className="nt-v"><DateChoice id="evUntil" clearable value={until} onChange={setUntil} placeholder="No end" disabled={evDraft?.imported} /></div>
              </div>
            )}
          </MoreOptions>
          {evDraft?.isNew === false && evDraft.repeat !== undefined && evDraft.repeat !== "none" && (
            <div className="hint" style={{ margin: "-4px 0 12px" }}>
              This event repeats. Changes and deleting apply to every event in the series.
            </div>
          )}
        </fieldset>
        <div className="dact">
          <button className="btn btn-s btn-sm del" id="evDel" style={{ display: evDraft?.isNew || locked ? "none" : "" }} onClick={deleteEvent}>
            {evDraft?.repeat && evDraft.repeat !== "none" ? "Delete series" : "Delete"}
          </button>
          <button className="btn btn-s btn-sm" id="evCancel" onClick={closeEvent}>
            {locked ? "Close" : "Cancel"}
          </button>
          <button className="btn btn-a btn-sm" id="evSave" style={{ display: locked ? "none" : "" }} onClick={save}>
            Save
          </button>
        </div>
      </div>
    </div>
  );
}

const STATUS_OPTIONS: [TaskStatus, string][] = [
  ["NOT_STARTED", "Not started"],
  ["IN_PROGRESS", "In progress"],
  ["DONE", "Done"],
];
const LIST_NAMES = Object.keys(LIST_COLORS) as ListName[];

function TaskDialog() {
  const { taskDraft, closeTaskDialog, saveTaskDialog, delTask, s } = useFern();
  const open = !!taskDraft;
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [list, setList] = useState<ListName>("Personal");
  const [status, setStatus] = useState<TaskStatus>("NOT_STARTED");
  const [remind, setRemind] = useState<ReminderSetting>({ leads: [], atMinutes: null });
  // Until the person touches the Remind me row, setting a time turns on "At the time" for them.
  const [remindTouched, setRemindTouched] = useState(false);
  const [remindDirty, setRemindDirty] = useState(false);
  const { saveFor, rulesFor, loaded } = useReminderRules();
  const name = useRef<HTMLInputElement>(null);
  const taskBox = useRef<HTMLDivElement>(null);
  useModal(taskBox, open);

  useEffect(() => {
    if (!taskDraft) return;
    /* eslint-disable react-hooks/set-state-in-effect -- load the draft into the form when the dialog opens */
    setTitle(taskDraft.title);
    setDescription(taskDraft.description ?? "");
    setDate(taskDraft.date ?? "");
    setTime(taskDraft.time != null ? `${String(Math.floor(taskDraft.time / 60)).padStart(2, "0")}:${String(taskDraft.time % 60).padStart(2, "0")}` : "");
    setList(taskDraft.list ?? (s.list === "all" ? "Personal" : s.list));
    setStatus(taskDraft.status ?? "NOT_STARTED");
    setRemind(taskDraft.id ? rulesToSetting(rulesFor("TASK", taskDraft.id)) : { leads: taskDraft.time != null ? [0] : [], atMinutes: null });
    setRemindTouched(!!taskDraft.id);
    setRemindDirty(false);
    /* eslint-enable react-hooks/set-state-in-effect */
    const t = setTimeout(() => name.current?.focus(), 20);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only reset when a new draft opens
  }, [taskDraft]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- show reminders that finished loading after the dialog opened
    if (loaded && taskDraft?.id && !remindDirty) setRemind(rulesToSetting(rulesFor("TASK", taskDraft.id)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when loading finishes
  }, [loaded]);

  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !inPopup(e)) closeTaskDialog();
    };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, [open, closeTaskDialog]);

  const save = () => {
    if (!title.trim()) {
      name.current?.focus();
      return;
    }
    const [h, m] = time ? time.split(":").map(Number) : [0, 0];
    const minutes = date && time ? h * 60 + m : null;
    const setting = date ? normalizeSetting(remind, minutes == null) : { leads: [], atMinutes: null };
    saveTaskDialog(
      { title, description, date: date || null, time: minutes, list, status },
      (taskDraft?.id && remindDirty) || (!taskDraft?.id && setting.leads.length) ? (id) => void saveFor("TASK", id, setting, minutes == null) : undefined,
    );
  };
  const changeTime = (v: string) => {
    setTime(v);
    if (!remindTouched) {
      setRemind(v ? { leads: [0], atMinutes: null } : { leads: [], atMinutes: null });
      setRemindDirty(true);
    }
  };
  const taskMinutes = date && time ? Number(time.split(":")[0]) * 60 + Number(time.split(":")[1]) : null;

  return (
    <div
      className={"scrim" + (open ? " open" : "")}
      id="taskScrim"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closeTaskDialog();
      }}
    >
      <div className="dlg ntask" role="dialog" aria-modal="true" aria-label={taskDraft?.id ? "Edit task" : "New task"} ref={taskBox}>
        <input
          id="taskName"
          className="nt-title"
          ref={name}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              save();
            }
          }}
          autoComplete="off"
          placeholder="New task"
          aria-label="Task"
        />
        <textarea
          id="taskDesc"
          className="nt-desc"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Add a description…"
          aria-label="Description"
          rows={3}
          maxLength={5000}
        />
        <div className="nt-props">
          <div className="nt-row">
            <label className="nt-k" htmlFor="taskDate">
              <Icon n="cal" />
              Due date
            </label>
            <div className="nt-v">
              <DateChoice id="taskDate" value={date} onChange={setDate} placeholder="No date" />
              {date && (
                <button className="nt-x" type="button" aria-label="Clear date" onClick={() => { setDate(""); changeTime(""); }}>
                  <Icon n="x" />
                </button>
              )}
            </div>
          </div>
          <div className={"nt-row" + (date ? "" : " off")}>
            <label className="nt-k" htmlFor="taskTime">
              <Icon n="clock" />
              Time
            </label>
            <div className="nt-v">
              <TimeChoice id="taskTime" value={time ? fromHhmm(time) : null} disabled={!date} onChange={(m) => changeTime(toHhmm(m))} />
              {time && (
                <button className="nt-x" type="button" aria-label="Clear time" onClick={() => changeTime("")}>
                  <Icon n="x" />
                </button>
              )}
            </div>
          </div>
          <RemindField idPrefix="taskRemind" value={remind} onChange={(v) => { setRemind(v); setRemindTouched(true); setRemindDirty(true); }} ymd={date || null} minutes={taskMinutes} type="TASK" disabled={!date || !loaded} />
          <div className="nt-row">
            <span className="nt-k" id="taskStatusLabel">
              <Icon n="spark" />
              Status
            </span>
            <div className="nt-v lp-row" role="radiogroup" aria-labelledby="taskStatusLabel">
              {STATUS_OPTIONS.map(([v, label]) => (
                <label key={v} className={"lp st-" + v.toLowerCase() + (status === v ? " on" : "")}>
                  <input type="radio" name="taskStatus" value={v} checked={status === v} onChange={() => setStatus(v)} />
                  {label}
                </label>
              ))}
            </div>
          </div>
          <div className="nt-row">
            <span className="nt-k" id="taskListLabel">
              <Icon n="tasks" />
              List
            </span>
            <div className="nt-v lp-row" role="radiogroup" aria-labelledby="taskListLabel">
              {LIST_NAMES.map((l) => (
                <label key={l} className={"lp" + (list === l ? " on" : "")}>
                  <input type="radio" name="taskList" value={l} checked={list === l} onChange={() => setList(l)} />
                  <span className="dot" style={{ background: LIST_COLORS[l] }} />
                  {l}
                </label>
              ))}
            </div>
          </div>
        </div>
        <div className="dact">
          {taskDraft?.id && (
            <button
              className="btn btn-s btn-sm del"
              type="button"
              onClick={() => {
                delTask(taskDraft.id!);
                closeTaskDialog();
              }}
            >
              Delete
            </button>
          )}
          <button className="btn btn-s btn-sm" id="taskCancel" onClick={closeTaskDialog}>
            Cancel
          </button>
          <button className="btn btn-a btn-sm" id="taskSave" onClick={save}>
            {taskDraft?.id ? "Save" : "Add task"}
          </button>
        </div>
      </div>
    </div>
  );
}
