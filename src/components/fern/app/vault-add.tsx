"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { saveVaultLink, saveVaultText, saveVaultTitle, searchVaultTitles } from "@/app/actions/vault";
import { latestOnly, parseInput, posterUrl, VAULT_LIMITS } from "@/lib/fern/vault";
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
type Target = { type: "title"; hit: TitleHit } | { type: "link"; url: string } | { type: "text"; title: string };

const targetKey = (t: Target) => (t.type === "title" ? `title:${t.hit.kind}:${t.hit.tmdbId}` : t.type);

function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return "this link"; }
}

const KIND_CSS = { MOVIE: "movie", SERIES: "series" } as const;
const KIND_LABEL = { MOVIE: "Movie", SERIES: "Series" } as const;

export function VaultAdd({ onSaved }: { onSaved: (result: CreateResult) => void }) {
  const { toast } = useFern();
  const panelId = useId();
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const begin = useRef(latestOnly());
  const inFlight = useRef(false);
  const [draft, setDraft] = useState("");
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState<Search | null>(null);
  const [saving, setSaving] = useState<string | null>(null);

  const parsed = parseInput(draft);
  const query = parsed.type === "text" ? parsed.title : "";
  const canSearch = query.length >= MIN_QUERY;
  const current = search && search.q === query ? search : null;
  const searching = canSearch && !current;

  // Debounced search. Only a newer keystroke or an unmount can make an answer stale, and latestOnly drops those.
  useEffect(() => {
    const guard = begin.current;
    if (!canSearch) { guard.cancel(); return; }
    const isLatest = guard();
    const timer = setTimeout(() => {
      searchVaultTitles(query).then(
        (r) => { if (isLatest()) setSearch({ q: query, hits: r.ok ? r.hits : [], failure: r.ok ? null : r.reason }); },
        () => { if (isLatest()) setSearch({ q: query, hits: [], failure: "unavailable" }); },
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

  const save = useCallback(async (target: Target) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(targetKey(target));
    try {
      const result: SaveOutcome = target.type === "title"
        ? await saveVaultTitle({ kind: target.hit.kind, tmdbId: target.hit.tmdbId })
        : target.type === "link" ? await saveVaultLink(target.url) : await saveVaultText(target.title);
      if (result.status === "created" || result.status === "duplicate") {
        onSaved(result);
        toast(result.status === "created" ? MESSAGES.created : result.restored ? MESSAGES.restored : MESSAGES.duplicate);
        setDraft(""); setSearch(null); setOpen(false);
      } else {
        toast(MESSAGES[result.status]);
      }
    } catch {
      toast(MESSAGES.failed);
    } finally {
      inFlight.current = false;
      setSaving(null);
    }
  }, [onSaved, toast]);

  /** What Enter and the bar's Save button do: the first result when there is one, else the typed text or link. */
  const submit = () => {
    if (parsed.type === "empty") return;
    const first = current?.hits[0];
    if (first) void save({ type: "title", hit: first });
    else void save(parsed.type === "link" ? { type: "link", url: parsed.url } : { type: "text", title: parsed.title });
  };

  const focusRow = (from: Element | null, step: 1 | -1) => {
    const rows = Array.from(root.current?.querySelectorAll<HTMLButtonElement>(".vault-res:not(:disabled)") ?? []);
    if (!rows.length) return;
    const at = from ? rows.indexOf(from as HTMLButtonElement) : -1;
    if (step === 1) rows[Math.min(at + 1, rows.length - 1)].focus();
    else if (at <= 0) input.current?.focus();
    else rows[at - 1].focus();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape" && open) { e.stopPropagation(); setOpen(false); input.current?.focus(); }
    else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && parsed.type !== "empty") {
      e.preventDefault();
      if (!open) setOpen(true);
      else focusRow(document.activeElement === input.current ? null : document.activeElement, e.key === "ArrowDown" ? 1 : -1);
    }
  };

  const busy = saving !== null;
  const tooLong = draft.trim().length > VAULT_LIMITS.title && parsed.type === "text";
  const showPanel = open && parsed.type !== "empty";
  const hits = current?.hits ?? [];
  const status = !showPanel ? "" : searching ? "Searching" : current?.failure ? "Search is unavailable right now" : canSearch ? (hits.length ? `${hits.length} ${hits.length === 1 ? "match" : "matches"}` : "No matches") : "";

  return (
    <section
      ref={root}
      className="vault-add"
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
          onChange={(e) => { setDraft(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
        />
        {draft && (
          <button type="button" className="vault-clear" aria-label="Clear" onClick={() => { setDraft(""); setSearch(null); setOpen(false); input.current?.focus(); }}>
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
                    {hits.map((hit) => {
                      const key = targetKey({ type: "title", hit });
                      return (
                        <li key={key}>
                          <button type="button" className="vault-res" disabled={busy} onClick={() => void save({ type: "title", hit })} aria-label={`Save ${hit.title}, ${KIND_LABEL[hit.kind]}${hit.year ? `, ${hit.year}` : ""}`}>
                            <Thumb hit={hit} />
                            <span className="vault-res-t">
                              <span className="vault-res-name">{hit.title}</span>
                              <span className="vault-res-meta">{KIND_LABEL[hit.kind]}{hit.year ? ` · ${hit.year}` : ""}</span>
                            </span>
                            <span className="vault-pill">{saving === key ? "Saving" : "Save"}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  <p className="vault-credit">Movie and series data from TMDB</p>
                </>
              )}
            </>
          )}

          {parsed.type === "text" && (
            <button type="button" className="vault-res vault-manual" disabled={busy || tooLong} onClick={() => void save({ type: "text", title: parsed.title })}>
              <span className="vault-res-i"><Icon n="plus" /></span>
              <span className="vault-res-name">{tooLong ? `Titles can be up to ${VAULT_LIMITS.title} characters` : saving === "text" ? "Saving" : `Save “${parsed.title}” without a poster`}</span>
            </button>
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
