"use client";

import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { BRANDS } from "@/lib/fern/brands";
import { entryProblem } from "@/lib/fern/passwords/crypto";
import { LIMITS, type Entry } from "@/lib/fern/passwords/types";
import type { Row } from "@/lib/fern/passwords/flows";
import { BrandMark } from "../../brand-mark";
import { Icon } from "../../icon";
import { useSheetFocus } from "../sheet-focus";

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

export type SheetMode = { kind: "add" } | { kind: "view"; row: Row };

/**
 * Adding, viewing, editing and deleting one saved password. Every reveal checks `alive` first,
 * because the idle deadline can pass while the sheet is open. Callbacks return a message, or null when done.
 */
export function EntrySheet({ mode, alive, onCopy, onSave, onDelete, onClose }: {
  mode: SheetMode;
  alive: () => boolean;
  onCopy: (row: Row) => void;
  onSave: (entry: Entry, existing: Row | undefined, newId: string) => Promise<string | null>;
  onDelete: (row: Row) => Promise<string | null>;
  onClose: () => void;
}) {
  const uid = useId();
  const sheet = useRef<HTMLFormElement>(null);
  const row = mode.kind === "view" ? mode.row : undefined;
  // One id per opened "add" sheet, kept across retries, so a retried save can never make a duplicate.
  const [newId] = useState(() => crypto.randomUUID());
  const [editing, setEditing] = useState(mode.kind === "add");
  const [name, setName] = useState(row?.name ?? "");
  const [password, setPassword] = useState(row?.password ?? "");
  const [show, setShow] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useSheetFocus(sheet, onClose);

  const reveal = () => {
    if (show) return setShow(false);
    if (alive()) setShow(true);
  };
  const entry: Entry = { name: name.trim(), password };
  const problem = entryProblem(entry);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editing || busy) return;
    if (problem) return setError(entryMessage(problem));
    if (row && entry.name === row.name && entry.password === row.password) return onClose();
    setBusy(true);
    setError("");
    const message = await onSave(entry, row, newId);
    if (message) {
      setError(message);
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!row || busy) return;
    setBusy(true);
    setError("");
    const message = await onDelete(row);
    if (message) {
      setError(message);
      setBusy(false);
    }
  };
  const startEdit = () => {
    if (!alive()) return;
    setShow(false);
    setEditing(true);
  };

  const title = mode.kind === "add" ? "Add password" : editing ? "Edit password" : row!.name;

  return (
    <div className="vault-scrim pw-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        ref={sheet} className="vault-sheet pw-sheet" role="dialog" aria-modal="true" aria-labelledby={uid + "-h"} tabIndex={-1}
        onSubmit={submit} noValidate autoComplete="off"
      >
        <span className="vault-sheet-grab" aria-hidden="true" />
        <div className="vault-sheet-head">
          <div className="pw-sheet-title">
            <BrandMark name={(editing ? name : row?.name) || "?"} size={40} />
            <h2 id={uid + "-h"}>{title}</h2>
          </div>
          <button type="button" className="vault-sheet-x" onClick={onClose} aria-label="Close"><Icon n="x" /></button>
        </div>

        {editing ? (
          <>
            {mode.kind === "add" && (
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
                <button type="button" className="pw-eye" onClick={reveal} aria-pressed={show} aria-label={show ? "Hide password" : "Show password"}>
                  <PwIcon n={show ? "eye-off" : "eye"} />
                </button>
              </div>
            </div>
          </>
        ) : (
          <div className="vault-field">
            <span className="vault-label" id={uid + "-pl"}>Password</span>
            <div className="pw-reveal" aria-labelledby={uid + "-pl"} role="group">
              <span className={"pw-reveal-v" + (show ? "" : " masked")} aria-live="polite">
                {show ? row!.password : <span aria-label="Hidden">••••••••••</span>}
              </span>
              <button type="button" className="pw-eye" onClick={reveal} aria-pressed={show} aria-label={show ? "Hide password" : "Show password"}>
                <PwIcon n={show ? "eye-off" : "eye"} />
              </button>
              <button type="button" className="pw-eye" onClick={() => onCopy(row!)} aria-label="Copy password">
                <PwIcon n="copy" />
              </button>
            </div>
          </div>
        )}

        {error && <p className="vault-field-err vault-sheet-err" role="alert">{error}</p>}

        {confirmDelete && row ? (
          <div className="pw-confirm" role="group" aria-labelledby={uid + "-dq"}>
            <p id={uid + "-dq"}>Delete &ldquo;{row.name}&rdquo;? This cannot be undone.</p>
            <div className="vault-sheet-act">
              <button type="button" className="vault-ghost" onClick={() => setConfirmDelete(false)} disabled={busy}>Cancel</button>
              <button type="button" className="pw-danger" onClick={() => void remove()} disabled={busy}>{busy ? "Deleting" : "Delete"}</button>
            </div>
          </div>
        ) : (
          <div className="vault-sheet-act">
            {row && (
              <button type="button" className="vault-del" disabled={busy} onClick={() => setConfirmDelete(true)}>
                <Icon n="trash" />Delete
              </button>
            )}
            {editing ? (
              <>
                <button type="button" className="vault-ghost" onClick={onClose} disabled={busy}>Cancel</button>
                <button type="submit" className="vault-primary" disabled={busy}>{busy ? "Saving" : "Save"}</button>
              </>
            ) : (
              <>
                <button type="button" className="vault-ghost" onClick={startEdit}><Icon n="pen" />Edit</button>
                <button type="button" className="vault-primary" onClick={onClose}>Done</button>
              </>
            )}
          </div>
        )}
      </form>
    </div>
  );
}
