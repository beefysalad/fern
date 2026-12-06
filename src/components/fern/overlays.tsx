"use client";

import { useEffect, useRef, useState } from "react";
import { fmt } from "@/lib/fern/utils";
import type { EventKind } from "@/lib/fern/types";
import { Icon } from "./icon";
import { palItems, useFern } from "./store";

export function Overlays() {
  return (
    <>
      <Palette />
      <EventDialog />
      <Toast />
    </>
  );
}

function Toast() {
  const { toastMsg, toastShow } = useFern();
  return (
    <div id="toast" className={toastShow ? "show" : ""} role="status">
      {toastMsg}
    </div>
  );
}

function Palette() {
  const { palOpen, closePal, palRun, getToday } = useFern();
  const [q, setQ] = useState("");
  const [idx, setIdx] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  // reset and focus each time the palette opens
  useEffect(() => {
    if (!palOpen) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the palette on open
    setQ("");
    setIdx(0);
    const t = setTimeout(() => input.current?.focus(), 20);
    return () => clearTimeout(t);
  }, [palOpen]);

  const items = palOpen ? palItems(q, getToday() || undefined) : [];
  const cur = Math.min(idx, items.length - 1);

  useEffect(() => {
    if (!palOpen) return;
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape") closePal();
      else if (e.key === "ArrowDown") {
        e.preventDefault();
        setIdx((i) => (items.length ? (Math.min(i, items.length - 1) + 1) % items.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setIdx((i) => (items.length ? (Math.min(i, items.length - 1) - 1 + items.length) % items.length : 0));
      } else if (e.key === "Enter") {
        e.preventDefault();
        palRun(items[cur]);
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
      <div className="pal" role="dialog" aria-label="Quick capture">
        <input
          id="palIn"
          ref={input}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setIdx(0);
          }}
          placeholder="Add a task or jump to a page. Try: call mom tomorrow 6pm"
          autoComplete="off"
        />
        <ul id="palList">
          {items.map((it, i) => (
            <li key={it.label} className={i === cur ? "on" : ""} onClick={() => palRun(it)}>
              <Icon n={it.k === "add" ? "plus" : it.k === "theme" ? "moon" : "back"} />
              {it.label}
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

const START_OPTIONS = (() => {
  const o: number[] = [];
  for (let m = 360; m <= 1290; m += 30) o.push(m);
  return o;
})();

function EventDialog() {
  const { evDraft, closeEvent, saveEvent, deleteEvent } = useFern();
  const open = !!evDraft;
  const [title, setTitle] = useState("");
  const [start, setStart] = useState("540");
  const [dur, setDur] = useState("60");
  const [kind, setKind] = useState<EventKind>("meeting");
  const name = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!evDraft) return;
    /* eslint-disable react-hooks/set-state-in-effect -- load the draft into the form when the dialog opens */
    setTitle(evDraft.title);
    setStart(String(evDraft.start));
    setDur(String(evDraft.dur));
    setKind(evDraft.kind);
    /* eslint-enable react-hooks/set-state-in-effect */
    const t = setTimeout(() => name.current?.focus(), 20);
    return () => clearTimeout(t);
  }, [evDraft]);

  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeEvent();
    };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, [open, closeEvent]);

  const save = () => saveEvent({ title: title.trim() || "New event", start: +start, dur: +dur, kind });

  return (
    <div
      className={"scrim" + (open ? " open" : "")}
      id="evScrim"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closeEvent();
      }}
    >
      <div className="dlg" role="dialog" aria-label="Event">
        <h3 id="evHead">{evDraft?.isNew === false ? "Edit event" : "New event"}</h3>
        <label className="fld" htmlFor="evName">
          Title
          <input
            id="evName"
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
            placeholder="What is happening?"
          />
        </label>
        <div className="frow">
          <label className="fld" htmlFor="evStart">
            Starts
            <select id="evStart" value={start} onChange={(e) => setStart(e.target.value)}>
              {START_OPTIONS.map((m) => (
                <option key={m} value={m}>
                  {fmt(m)}
                </option>
              ))}
            </select>
          </label>
          <label className="fld" htmlFor="evDur">
            Length
            <select id="evDur" value={dur} onChange={(e) => setDur(e.target.value)}>
              <option value="30">30 min</option>
              <option value="60">1 hour</option>
              <option value="90">1.5 hours</option>
              <option value="120">2 hours</option>
            </select>
          </label>
        </div>
        <label className="fld" htmlFor="evKind">
          Type
          <select id="evKind" value={kind} onChange={(e) => setKind(e.target.value as EventKind)}>
            <option value="meeting">Meeting</option>
            <option value="focus">Focus time</option>
            <option value="personal">Personal</option>
          </select>
        </label>
        <div className="dact">
          <button className="btn btn-s btn-sm del" id="evDel" style={{ display: evDraft?.isNew ? "none" : "" }} onClick={deleteEvent}>
            Delete
          </button>
          <button className="btn btn-s btn-sm" id="evCancel" onClick={closeEvent}>
            Cancel
          </button>
          <button className="btn btn-a btn-sm" id="evSave" onClick={save}>
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
