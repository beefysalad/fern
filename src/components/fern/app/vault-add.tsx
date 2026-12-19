"use client";

import { useCallback, useEffect, useId, useRef, useState, type RefObject } from "react";
import { saveVaultLink, saveVaultText, saveVaultTitle, searchVaultTitles } from "@/app/actions/vault";
import { latestOnly, parseInput, posterUrl, stepPick, submitPlan, VAULT_LIMITS, type SubmitPlan, type VaultKind } from "@/lib/fern/vault";
import type { CreateResult } from "@/server/vault";
import type { TitleHit } from "@/server/tmdb";
import { Icon } from "../icon";
import { useFern } from "../store";

const DEBOUNCE_MS = 300;
const MIN_QUERY = 2;

const MESSAGES = {
  full: "Your Vault is full. Delete or finish some items to add more.",
  created: "Saved to your Vault",
  duplicate: "Already in your Vault",
  restored: "Back in your Vault",
  limited: "Too many saves in a short time. Try again in a minute.",
  unavailable: "Could not load that title. Try again, or save it without a poster.",
  invalid: "That could not be saved. Check the text or link and try again.",
  failed: "Could not save that. Please try again.",
} as const;

type SaveOutcome = CreateResult | { status: "limited" | "invalid" | "unavailable" };
type Search = { q: string; hits: TitleHit[]; failure: null | "unavailable" | "limited" };
type Target = { type: "title"; hit: TitleHit } | { type: "link"; url: string } | { type: "text"; title: string; kind: VaultKind };

const targetKey = (t: Target) => (t.type === "title" ? `title:${t.hit.kind}:${t.hit.tmdbId}` : t.type);

function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return "this link"; }
}

const KIND_CSS = { MOVIE: "movie", SERIES: "series" } as const;
const KIND_LABEL = { MOVIE: "Movie", SERIES: "Series" } as const;
const MANUAL_KINDS: [VaultKind, string][] = [["MOVIE", "Movie"], ["SERIES", "Series"], ["VIDEO", "Video"], ["ARTICLE", "Article"]];

/** `inputRef` is the bar's text input, which the page also uses as a safe place for focus. */
export function VaultAdd({ onSaved, inputRef: input, track }: { onSaved: (result: CreateResult) => void; inputRef: RefObject<HTMLInputElement | null>; track: <T>(write: () => Promise<T>) => Promise<T> }) {
  const { toast } = useFern();
  const panelId = useId();
  const root = useRef<HTMLDivElement>(null);
  const begin = useRef(latestOnly());
  const inFlight = useRef(false);
  // The query whose results an early Enter is waiting for; cleared by any edit or Escape.
  const pendingSubmit = useRef<string | null>(null);
  const runPlan = useRef<(plan: SubmitPlan<TitleHit>) => void>(() => undefined);
  // Set while focus is moved back to the input on purpose, so that focus does not reopen the panel.
  const keepClosed = useRef(false);
  const [draft, setDraft] = useState("");
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState<Search | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  // Which search result Enter saves. It starts on the first and moves with the arrow keys or the pointer.
  const [pick, setPick] = useState(0);
  // The type a title saved without a poster gets; chosen before saving, not fixed up afterwards.
  const [manualKind, setManualKind] = useState<VaultKind>("MOVIE");
  const manualKindRef = useRef<VaultKind>("MOVIE");
  const chooseKind = (k: VaultKind) => { manualKindRef.current = k; setManualKind(k); };

  const parsed = parseInput(draft);
  const query = parsed.type === "text" ? parsed.title : "";
  const canSearch = query.length >= MIN_QUERY;
  const current = search && search.q === query ? search : null;
  const searching = canSearch && !current;

  // Debounced search. Only a newer keystroke or an unmount can make an answer stale, and latestOnly drops those.
  // An Enter pressed before the answer came is carried out once it lands.
  useEffect(() => {
    const guard = begin.current;
    if (!canSearch) { guard.cancel(); return; }
    const isLatest = guard();
    const land = (result: Search) => {
      if (!isLatest()) return;
      setSearch(result);
      if (pendingSubmit.current !== query) return;
      pendingSubmit.current = null;
      setWaiting(false);
      runPlan.current(submitPlan({ type: "text", title: query }, { pending: false, hits: result.hits, pick: 0 }));
    };
    const timer = setTimeout(() => {
      searchVaultTitles(query).then(
        (r) => land({ q: query, hits: r.ok ? r.hits : [], failure: r.ok ? null : r.reason }),
        () => land({ q: query, hits: [], failure: "unavailable" }),
      );
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [canSearch, query]);
  useEffect(() => { const guard = begin.current; return () => guard.cancel(); }, []);

  // A pointer or focus landing outside closes the panel (focusin, not blur: Safari does not focus buttons on click). Escape is handled on the container.
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("focusin", away);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("focusin", away); };
  }, [open]);

  const focusInput = useCallback(() => {
    keepClosed.current = true;
    input.current?.focus();
    keepClosed.current = false;
  }, [input]);

  const cancelPending = () => {
    pendingSubmit.current = null;
    setWaiting(false);
  };

  const save = useCallback(async (target: Target) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(targetKey(target));
    let refocus = false;
    try {
      await track(async () => {
        const result: SaveOutcome = target.type === "title"
          ? await saveVaultTitle({ kind: target.hit.kind, tmdbId: target.hit.tmdbId })
          : target.type === "link" ? await saveVaultLink(target.url) : await saveVaultText(target.title, target.kind);
        if (result.status === "created" || result.status === "duplicate") {
          onSaved(result);
          toast(result.status === "created" ? MESSAGES.created : result.restored ? MESSAGES.restored : MESSAGES.duplicate);
          setDraft(""); setSearch(null); setOpen(false); setPick(0);
          // A saved row disappears with the panel; keep focus in the bar rather than losing it to the page.
          focusInput();
        } else {
          toast(MESSAGES[result.status]);
          refocus = true;
        }
      });
    } catch {
      toast(MESSAGES.failed);
      refocus = true;
    } finally {
      inFlight.current = false;
      setSaving(null);
    }
    // The row or button that was pressed was disabled while saving, which drops focus to the page. Put it back in the bar.
    if (refocus && (document.activeElement === null || document.activeElement === document.body)) focusInput();
  }, [onSaved, toast, focusInput, track]);

  useEffect(() => {
    runPlan.current = (plan) => {
      if (plan.action === "title") void save({ type: "title", hit: plan.hit });
      else if (plan.action === "link") void save({ type: "link", url: plan.url });
      else if (plan.action === "text") void save({ type: "text", title: plan.title, kind: manualKindRef.current });
    };
  }, [save]);

  /** What Enter and the bar's Save button do: the first result when there is one, else the typed text or link. Waits for a pending search. */
  const submit = () => {
    const plan = submitPlan(parsed, { pending: searching, hits: current?.hits ?? [], pick });
    if (plan.action === "wait") { pendingSubmit.current = query; setWaiting(true); return; }
    runPlan.current(plan);
  };

  const hits = current?.hits ?? [];

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape" && (open || pendingSubmit.current !== null)) {
      e.stopPropagation();
      cancelPending();
      setOpen(false);
      focusInput();
    } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && parsed.type !== "empty") {
      e.preventDefault();
      if (!open) setOpen(true);
      else if (hits.length) setPick((p) => stepPick(p, e.key === "ArrowDown" ? 1 : -1, hits.length));
    }
  };

  const busy = saving !== null || waiting;
  const tooLong = draft.trim().length > VAULT_LIMITS.title && parsed.type === "text";
  const showPanel = open && parsed.type !== "empty";
  const status = !showPanel ? "" : searching ? "Searching" : current?.failure ? "Search is unavailable right now" : canSearch ? (hits.length ? `${hits.length} ${hits.length === 1 ? "match" : "matches"}` : "No matches") : "";

  return (
    <section
      ref={root}
      className="vault-add"
      data-tour="vault-add"
      aria-label="Save something for later"
      onKeyDown={onKeyDown}
    >
      <form className="vault-bar" onSubmit={(e) => { e.preventDefault(); if (!tooLong) submit(); }}>
        <span className="vault-bar-i" aria-hidden="true"><Icon n={parsed.type === "link" ? "link" : "plus"} /></span>
        <input
          ref={input}
          type="text"
          className="vault-in"
          aria-label="Paste a link or type a title to save for later"
          aria-controls={showPanel ? panelId : undefined}
          placeholder="Paste a link or type a title"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="done"
          value={draft}
          onChange={(e) => { cancelPending(); setDraft(e.target.value); setOpen(true); setPick(0); }}
          onFocus={() => { if (!keepClosed.current) setOpen(true); }}
        />
        {draft && (
          <button type="button" className="vault-clear" aria-label="Clear" onClick={() => { cancelPending(); setDraft(""); setSearch(null); setOpen(false); focusInput(); }}>
            <Icon n="x" />
          </button>
        )}
        <button type="submit" className="vault-save" disabled={busy || parsed.type === "empty" || tooLong}>
          {busy ? "Saving" : "Save"}
        </button>
      </form>

      <p className="vault-sr" role="status" aria-live="polite">{status}</p>

      {showPanel && (
        <div className="vault-panel" id={panelId}>
          {parsed.type === "link" && (
            <button type="button" className="vault-res vault-link" disabled={busy} onClick={() => void save({ type: "link", url: parsed.url })}>
              <span className="vault-res-i vault-k-article"><Icon n="link" /></span>
              <span className="vault-res-t">
                <span className="vault-res-name">Link from {hostOf(parsed.url)}</span>
                <span className="vault-res-meta">Fern reads the page title and image when you save.</span>
              </span>
              <span className="vault-pill">{saving === "link" ? "Saving" : "Save"}</span>
            </button>
          )}

          {parsed.type === "text" && canSearch && (
            <>
              {searching && <p className="vault-note vault-searching">Searching<span className="vault-dots" aria-hidden="true" /></p>}
              {current?.failure === "unavailable" && <p className="vault-note">Search is unavailable right now. You can still save it as typed.</p>}
              {current?.failure === "limited" && <p className="vault-note">Too many searches in a short time. Try again in a minute, or save it as typed.</p>}
              {current && !current.failure && hits.length === 0 && <p className="vault-note">No matches for “{query}”.</p>}
              {hits.length > 0 && (
                <>
                  <ul className="vault-hits">
                    {hits.map((hit, i) => {
                      const key = targetKey({ type: "title", hit });
                      const picked = i === Math.min(pick, hits.length - 1);
                      return (
                        <li key={key}>
                          <button type="button" className={"vault-res" + (picked ? " picked" : "")} aria-current={picked || undefined} onMouseEnter={() => setPick(i)} disabled={busy} onClick={() => void save({ type: "title", hit })} aria-label={`Save ${hit.title}, ${KIND_LABEL[hit.kind]}${hit.year ? `, ${hit.year}` : ""}`}>
                            <Thumb hit={hit} />
                            <span className="vault-res-t">
                              <span className="vault-res-name">{hit.title}</span>
                              <span className="vault-res-meta">{KIND_LABEL[hit.kind]}{hit.year ? ` · ${hit.year}` : ""}</span>
                            </span>
                            <span className="vault-pill">{saving === key ? "Saving" : picked ? "Enter ↵" : "Save"}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  <p className="vault-note vault-pickhint">Enter saves the highlighted result{hits.length > 1 ? ". Use the arrow keys to pick another." : "."}</p>
                  <p className="vault-credit">Movie and series data from TMDB</p>
                </>
              )}
            </>
          )}

          {parsed.type === "text" && (
            <div className="vault-manual-box">
              <div role="group" aria-label="Save it as" className="vault-kinds">
                <span className="vault-kinds-l">Or save it as</span>
                {MANUAL_KINDS.map(([k, label]) => (
                  <button key={k} type="button" className={"vault-chip" + (manualKind === k ? " on" : "")} aria-pressed={manualKind === k} onClick={() => chooseKind(k)}>{label}</button>
                ))}
              </div>
              <button type="button" className="vault-res vault-manual" disabled={busy || tooLong} onClick={() => void save({ type: "text", title: parsed.title, kind: manualKind })}>
                <span className="vault-res-i"><Icon n="plus" /></span>
                <span className="vault-res-name">{tooLong ? `Titles can be up to ${VAULT_LIMITS.title} characters` : saving === "text" ? "Saving" : `Save “${parsed.title}” as a ${MANUAL_KINDS.find(([k]) => k === manualKind)![1].toLowerCase()}`}</span>
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function Thumb({ hit }: { hit: TitleHit }) {
  const src = posterUrl(hit.posterPath, "w185");
  const [failed, setFailed] = useState(false);
  return (
    <span className={"vault-thumb vault-k-" + KIND_CSS[hit.kind]}>
      {src && !failed
        ? (
          // eslint-disable-next-line @next/next/no-img-element -- TMDB posters load as plain images, never through next/image (spec)
          <img src={src} alt="" referrerPolicy="no-referrer" loading="lazy" decoding="async" onError={() => setFailed(true)} />
        )
        : <Icon n={hit.kind === "MOVIE" ? "film" : "tv"} />}
    </span>
  );
}
