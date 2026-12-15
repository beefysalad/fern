"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  addPassword, editPassword, fetchPasswordVault, rekeyPasswords, removePassword, requestPasswordReset, resetPasswords, setupPasswords,
} from "@/app/actions/passwords";
import { masterPasswordProblem, parseRecoveryKey, unlockWithPassword, unlockWithRecovery } from "@/lib/fern/passwords/crypto";
import { prepareRekey, prepareSetup, type PasswordsApi } from "@/lib/fern/passwords/flows";
import type { Unlocked } from "@/lib/fern/passwords/session";
import { LIMITS, type VaultRecord, type WriteResult } from "@/lib/fern/passwords/types";
import { Icon } from "../../icon";
import { escapeCloses, PwIcon, SECRET_FIELD, useInlineFocus } from "./entry-sheet";
import { RecoveryKeyStep } from "./recovery-key";

export const passwordsApi: PasswordsApi = {
  load: fetchPasswordVault,
  setup: setupPasswords,
  add: addPassword,
  edit: editPassword,
  remove: removePassword,
  rekey: rekeyPasswords,
};

export const UNLOCK_FAILED = "Could not unlock: check your password, or use your recovery key";
export const OFFLINE = "Could not reach Fern. Check your connection and try again.";
const KEY_MISMATCH = "That key does not match the one shown. Check each group and try again.";
const STALE_REKEY = "Nothing was changed: a saved password could not be read, or something changed on another device. Reload the page and try again.";
const AMBIGUOUS = "Could not confirm whether the change was saved. Try your new password or recovery key";
const CHANGED_LOCKED = "Master password changed. Unlock with your new password.";
const SETUP_LOCKED = "Passwords is set up. Unlock with your new master password.";
const KEY_TYPO = "That recovery key has a typo. Check each group of 4.";

/** What the gate screens and key sections need from the page. */
export type GateCtx = {
  userId: string;
  /** Call before an await; the returned check is false once the page has locked since. */
  watch: () => () => boolean;
  /** Loads the vault, unlocks it with this master password and shows the list. Returns a message on failure. */
  finish: (masterPassword: string, done?: string) => Promise<string | null>;
  /** Setup and recovery only: false (and the screen wiped) once idle too long; otherwise extends their deadline. */
  live: () => boolean;
  /** Setup and recovery only: a secret is now on screen, so start their idle deadline. */
  arm: () => void;
  /** A rotation committed: drop the old keys now, before anything can use them. */
  retire: () => void;
  /** Someone changed the vault elsewhere: discard prepared work and typed secrets, reload, and say so. */
  stale: () => void;
  /** The session or the keys are gone: lock, with this message. */
  lost: (message: string) => void;
  /** A write committed after the page locked: say so (no secret) if this screen is still showing, and reload. */
  late: (message: string) => void;
};

type Prepared = { recoveryKey: string; confirm: (typed: string) => Promise<WriteResult | "mismatch"> };

function masterMessage(password: string): string {
  const problem = masterPasswordProblem(password);
  if (problem === "short") return `Use at least ${LIMITS.masterMin} characters (${[...password].length} so far).`;
  if (problem === "long") return `Use at most ${LIMITS.masterMax} characters.`;
  if (problem === "common") return "That one is too easy to guess, or has a character that cannot be saved. Try a short phrase only you would think of.";
  return "";
}
const same = (a: string, b: string) => a.normalize("NFC") === b.normalize("NFC");
const masterReady = (first: string, second: string) => !masterPasswordProblem(first) && same(first, second);

function isWholeKey(text: string): boolean {
  const bytes = parseRecoveryKey(text);
  bytes?.fill(0);
  return bytes !== null;
}

/**
 * Finishes a setup or rotation once the new recovery key is confirmed: a message to show (the prepared operation is
 * kept, so the same write can be retried safely), or null once the screen has been moved on.
 */
async function finishRekey(ctx: GateCtx, prepared: Prepared, typed: string, masterPassword: string, done: string, late: string): Promise<string | null> {
  const still = ctx.watch();
  let result: WriteResult | "mismatch";
  try {
    result = await prepared.confirm(typed);
  } catch {
    // flows.ts already asked the server whether the write landed and could not tell.
    return still() ? AMBIGUOUS : null;
  }
  if (!still()) {
    // Locked meanwhile: never unlock with the password captured before the lock. Stay locked; just say what happened.
    if (result === "ok") ctx.late(late);
    return null;
  }
  if (result === "mismatch") return KEY_MISMATCH;
  if (result === "ok") {
    // The old proof and key epoch are dead: drop them, then unlock again under the new keys before anything else.
    ctx.retire();
    const message = await ctx.finish(masterPassword, done);
    if (message) ctx.lost(late);
    return null;
  }
  if (result === "stale" || result === "exists") { ctx.stale(); return null; }
  if (result === "denied" || result === "missing") { ctx.lost("Your passwords changed on another device. Unlock again."); return null; }
  return "Fern could not save that change. Try again.";
}

/** A new master password, typed twice, with its problems shown while typing. */
function MasterFields({ first, second, onFirst, onSecond, label, live, locked }: {
  first: string; second: string; onFirst: (v: string) => void; onSecond: (v: string) => void; label: string; live: () => boolean;
  /** Frozen while keys are being made, so the password that is committed is the one that was submitted. */
  locked?: boolean;
}) {
  const uid = useId();
  const [show, setShow] = useState(false);
  const message = first ? masterMessage(first) : "";
  const mismatch = second !== "" && !same(first, second);
  return (
    <>
      <div className="vault-field">
        <label htmlFor={uid + "-a"}>{label}</label>
        <div className="pw-secret">
          <input
            id={uid + "-a"} className="vault-text" type={show ? "text" : "password"} value={first} {...SECRET_FIELD} autoComplete="new-password"
            aria-invalid={!!message} aria-describedby={uid + "-ah"} readOnly={locked} onChange={(e) => onFirst(e.target.value)}
          />
          <button type="button" className="pw-eye" onClick={() => { if (show) setShow(false); else if (live()) setShow(true); }} aria-pressed={show} aria-label={show ? "Hide passwords" : "Show passwords"}>
            <PwIcon n={show ? "eye-off" : "eye"} />
          </button>
        </div>
        <p className={"vault-field-hint" + (message ? " err" : "")} id={uid + "-ah"} aria-live="polite">
          {message || `At least ${LIMITS.masterMin} characters. Spaces count.`}
        </p>
      </div>
      <div className="vault-field">
        <label htmlFor={uid + "-b"}>Type it again</label>
        <input
          id={uid + "-b"} className="vault-text" type={show ? "text" : "password"} value={second} {...SECRET_FIELD} autoComplete="new-password"
          aria-invalid={mismatch} aria-describedby={uid + "-bh"} readOnly={locked} onChange={(e) => onSecond(e.target.value)}
        />
        <p className={"vault-field-hint" + (mismatch ? " err" : "")} id={uid + "-bh"} aria-live="polite">{mismatch ? "The two do not match yet." : ""}</p>
      </div>
    </>
  );
}

function GateCard({ title, children }: { title: string; children: React.ReactNode }) {
  const uid = useId();
  return (
    <section className="pw-gate" aria-labelledby={uid}>
      <span className="pw-gate-icon" aria-hidden="true"><PwIcon n="lock" /></span>
      <h2 id={uid}>{title}</h2>
      {children}
    </section>
  );
}

/** First visit: choose a master password, then save and confirm the recovery key. Nothing is sent until then. */
export function SetupGate({ ctx }: { ctx: GateCtx }) {
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  // The password the keys were made from. Confirming always commits this one, whatever the fields say by then.
  const submitted = useRef("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const start = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !masterReady(first, second)) return;
    submitted.current = first;
    const still = ctx.watch();
    setBusy(true);
    setError("");
    try {
      const next = await prepareSetup(ctx.userId, first);
      if (still()) {
        setPrepared(next);
        ctx.arm();
      }
    } catch {
      if (still()) setError("Could not make your keys in this browser. Try again.");
    }
    setBusy(false);
  };
  const confirm = async (typed: string): Promise<string | null> => {
    if (!prepared) return null;
    return finishRekey(ctx, prepared, typed, submitted.current, "Passwords is ready. Keep your recovery key safe.", SETUP_LOCKED);
  };

  if (prepared) {
    return (
      <GateCard title="Save your recovery key">
        <RecoveryKeyStep
          recoveryKey={prepared.recoveryKey} action="Finish setup" onConfirm={confirm} onCancel={() => setPrepared(null)} live={ctx.live} watch={ctx.watch}
          intro="If you forget your master password, this key is the only other way in. Copy it or print it, and keep it somewhere safe outside Fern."
        />
      </GateCard>
    );
  }
  return (
    <GateCard title="Only you can read these.">
      <p className="pw-gate-s">Choose a master password. A short phrase you will remember works well.</p>
      <form className="pw-gate-f" onSubmit={start} noValidate autoComplete="off">
        <MasterFields first={first} second={second} onFirst={(v) => { setFirst(v); setError(""); }} onSecond={setSecond} label="Master password" live={ctx.live} locked={busy} />
        {error && <p className="vault-field-err" role="alert">{error}</p>}
        <button type="submit" className="pw-btn pw-btn-p pw-wide" disabled={busy || !masterReady(first, second)}>{busy ? "Making your keys" : "Continue"}</button>
        <p className="pw-fine">Fern never sees this password and cannot reset it. Next you will save a recovery key.</p>
      </form>
    </GateCard>
  );
}

/** Locked: the master password, or the recovery key plus a new master password. */
export function UnlockGate({ ctx, vault, onReset }: { ctx: GateCtx; vault: VaultRecord; onReset: () => void }) {
  const uid = useId();
  const [mode, setMode] = useState<"password" | "recover">("password");
  const [password, setPassword] = useState("");
  const [key, setKey] = useState("");
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  // The password the keys were made from. Confirming always commits this one, whatever the fields say by then.
  const submitted = useRef("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const keyTypo = key.replace(/[\s-]/g, "").length >= 36 && !isWholeKey(key);

  const unlock = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !password) return;
    setBusy(true);
    setError("");
    const message = await ctx.finish(password);
    if (message) { setError(message); setBusy(false); }
  };
  const recover = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!isWholeKey(key)) return setError(keyTypo ? KEY_TYPO : "Type or paste the whole recovery key, all 9 groups.");
    if (!masterReady(first, second)) return;
    submitted.current = first;
    const still = ctx.watch();
    setBusy(true);
    setError("");
    let unlocked: Unlocked;
    try {
      const open = await unlockWithRecovery(ctx.userId, vault, key);
      unlocked = { ...open, userId: ctx.userId, vault };
    } catch {
      if (still()) { setError("That recovery key did not open your passwords. Check it and try again."); setBusy(false); }
      return;
    }
    if (!still()) return;
    try {
      const next = await prepareRekey(passwordsApi, unlocked, first);
      if (!still()) return;
      if (next === "stale") setError(STALE_REKEY);
      else {
        setPrepared(next);
        ctx.arm();
      }
    } catch {
      // The key was right; loading or encrypting failed.
      if (still()) setError(OFFLINE);
    }
    setBusy(false);
  };
  const switchMode = (next: "password" | "recover") => {
    if (busy) return; // keys for the submitted password are still being made
    setMode(next);
    setError("");
    setPassword("");
    setKey("");
    setFirst("");
    setSecond("");
  };

  if (prepared) {
    return (
      <GateCard title="Save your new recovery key">
        <RecoveryKeyStep
          recoveryKey={prepared.recoveryKey} action="Save new password" onCancel={() => setPrepared(null)} live={ctx.live} watch={ctx.watch}
          onConfirm={(typed) => finishRekey(ctx, prepared, typed, submitted.current, "Master password changed. Keep the new recovery key safe.", CHANGED_LOCKED)}
          intro="Your old recovery key stops working once you confirm this one. Copy it or print it, and keep it somewhere safe outside Fern."
        />
      </GateCard>
    );
  }
  if (mode === "recover") {
    return (
      <GateCard title="Use your recovery key">
        <p className="pw-gate-s">Enter the key you saved, then choose a new master password.</p>
        <form className="pw-gate-f" onSubmit={recover} noValidate autoComplete="off">
          <div className="vault-field">
            <label htmlFor={uid + "-k"}>Recovery key</label>
            <input
              id={uid + "-k"} className="vault-text pw-mono" value={key} {...SECRET_FIELD} autoCapitalize="characters" placeholder="XXXX-XXXX-XXXX-…"
              aria-invalid={keyTypo} aria-describedby={uid + "-kh"} readOnly={busy} onChange={(e) => { setKey(e.target.value); setError(""); }}
            />
            <p className={"vault-field-hint" + (keyTypo ? " err" : "")} id={uid + "-kh"}>{keyTypo ? KEY_TYPO : "All 9 groups. Capitals and dashes are optional."}</p>
          </div>
          <MasterFields first={first} second={second} onFirst={(v) => { setFirst(v); setError(""); }} onSecond={setSecond} label="New master password" live={ctx.live} locked={busy} />
          {error && <p className="vault-field-err" role="alert">{error}</p>}
          <button type="submit" className="pw-btn pw-btn-p pw-wide" disabled={busy || !masterReady(first, second) || !key}>{busy ? "Checking" : "Continue"}</button>
          <div className="pw-links">
            <button type="button" className="pw-link" disabled={busy} onClick={() => switchMode("password")}>Use my master password</button>
          </div>
        </form>
      </GateCard>
    );
  }
  return (
    <GateCard title="Passwords are locked">
      <p className="pw-gate-s">Enter your master password to see them.</p>
      <form className="pw-gate-f" onSubmit={unlock} noValidate autoComplete="off">
        <div className="vault-field">
          <label htmlFor={uid + "-p"}>Master password</label>
          <input
            id={uid + "-p"} className="vault-text" type="password" value={password} {...SECRET_FIELD} autoComplete="new-password"
            aria-invalid={!!error} aria-describedby={error ? uid + "-pe" : undefined} onChange={(e) => { setPassword(e.target.value); setError(""); }}
          />
        </div>
        {error && <p className="vault-field-err" id={uid + "-pe"} role="alert">{error}</p>}
        <button type="submit" className="pw-btn pw-btn-p pw-wide" disabled={busy || !password}>{busy ? "Unlocking" : "Unlock"}</button>
        <div className="pw-links">
          <button type="button" className="pw-link" disabled={busy} onClick={() => switchMode("recover")}>Forgot it? Use your recovery key</button>
          <button type="button" className="pw-link pw-link-bad" onClick={onReset}>Lost both? Delete everything and start over</button>
        </div>
      </form>
    </GateCard>
  );
}

/** A section that takes the list's place (no modal), with a way back. Escape goes back too. */
function Section({ title, onClose, locked, children }: { title: string; onClose: () => void; locked?: boolean; children: React.ReactNode }) {
  const uid = useId();
  const box = useRef<HTMLElement>(null);
  useInlineFocus(box, "input");
  return (
    <section ref={box} className="pw-section" aria-labelledby={uid} onKeyDown={escapeCloses(onClose)}>
      <div className="pw-section-head">
        <button type="button" className="pw-back" onClick={onClose} disabled={locked}><Icon n="chevl" />Back</button>
        <h2 id={uid}>{title}</h2>
      </div>
      {children}
    </section>
  );
}

/** Unlocked: change the master password. Every entry is encrypted again under new keys in one write. */
export function ChangeMasterPanel({ ctx, current, onClose }: { ctx: GateCtx; current: () => Unlocked | null; onClose: () => void }) {
  const uid = useId();
  // Unlocked here, so the vault's own idle deadline applies.
  const live = () => current() !== null;
  const [old, setOld] = useState("");
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  // The password the keys were made from. Confirming always commits this one, whatever the fields say by then.
  const submitted = useRef("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const start = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !old || !masterReady(first, second)) return;
    const unlocked = current();
    if (!unlocked) return;
    submitted.current = first;
    const still = ctx.watch();
    setBusy(true);
    setError("");
    try {
      // The current password is asked again, so an unattended unlocked screen cannot change it.
      const check = await unlockWithPassword(unlocked.userId, unlocked.vault, old);
      if (!still()) return;
      if (check.proof !== unlocked.proof) throw new Error("other vault");
    } catch {
      if (still()) { setError("That is not your current master password."); setBusy(false); }
      return;
    }
    try {
      const next = await prepareRekey(passwordsApi, unlocked, first);
      if (!still()) return;
      if (next === "stale") setError(STALE_REKEY);
      else setPrepared(next);
    } catch {
      if (still()) setError(OFFLINE);
    }
    setBusy(false);
  };

  return (
    <Section title={prepared ? "Save your new recovery key" : "Change master password"} onClose={onClose}>
      {prepared ? (
        <RecoveryKeyStep
          recoveryKey={prepared.recoveryKey} action="Save new password" onCancel={() => setPrepared(null)} live={live} watch={ctx.watch}
          onConfirm={(typed) => finishRekey(ctx, prepared, typed, submitted.current, "Master password changed. Keep the new recovery key safe.", CHANGED_LOCKED)}
          intro="Your old password and old recovery key stop working once you confirm this key. Copy it or print it."
        />
      ) : (
        <form className="pw-gate-f" onSubmit={start} noValidate autoComplete="off">
          <div className="vault-field">
            <label htmlFor={uid + "-o"}>Current master password</label>
            <input
              id={uid + "-o"} className="vault-text" type="password" value={old} {...SECRET_FIELD} autoComplete="new-password"
              aria-invalid={!!error} readOnly={busy} onChange={(e) => { setOld(e.target.value); setError(""); }}
            />
          </div>
          <MasterFields first={first} second={second} onFirst={(v) => { setFirst(v); setError(""); }} onSecond={setSecond} label="New master password" live={live} locked={busy} />
          {error && <p className="vault-field-err" role="alert">{error}</p>}
          <div className="vault-sheet-act">
            <button type="button" className="vault-ghost" onClick={onClose}>Cancel</button>
            <button type="submit" className="vault-primary" disabled={busy || !old || !masterReady(first, second)}>{busy ? "Working" : "Continue"}</button>
          </div>
        </form>
      )}
    </Section>
  );
}

/** Lost both secrets: prove who you are to Fern again, type DELETE, and everything is removed. */
export function ResetPanel({ ctx, vaultId, onClose, onDone }: { ctx: GateCtx; vaultId: string; onClose: () => void; onDone: () => void }) {
  const uid = useId();
  const [fernPassword, setFernPassword] = useState("");
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ready = typed === "DELETE";
  // Closing the panel (Cancel, Back, Escape) must stop a reset that is still waiting to be sent.
  const open = useRef(true);
  const sent = useRef(false);
  const [sentNow, setSentNow] = useState(false);
  // Invalidate before closing, not in the passive cleanup, so a grant that resolves in between cannot send the delete.
  const close = () => {
    if (sent.current) return;
    open.current = false;
    onClose();
  };
  useEffect(() => {
    open.current = true;
    return () => { open.current = false; };
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !ready) return;
    const watching = ctx.watch();
    const still = () => open.current && watching();
    let dispatched = false;
    setBusy(true);
    setError("");
    try {
      const grant = await requestPasswordReset(fernPassword || undefined);
      if (!still()) return;
      if (!grant.ok) {
        setError(
          grant.reason === "limited" ? "Too many tries. Wait 15 minutes, then try again."
            : grant.reason === "missing" ? "There is nothing to delete. Reload the page."
              : "Fern could not confirm it is you. Check your Fern password, or sign out and sign in again with Google, then come back within 5 minutes.",
        );
        setBusy(false);
        return;
      }
      sent.current = true;
      setSentNow(true); // from here the delete is on its way, so closing the panel no longer cancels it
      dispatched = true;
      const result = await resetPasswords({ grant: grant.grant, vaultId });
      // The delete is committed: finish even if the panel was replaced meanwhile, as long as the session is the same one.
      if (!watching()) return;
      if (result === "ok") return onDone();
      setError("Could not delete. Reload the page and try again.");
    } catch {
      // A lost response after the delete was sent may still have deleted everything: lock and reload to find out.
      if (dispatched && watching()) return onDone();
      if (still()) setError(OFFLINE);
    }
    sent.current = false;
    setSentNow(false);
    setBusy(false);
  };

  return (
    <Section title="Delete everything and start over" onClose={close} locked={sentNow}>
      <form className="pw-gate-f" onSubmit={submit} noValidate>
        <p className="pw-warn pw-warn-bad" role="note">
          <PwIcon n="alert" />
          <span>This deletes every saved password, your master password and your recovery key. It cannot be undone.</span>
        </p>
        <div className="vault-field">
          <label htmlFor={uid + "-f"}>Your Fern password</label>
          <input
            id={uid + "-f"} className="vault-text" type="password" value={fernPassword} autoComplete="current-password"
            aria-describedby={uid + "-fh"} onChange={(e) => { setFernPassword(e.target.value); setError(""); }}
          />
          <p className="vault-field-hint" id={uid + "-fh"}>
            The one you sign in to Fern with. Signed in with Google? Sign out, sign in again with Google, then come back within 5 minutes and leave this empty.
          </p>
        </div>
        <div className="vault-field">
          <label htmlFor={uid + "-d"}>Type DELETE to confirm</label>
          <input
            id={uid + "-d"} className="vault-text pw-mono" value={typed} {...SECRET_FIELD} autoCapitalize="characters"
            onChange={(e) => { setTyped(e.target.value); setError(""); }}
          />
        </div>
        {error && <p className="vault-field-err" role="alert">{error}</p>}
        <div className="vault-sheet-act">
          <button type="button" className="vault-ghost" onClick={close} disabled={sentNow}>Cancel</button>
          <button type="submit" className="pw-danger" disabled={busy || !ready}>{busy ? "Deleting" : "Delete everything"}</button>
        </div>
      </form>
    </Section>
  );
}
