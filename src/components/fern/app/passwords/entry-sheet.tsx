"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { BRANDS } from "@/lib/fern/brands";
import { entryProblem } from "@/lib/fern/passwords/crypto";
import { LIMITS, type Entry } from "@/lib/fern/passwords/types";
import type { Row } from "@/lib/fern/passwords/flows";
import { BrandMark } from "../../brand-mark";
import { Icon } from "../../icon";

/**
 * Keeps browsers and password managers from filling, saving or correcting a field here. Password-type
 * fields also set autoComplete="new-password", the one value browsers honour for not filling in a saved login.
 */
export const SECRET_FIELD = {
  autoComplete: "off",
  autoCorrect: "off",
  autoCapitalize: "off",
  spellCheck: false,
  "data-1p-ignore": "",
  "data-lpignore": "true",
  "data-bwignore": "",
  "data-form-type": "other",
} as const;

const PATHS: Record<string, ReactNode> = {
  lock: <><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 018 0v3" /></>,
  eye: <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>,
  "eye-off": <><path d="M10.6 5.1A10 10 0 0112 5c6.5 0 10 7 10 7a17 17 0 01-2.6 3.5M6.6 6.6C3.7 8.4 2 12 2 12s3.5 7 10 7a9.6 9.6 0 005.4-1.6" /><path d="M9.9 9.9a3 3 0 004.2 4.2M3 3l18 18" /></>,
  copy: <><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15H4a1 1 0 01-1-1V4a1 1 0 011-1h10a1 1 0 011 1v1" /></>,
  print: <><path d="M6 9V3h12v6" /><rect x="3" y="9" width="18" height="8" rx="2" /><path d="M6 14h12v7H6z" /></>,
  alert: <><path d="M12 3l10 18H2z" /><path d="M12 10v4M12 17.5v.01" /></>,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  key: <><circle cx="8" cy="15" r="4" /><path d="M10.8 12.2L20 3M16 7l3 3M14 9l2 2" /></>,
};

/** Icons this page needs that Fern's shared set does not have. */
export function PwIcon({ n }: { n: keyof typeof PATHS }) {
  return <svg className="i" viewBox="0 0 24 24" aria-hidden="true">{PATHS[n]}</svg>;
}

/** Logos offered as one tap when adding. */
const QUICK = [...BRANDS.filter((b) => b.group === "Accounts").map((b) => b.name), "Netflix", "Spotify", "GitHub"];

export function entryMessage(problem: ReturnType<typeof entryProblem>): string {
  if (problem === "name") return `Give it a name, up to ${LIMITS.name} characters.`;
  if (problem === "password") return `Enter the password, up to ${LIMITS.password} characters.`;
  if (problem === "too-big") return "That is too long to save. Shorten the name or the password.";
  return "";
}

/**
 * For a section that opens inside the page (no modal): focus moves into it, and goes back to whatever opened it
 * when it closes, or to `fallback` when that is gone (a deleted row, an Edit button that was swapped out).
 */
export function useInlineFocus(box: RefObject<HTMLElement | null>, selector: string, fallback?: () => HTMLElement | null) {
  const back = useRef(fallback);
  useEffect(() => { back.current = fallback; });
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const root = box.current;
    // Last resort: the page heading (tabIndex -1), so focus never falls back to the top of the document.
    const heading = root?.closest(".pw")?.querySelector<HTMLElement>("h1") ?? null;
    (root?.querySelector<HTMLElement>(selector) ?? root)?.focus();
    return () => {
      const active = document.activeElement;
      // Only take focus back if it was inside the section (now gone) or nowhere; never steal it from elsewhere.
      if (active && active !== document.body && active.isConnected && !root?.contains(active)) return;
      const target = opener?.isConnected ? opener : back.current?.() ?? heading;
      if (target?.isConnected) target.focus();
    };
  }, [box, selector]);
}

/** Escape closes an inline section without reaching anything behind it. */
export const escapeCloses = (onClose: () => void) => (e: KeyboardEvent) => {
  if (e.key !== "Escape") return;
  e.preventDefault();
  e.stopPropagation();
  onClose();
};

function Reveal({ show, onClick }: { show: boolean; onClick: () => void }) {
  return (
    <button type="button" className="pw-eye" onClick={onClick} aria-pressed={show} aria-label={show ? "Hide password" : "Show password"}>
      <PwIcon n={show ? "eye-off" : "eye"} />
    </button>
  );
}

/**
 * The inline form for adding (no `row`) or editing one saved password. An add form keeps one id for as long as it
 * is open, so a retried save can never make a duplicate. `onSave` returns a message, or null when done.
 */
export function EntryForm({ row, alive, onSave, onCancel, returnFocus, id }: {
  row?: Row;
  alive: () => boolean;
  onSave: (entry: Entry, existing: Row | undefined, newId: string) => Promise<string | null>;
  onCancel: () => void;
  returnFocus?: () => HTMLElement | null;
  id?: string;
}) {
  const uid = useId();
  const box = useRef<HTMLFormElement>(null);
  const [newId] = useState(() => crypto.randomUUID());
  // The row as it was when this form opened. Saving sends this revision, so a list refresh that lands
  // while the form is open can never pair old field values with a newer revision.
  const [base] = useState(row);
  const [name, setName] = useState(row?.name ?? "");
  const [password, setPassword] = useState(row?.password ?? "");
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useInlineFocus(box, "input", returnFocus);

  const entry: Entry = { name: name.trim(), password };
  const problem = entryProblem(entry);
  const reveal = () => {
    if (show) setShow(false);
    else if (alive()) setShow(true);
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (problem) return setError(entryMessage(problem));
    if (base && entry.name === base.name && entry.password === base.password) return onCancel();
    setBusy(true);
    setError("");
    const message = await onSave(entry, base, newId);
    if (message) {
      setError(message);
      setBusy(false);
    }
  };

  return (
    <form
      ref={box} id={id} className={"pw-form" + (row ? " pw-form-edit" : " pw-card")} onSubmit={submit} noValidate autoComplete="off"
      aria-labelledby={uid + "-h"} onKeyDown={escapeCloses(onCancel)}
    >
      <div className="pw-form-head">
        <BrandMark name={name || "?"} size={32} />
        <h2 id={uid + "-h"} className="pw-form-t">{row ? "Edit password" : "Add password"}</h2>
      </div>
      {!row && (
        <div className="pw-quick" role="group" aria-label="Pick a common account">
          {QUICK.map((brand) => (
            <button key={brand} type="button" aria-pressed={name === brand} onClick={() => { setName(brand); setError(""); }}>
              <BrandMark name={brand} size={24} />
              <span>{brand}</span>
            </button>
          ))}
        </div>
      )}
      <div className="vault-field">
        <label htmlFor={uid + "-n"}>Name</label>
        <input
          id={uid + "-n"} className="vault-text" value={name} {...SECRET_FIELD} autoCapitalize="words" placeholder="Netflix, Gmail work, BDO savings"
          aria-invalid={problem === "name" && !!error} onChange={(e) => { setName(e.target.value); setError(""); }}
        />
      </div>
      <div className="vault-field">
        <label htmlFor={uid + "-p"}>Password</label>
        <div className="pw-secret">
          <input
            id={uid + "-p"} className="vault-text pw-mono" type={show ? "text" : "password"} value={password} {...SECRET_FIELD} autoComplete="new-password"
            aria-invalid={problem === "password" && !!error} onChange={(e) => { setPassword(e.target.value); setError(""); }}
          />
          <Reveal show={show} onClick={reveal} />
        </div>
      </div>
      {error && <p className="vault-field-err" role="alert">{error}</p>}
      <div className="vault-sheet-act">
        <button type="button" className="vault-ghost" onClick={onCancel} disabled={busy}>Cancel</button>
        <button type="submit" className="vault-primary" disabled={busy}>{busy ? "Saving" : "Save"}</button>
      </div>
    </form>
  );
}

/**
 * One saved password, opened in place under its row: show or hide, copy, edit, and delete behind an inline
 * confirmation. Every reveal checks `alive` first, because the idle deadline can pass while it is open.
 */
export function RowPanel({ row, id, alive, onCopy, onSave, onDelete, onClose }: {
  row: Row;
  id: string;
  alive: () => boolean;
  onCopy: (row: Row) => void;
  onSave: (entry: Entry, existing: Row | undefined, newId: string) => Promise<string | null>;
  onDelete: (row: Row) => Promise<string | null>;
  onClose: () => void;
}) {
  const uid = useId();
  const box = useRef<HTMLDivElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useState(false);
  const [show, setShow] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useInlineFocus(box, ".pw-eye");

  const reveal = () => {
    if (show) setShow(false);
    else if (alive()) setShow(true);
  };
  const remove = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    const message = await onDelete(row);
    if (message) {
      setError(message);
      setBusy(false);
    }
  };

  if (editing) {
    return (
      <div className="pw-panel-in" id={id}>
        <EntryForm row={row} alive={alive} onSave={onSave} onCancel={() => setEditing(false)} returnFocus={() => editButton.current} />
      </div>
    );
  }
  return (
    <div ref={box} className="pw-panel-in" id={id} onKeyDown={escapeCloses(confirmDelete ? () => setConfirmDelete(false) : onClose)}>
      <span className="vault-label" id={uid + "-pl"}>Password</span>
      <div className="pw-reveal" aria-labelledby={uid + "-pl"} role="group">
        <span className={"pw-reveal-v" + (show ? "" : " masked")} aria-live="polite">
          {show ? row.password : <span aria-label="Hidden">••••••••••</span>}
        </span>
        <Reveal show={show} onClick={reveal} />
        <button type="button" className="pw-eye" onClick={() => onCopy(row)} aria-label="Copy password"><PwIcon n="copy" /></button>
      </div>
      {error && <p className="vault-field-err" role="alert">{error}</p>}
      {confirmDelete ? (
        <div className="pw-confirm" role="group" aria-labelledby={uid + "-dq"}>
          <p id={uid + "-dq"}>Delete &ldquo;{row.name}&rdquo;? This cannot be undone.</p>
          <div className="vault-sheet-act">
            <button type="button" className="vault-ghost" onClick={() => setConfirmDelete(false)} disabled={busy}>Cancel</button>
            <button type="button" className="pw-danger" onClick={() => void remove()} disabled={busy} autoFocus>{busy ? "Deleting" : "Delete"}</button>
          </div>
        </div>
      ) : (
        <div className="vault-sheet-act">
          <button type="button" className="vault-del" disabled={busy} onClick={() => setConfirmDelete(true)}><Icon n="trash" />Delete</button>
          <button ref={editButton} type="button" className="vault-ghost" onClick={() => { if (alive()) { setShow(false); setEditing(true); } }}>
            <Icon n="pen" />Edit
          </button>
          <button type="button" className="vault-primary" onClick={onClose}>Close</button>
        </div>
      )}
    </div>
  );
}
