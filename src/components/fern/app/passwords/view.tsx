"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { authClient } from "@/lib/auth-client";
import { unlockWithPassword } from "@/lib/fern/passwords/crypto";
import { openRows, saveEntry, type Row } from "@/lib/fern/passwords/flows";
import { announceLock, createUnlockSession, type Unlocked } from "@/lib/fern/passwords/session";
import { LIMITS, type Entry, type VaultRecord, type WriteResult } from "@/lib/fern/passwords/types";
import { BrandMark } from "../../brand-mark";
import { Icon } from "../../icon";
import { PageIntro } from "../../intro/page-intro";
import { useFern } from "../../store";
import { EntryForm, PwIcon, RowPanel } from "./entry-sheet";
import { ChangeMasterPanel, OFFLINE, passwordsApi as api, ResetPanel, SetupGate, UNLOCK_FAILED, UnlockGate, type GateCtx } from "./gate";

type Phase =
  | { kind: "loading" }
  | { kind: "error" }
  /** The server's signed-in account is not the one this screen was built for (a tab left open across a sign-in). */
  | { kind: "other-account" }
  | { kind: "setup" }
  | { kind: "locked"; vault: VaultRecord }
  | { kind: "open"; vaultId: string };

/** What is open inline. One at a time: the add form, one row, or a section that takes the list's place. */
type Panel = null | { kind: "add" } | { kind: "row"; id: string } | { kind: "change" } | { kind: "reset" };

const STALE = "Changed somewhere else. Reloaded.";
const LOST_SESSION = "Locked: Fern could not confirm your session. Unlock to try again.";
const ELSEWHERE = "Your passwords changed on another device. Unlock again.";

/** One person's Passwords. Keyed by user id, so another account never inherits this state. */
export function PasswordsView() {
  const { data } = authClient.useSession();
  const userId = data?.user.id ?? "";
  if (!userId) {
    return (
      <div className="page pw">
        <Head />
        <Skeleton />
      </div>
    );
  }
  return <PasswordsScreen key={userId} userId={userId} />;
}

function Head({ children }: { children?: React.ReactNode }) {
  return (
    <header className="pw-head" data-tour="passwords">
      <div className="pw-head-t">
        <h1 tabIndex={-1}>Passwords</h1>
        <p className="date">Encrypted in your browser before they reach Fern.</p>
      </div>
      {children}
    </header>
  );
}

/**
 * Locking: one `lock()` drops the keys (session.lock) and every readable thing on screen: rows, search,
 * fields, the add form, the open row (and any revealed password or delete confirmation), sections and the
 * recovery screen (all keyed by `epoch`). It runs from the Lock button, the 1-second deadline check, the layout-effect cleanup (Activity hides the page on navigation), pagehide, pageshow from
 * the back/forward cache, a "lock" broadcast from another tab, and any action that fails as if the session
 * were lost. Every await is followed by a generation check, and every reveal and copy checks current() first.
 */
function PasswordsScreen({ userId }: { userId: string }) {
  const { toast } = useFern();
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [rows, setRows] = useState<Row[]>([]);
  const [unreadable, setUnreadable] = useState(0);
  const [search, setSearch] = useState("");
  const [panel, setPanel] = useState<Panel>(null);
  /** Bumped by every lock and unlock, so every field, menu, form, open row and section below starts empty. */
  const [epoch, setEpoch] = useState(0);
  /** Bumped to load the vault record again (after a lock, a reset, a stale write). */
  const [loadTick, setLoadTick] = useState(0);
  /**
   * Setup and recovery hold secrets (typed passwords, a shown recovery key) before any vault is unlocked, so they
   * get their own idle deadline, by the clock. 0 means nothing secret is on screen yet.
   */
  const flowDeadline = useRef(0);
  /** False while hidden by Activity or unmounted: late results then stay silent. */
  const shown = useRef(false);

  const wipe = useCallback(() => {
    setRows([]);
    setUnreadable(0);
    setSearch("");
    setPanel(null);
    setEpoch((e) => e + 1);
    setPhase({ kind: "loading" });
    setLoadTick((t) => t + 1);
  }, []);
  const [session] = useState(() => createUnlockSession({ idleMs: LIMITS.idleMs, now: () => Date.now(), onLock: wipe }));

  const lock = useCallback(() => {
    // The flow deadline is 0 whenever a vault is open, so a lock from session.onLock never needs to clear it.
    flowDeadline.current = 0;
    session.lock();
    wipe();
  }, [session, wipe]);
  const lockWith = useCallback((message: string) => { lock(); toast(message); }, [lock, toast]);
  const watch = useCallback(() => {
    const at = session.generation();
    return () => session.generation() === at;
  }, [session]);
  const alive = useCallback(() => session.current() !== null, [session]);
  /** Checks the setup/recovery deadline first, so a flow that has expired is wiped and never extended. */
  const flowLive = useCallback(() => {
    if (flowDeadline.current && Date.now() >= flowDeadline.current) {
      lock();
      return false;
    }
    return true;
  }, [lock]);
  /** For setup and recovery: false (and everything wiped) once idle too long; otherwise arms or extends the deadline. */
  const flowTouch = useCallback(() => {
    if (!flowLive()) return false;
    flowDeadline.current = Date.now() + LIMITS.idleMs;
    return true;
  }, [flowLive]);

  // Navigating away hides this page with Activity instead of unmounting it: lock in the layout cleanup.
  useLayoutEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
      lock();
    };
  }, [lock]);

  // Leaving the page, coming back from the back/forward cache, and a lock or sign-out in another tab.
  useEffect(() => {
    // Synchronous, so a page frozen into the back/forward cache never keeps plaintext in its DOM.
    const onHide = () => flushSync(() => lock());
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) lock(); };
    window.addEventListener("pagehide", onHide);
    window.addEventListener("pageshow", onShow);
    const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("fern-passwords");
    if (channel) channel.onmessage = (e) => { if (e.data === "lock") lock(); };
    return () => {
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("pageshow", onShow);
      channel?.close();
    };
  }, [lock]);

  // Idle deadlines: the unlocked session's, and the setup/recovery flow's. Both are checked every second, and again
  // when the tab becomes visible (background timers are slowed). Reveals, copies and prints check again themselves.
  // Activity extends a deadline only if it has not already passed. Typing or pasting during setup or recovery arms
  // the flow deadline; a click alone does not, so an empty unlock screen is never wiped for nothing.
  const isOpen = phase.kind === "open";
  useEffect(() => {
    const check = () => {
      if (isOpen) session.current();
      else flowLive();
    };
    const onActivity = () => {
      if (isOpen) { if (session.current()) session.touch(); }
      else if (flowDeadline.current) flowTouch();
    };
    const onInput = () => { if (!isOpen) flowTouch(); };
    const onVisible = () => { if (document.visibilityState === "visible") check(); };
    const timer = setInterval(check, 1000);
    window.addEventListener("pointerdown", onActivity, true);
    window.addEventListener("keydown", onActivity, true);
    window.addEventListener("input", onInput, true);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      window.removeEventListener("pointerdown", onActivity, true);
      window.removeEventListener("keydown", onActivity, true);
      window.removeEventListener("input", onInput, true);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [flowLive, flowTouch, isOpen, session]);

  // The vault record (ciphertext only) decides between setup and unlock. Runs on mount, on every show and after a lock
  // (which already set the phase to "loading").
  useEffect(() => {
    const still = watch();
    let cancelled = false;
    api.load().then(
      (data) => {
        if (cancelled || !still()) return;
        // Never set up or unlock under another account's id: that vault could never be opened.
        if (data.userId !== userId) {
          if (session.current()) lock();
          else setPhase({ kind: "other-account" });
          return;
        }
        const vault = data.vault;
        setPhase((p) => (p.kind === "open" ? p : vault ? { kind: "locked", vault } : { kind: "setup" }));
      },
      () => {
        if (cancelled || !still()) return;
        setPhase((p) => (p.kind === "open" ? p : { kind: "error" }));
      },
    );
    return () => { cancelled = true; };
  }, [loadTick, lock, session, userId, watch]);

  /** Loads, unlocks with this master password and opens the list. Shared by unlock, setup, change and recover. */
  const finish = useCallback(async (masterPassword: string, done?: string): Promise<string | null> => {
    const still = watch();
    let data: Awaited<ReturnType<typeof api.load>>;
    try {
      data = await api.load();
    } catch {
      return OFFLINE;
    }
    if (!still()) return null;
    if (data.userId !== userId) {
      lock();
      return null;
    }
    if (!data.vault) {
      setEpoch((e) => e + 1);
      setPhase({ kind: "loading" });
      setLoadTick((t) => t + 1);
      return null;
    }
    let unlocked: Unlocked;
    try {
      const open = await unlockWithPassword(userId, data.vault, masterPassword);
      unlocked = { ...open, userId, vault: data.vault };
    } catch {
      return UNLOCK_FAILED;
    }
    if (!still()) return null;
    let opened: Awaited<ReturnType<typeof openRows>>;
    try {
      opened = await openRows(unlocked, data.items);
    } catch {
      return UNLOCK_FAILED;
    }
    if (!still()) return null;
    flowDeadline.current = 0;
    session.unlock(unlocked);
    setRows(opened.rows);
    setUnreadable(opened.unreadable);
    setSearch("");
    setPanel(null);
    setEpoch((e) => e + 1);
    setPhase({ kind: "open", vaultId: data.vault.vaultId });
    if (done) toast(done);
    return null;
  }, [lock, session, toast, userId, watch]);

  /** Fresh rows from the server. A vault rotated or removed elsewhere means these keys are no longer good: lock. */
  const reloadRows = useCallback(async (message?: string) => {
    const unlocked = session.current();
    if (!unlocked) return;
    const still = watch();
    let data: Awaited<ReturnType<typeof api.load>>;
    try {
      data = await api.load();
    } catch {
      if (still()) lockWith(LOST_SESSION);
      return;
    }
    if (!still()) return;
    if (data.userId !== userId) return lock();
    if (!data.vault || data.vault.vaultId !== unlocked.vault.vaultId || data.vault.keyEpoch !== unlocked.vault.keyEpoch) return lockWith(ELSEWHERE);
    let opened: Awaited<ReturnType<typeof openRows>>;
    try {
      opened = await openRows(unlocked, data.items);
    } catch {
      if (still()) lockWith(ELSEWHERE);
      return;
    }
    if (!still()) return;
    setRows(opened.rows);
    setUnreadable(opened.unreadable);
    if (message) toast(message);
  }, [lock, lockWith, session, toast, userId, watch]);

  const ctx: GateCtx = useMemo(() => ({
    userId,
    watch,
    finish,
    live: flowTouch,
    arm: () => { flowTouch(); },
    // Old keys are dead once a rotation commits: drop them before anything else can use them.
    retire: () => session.lock(),
    stale: () => {
      // Discards any prepared operation and every typed secret: the gate or section remounts empty.
      flowDeadline.current = 0;
      setPanel(null);
      setEpoch((e) => e + 1);
      if (session.current()) void reloadRows(STALE);
      else {
        setPhase({ kind: "loading" });
        setLoadTick((t) => t + 1);
        toast(STALE);
      }
    },
    lost: lockWith,
    late: (message: string) => {
      if (!shown.current) return;
      toast(message);
      setLoadTick((t) => t + 1);
    },
  }), [finish, flowTouch, lockWith, reloadRows, session, toast, userId, watch]);

  /** What a write's result means for the screen: a message for the form, or null when handled. */
  const afterWrite = useCallback(async (result: WriteResult, done: string): Promise<string | null> => {
    switch (result) {
      case "ok":
        setPanel(null);
        toast(done);
        await reloadRows();
        return null;
      case "stale":
      case "exists":
      case "missing":
        setPanel(null);
        await reloadRows(STALE);
        return null;
      case "denied":
        lockWith(ELSEWHERE);
        return null;
      case "full":
        return `You have ${LIMITS.items} saved passwords, the most Passwords keeps. Delete one first.`;
      default:
        return "Fern could not accept that. Shorten the name or the password, then try again.";
    }
  }, [lockWith, reloadRows, toast]);

  const save = useCallback(async (entry: Entry, existing: Row | undefined, newId: string): Promise<string | null> => {
    const unlocked = session.current();
    if (!unlocked) return null;
    const still = watch();
    let result: WriteResult;
    try {
      result = await saveEntry(api, unlocked, entry, existing, existing ? undefined : newId);
    } catch {
      if (still()) lockWith(LOST_SESSION);
      return null;
    }
    if (!still()) return null;
    return afterWrite(result, "Saved");
  }, [afterWrite, lockWith, session, watch]);

  const remove = useCallback(async (row: Row): Promise<string | null> => {
    const unlocked = session.current();
    if (!unlocked) return null;
    const still = watch();
    let result: WriteResult;
    try {
      result = await api.remove({ proof: unlocked.proof, id: row.id, keyEpoch: unlocked.vault.keyEpoch, revision: row.revision });
    } catch {
      if (still()) lockWith(LOST_SESSION);
      return null;
    }
    if (!still()) return null;
    return afterWrite(result === "missing" ? "ok" : result, "Deleted");
  }, [afterWrite, lockWith, session, watch]);

  const copy = useCallback(async (row: Row) => {
    if (!session.current()) return;
    const still = watch();
    try {
      await navigator.clipboard.writeText(row.password);
      if (still()) toast("Password copied");
    } catch {
      if (still()) toast("Could not copy. Open it and show the password instead.");
    }
  }, [session, toast, watch]);

  const onLockButton = () => {
    lock();
    announceLock();
    toast("Locked");
  };
  const closePanel = useCallback(() => setPanel(null), []);
  const addId = useId();
  const resetDone = useCallback(async (vaultId: string) => {
    // "ok" also means "that vault id is already gone", so only a reload says whether this vault was deleted.
    lock();
    announceLock();
    let message = "Reloading";
    try {
      const data = await api.load();
      if (data.userId !== userId) message = "Reloading";
      else if (!data.vault) message = "Everything was deleted. You can set up Passwords again.";
      else if (data.vault.vaultId !== vaultId) message = "Deleted. Passwords were already set up again elsewhere. Reloading.";
    } catch {
      // The lock above already reloads the screen; say nothing definite.
    }
    toast(message);
  }, [lock, toast, userId]);

  return (
    <div className="page pw" key={epoch}>
      <PageIntro page="passwords" />
      <Head>
        {phase.kind === "open" && (
          <div className="pw-tools">
            <button type="button" className="pw-btn" onClick={onLockButton}><PwIcon n="lock" />Lock</button>
            <button
              type="button" className="pw-btn pw-btn-p" aria-expanded={panel?.kind === "add"} aria-controls={panel?.kind === "add" ? addId : undefined}
              onClick={() => setPanel((p) => (p?.kind === "add" ? null : { kind: "add" }))}
            >
              <Icon n="plus" />Add password
            </button>
            <MoreMenu onChange={() => setPanel({ kind: "change" })} onReset={() => setPanel({ kind: "reset" })} />
          </div>
        )}
      </Head>

      {phase.kind === "loading" ? (
        <Skeleton />
      ) : phase.kind === "error" ? (
        <section className="vault-empty" role="alert">
          <p className="vault-empty-t">Could not load your passwords</p>
          <p className="vault-empty-s">Nothing was changed. Check your connection and try again.</p>
          <button type="button" className="btn btn-s btn-sm vault-retry" onClick={() => { setPhase({ kind: "loading" }); setLoadTick((t) => t + 1); }}>Retry</button>
        </section>
      ) : phase.kind === "other-account" ? (
        <section className="vault-empty" role="alert">
          <p className="vault-empty-t">Another account is signed in</p>
          <p className="vault-empty-s">This tab still shows the account that was here before. Reload the page to continue.</p>
          <button type="button" className="btn btn-s btn-sm vault-retry" onClick={() => window.location.reload()}>Reload</button>
        </section>
      ) : phase.kind === "setup" ? (
        <SetupGate ctx={ctx} />
      ) : phase.kind === "locked" ? (
        panel?.kind === "reset" ? (
          <ResetPanel ctx={ctx} vaultId={phase.vault.vaultId} onClose={closePanel} onDone={() => void resetDone(phase.vault.vaultId)} />
        ) : (
          <UnlockGate ctx={ctx} vault={phase.vault} onReset={() => setPanel({ kind: "reset" })} />
        )
      ) : panel?.kind === "change" ? (
        <ChangeMasterPanel ctx={ctx} current={() => session.current()} onClose={closePanel} />
      ) : panel?.kind === "reset" ? (
        <ResetPanel ctx={ctx} vaultId={phase.vaultId} onClose={closePanel} onDone={() => void resetDone(phase.vaultId)} />
      ) : (
        <PasswordList
          rows={rows} unreadable={unreadable} search={search} onSearch={setSearch} alive={alive}
          adding={panel?.kind === "add"} addId={addId} openId={panel?.kind === "row" ? panel.id : null}
          onAdd={() => setPanel({ kind: "add" })} onClose={closePanel}
          onToggle={(row) => setPanel((p) => (p?.kind === "row" && p.id === row.id ? null : alive() ? { kind: "row", id: row.id } : p))}
          onCopy={(row) => void copy(row)} onSave={save} onDelete={remove}
        />
      )}
    </div>
  );
}

function PasswordList({ rows, unreadable, search, onSearch, alive, adding, addId, openId, onAdd, onClose, onToggle, onCopy, onSave, onDelete }: {
  rows: Row[]; unreadable: number; search: string; onSearch: (v: string) => void; alive: () => boolean;
  adding: boolean; addId: string; openId: string | null; onAdd: () => void; onClose: () => void; onToggle: (row: Row) => void;
  onCopy: (row: Row) => void; onSave: (entry: Entry, existing: Row | undefined, newId: string) => Promise<string | null>;
  onDelete: (row: Row) => Promise<string | null>;
}) {
  const listId = useId();
  const query = search.trim().toLocaleLowerCase();
  const shown = query ? rows.filter((row) => row.name.toLocaleLowerCase().includes(query)) : rows;
  return (
    <>
      {adding && <EntryForm id={addId} alive={alive} onSave={onSave} onCancel={onClose} />}
      {unreadable > 0 && rows.length > 0 && (
        <p className="pw-warn" role="status">
          <PwIcon n="alert" />
          <span>{unreadable === 1 ? "1 saved password could not be read" : `${unreadable} saved passwords could not be read`}. It stays saved, but the master password cannot be changed until this is fixed.</span>
        </p>
      )}
      {rows.length === 0 && unreadable > 0 ? (
        <section className="vault-empty" role="alert">
          <p className="vault-empty-t">Your saved passwords could not be read</p>
          <p className="vault-empty-s">They are still saved. Reload the page and unlock again; if this keeps happening, they may have been changed on another device.</p>
        </section>
      ) : rows.length === 0 ? (
        !adding && (
          <section className="vault-empty">
            <p className="vault-empty-t">No passwords yet</p>
            <p className="vault-empty-s">Add the first one. It is encrypted here before it is saved.</p>
            <button type="button" className="pw-btn pw-btn-p vault-retry" onClick={onAdd} aria-expanded={false}><Icon n="plus" />Add password</button>
          </section>
        )
      ) : (
        <>
          <label className="vault-search pw-search">
            <Icon n="search" />
            <input
              type="search" value={search} onChange={(e) => onSearch(e.target.value)} placeholder="Search passwords" aria-label="Search passwords by name"
              autoComplete="off" spellCheck={false} data-1p-ignore="" data-lpignore="true"
            />
          </label>
          {shown.length ? (
            <ul className="pw-list" aria-label="Saved passwords">
              {shown.map((row) => {
                const open = row.id === openId;
                const panelId = `${listId}-${row.id}`;
                return (
                  <li key={row.id} className={"pw-row" + (open ? " open" : "")}>
                    <div className="pw-row-line">
                      <button
                        type="button" className="pw-open" onClick={() => onToggle(row)} aria-expanded={open} aria-controls={open ? panelId : undefined}
                      >
                        <BrandMark name={row.name} size={36} />
                        <span className="pw-name">{row.name}</span>
                        <span className="pw-chev" aria-hidden="true"><Icon n="chevr" /></span>
                      </button>
                      <button type="button" className="pw-copy" onClick={() => onCopy(row)} aria-label={`Copy password for ${row.name}`}>
                        <PwIcon n="copy" /><span>Copy password</span>
                      </button>
                    </div>
                    {open && <RowPanel row={row} id={panelId} alive={alive} onCopy={onCopy} onSave={onSave} onDelete={onDelete} onClose={onClose} />}
                  </li>
                );
              })}
            </ul>
          ) : (
            <section className="vault-empty">
              <p className="vault-empty-t">Nothing matches &ldquo;{search.trim()}&rdquo;</p>
              <p className="vault-empty-s">Try another name, or add it.</p>
            </section>
          )}
        </>
      )}
    </>
  );
}

/** Change master password and the start-over reset. Closes on Escape, an outside click and a lock (remount). */
function MoreMenu({ onChange, onReset }: { onChange: () => void; onReset: () => void }) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => () => setOpen(false), []);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); button.current?.focus(); } };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);
  const pick = (run: () => void) => { setOpen(false); run(); };
  return (
    <div className="pw-more" ref={box}>
      <button ref={button} type="button" className="pw-btn pw-icon-btn" aria-expanded={open} aria-controls={listId} aria-label="More options" onClick={() => setOpen(!open)}>
        <Icon n="dots" />
      </button>
      {open && (
        <div className="pw-more-list" id={listId}>
          <button type="button" onClick={() => pick(onChange)}><PwIcon n="key" />Change master password</button>
          <button type="button" className="pw-link-bad" onClick={() => pick(onReset)}><Icon n="trash" />Delete everything and start over</button>
        </div>
      )}
    </div>
  );
}

function Skeleton() {
  return (
    <div className="pw-skel" aria-busy="true" aria-label="Loading your passwords">
      {Array.from({ length: 4 }, (_, i) => <div key={i} className="vault-skel-bar pw-skel-row" />)}
    </div>
  );
}
