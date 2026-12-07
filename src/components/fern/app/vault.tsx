"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { filterVault, lengthLabel, posterUrl, summaryLine, undoAfterDelete, type VaultItemView, type VaultKind } from "@/lib/fern/vault";
import { Icon, type IconName } from "../icon";
import { useFern } from "../store";
import { useVault } from "../hooks/vault";
import { VaultAdd } from "./vault-add";
import { VaultEdit } from "./vault-edit";

const KIND: Record<VaultKind, { label: string; plural: string; verb: "Watched" | "Read"; icon: IconName; css: string }> = {
  MOVIE: { label: "Movie", plural: "Movies", verb: "Watched", icon: "film", css: "movie" },
  SERIES: { label: "Series", plural: "Series", verb: "Watched", icon: "tv", css: "series" },
  VIDEO: { label: "Video", plural: "Videos", verb: "Watched", icon: "play", css: "video" },
  ARTICLE: { label: "Article", plural: "Articles", verb: "Read", icon: "article", css: "article" },
};
const KINDS: VaultKind[] = ["MOVIE", "SERIES", "VIDEO", "ARTICLE"];
const WINDOWS: [number | null, string][] = [[null, "Any"], [20, "20 min"], [60, "1 hour"], [120, "2 hours"]];
const FINISHED_PREVIEW = 8;
const UNDO_MS = 6000;

/** The day count only matters for "added today", "2d ago" and so on, so an hourly tick is plenty. */
const HOUR = 3_600_000;
function subscribeHour(change: () => void) {
  const timer = setInterval(change, 60_000);
  return () => clearInterval(timer);
}
function useHourClock() {
  return useSyncExternalStore(subscribeHour, () => Math.floor(Date.now() / HOUR) * HOUR, () => 0);
}

/** Counts calendar days in the browser's zone, so "added today" means the same date, not the last 24 hours. */
function ageLabel(createdAt: string, now: number): string {
  const midnight = (t: number) => { const d = new Date(t); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); };
  const days = Math.round((midnight(now) - midnight(Date.parse(createdAt))) / (24 * HOUR));
  if (days < 1) return "added today";
  if (days < 2) return "added yesterday";
  if (days < 7) return `${days}d ago`;
  if (days < 30) return `${Math.floor(days / 7)}w ago`;
  if (days < 365) return `${Math.floor(days / 30)}mo ago`;
  return `${Math.floor(days / 365)}y ago`;
}

function sourceLabel(item: VaultItemView): string {
  if (item.sourceHost) return item.sourceHost;
  if (item.tmdbId !== null) return item.year ? `${KIND[item.kind].label} · ${item.year}` : KIND[item.kind].label;
  return "Saved by hand";
}

/** A link goes to the page itself; a TMDB title goes to its TMDB page; a typed title has nowhere to go. */
function openHref(item: VaultItemView): string | null {
  if (item.url) return item.url;
  if (item.tmdbId !== null && (item.kind === "MOVIE" || item.kind === "SERIES")) {
    return `https://www.themoviedb.org/${item.kind === "MOVIE" ? "movie" : "tv"}/${item.tmdbId}`;
  }
  return null;
}

export function VaultView() {
  const { items, loading, error, retry, setDone, add, deleteItem, restoreItem } = useVault();
  const { toast } = useFern();
  const now = useHourClock();
  const [kind, setKind] = useState<"all" | VaultKind>("all");
  const [windowMins, setWindowMins] = useState<number | null>(null);
  const [includeUnknown, setIncludeUnknown] = useState(false);

  const open = useMemo(() => items.filter((i) => i.doneAt === null), [items]);
  const finished = useMemo(
    () => items.filter((i) => i.doneAt !== null).sort((x, y) => (x.doneAt! < y.doneAt! ? 1 : x.doneAt! > y.doneAt! ? -1 : 0)),
    [items],
  );
  const counts = useMemo(() => {
    const c = { all: open.length, MOVIE: 0, SERIES: 0, VIDEO: 0, ARTICLE: 0 };
    for (const i of open) c[i.kind] += 1;
    return c;
  }, [open]);
  const { shown, hiddenUnknown } = useMemo(() => filterVault(items, { kind, windowMins, includeUnknown }), [items, kind, windowMins, includeUnknown]);

  const [editing, setEditing] = useState<VaultItemView | null>(null);
  const [undo, setUndo] = useState<VaultItemView | null>(null);
  // The sheet always shows the current copy of the item, so an edit made elsewhere is not overwritten by a stale one.
  const editingItem = editing ? items.find((i) => i.id === editing.id) ?? null : null;

  // Deletes still on their way to the server, so Undo can wait for one before saving the item again.
  const deleting = useRef(new Map<string, Promise<boolean>>());
  const addInput = useRef<HTMLInputElement>(null);

  const onDelete = useCallback(async (item: VaultItemView) => {
    // The card that opened the sheet is about to go, so focus lands on the add bar instead.
    addInput.current?.focus();
    setEditing(null);
    setUndo(item);
    const pending = deleteItem(item);
    deleting.current.set(item.id, pending);
    const ok = await pending;
    if (deleting.current.get(item.id) === pending) deleting.current.delete(item.id);
    if (!ok) setUndo((cur) => (cur?.id === item.id ? null : cur));
  }, [deleteItem]);
  const onUndo = useCallback((item: VaultItemView) => {
    setUndo(null);
    void undoAfterDelete(deleting.current.get(item.id), () => restoreItem(item));
  }, [restoreItem]);

  const toggle = (item: VaultItemView, done: boolean) => {
    setDone(item.id, done);
    toast(done ? "Moved to Finished" : "Back in your Vault");
  };

  return (
    <div className="page vault">
      <header className="vault-head">
        <h1>Vault</h1>
        <p className="date">Movies, series, videos and articles to get to when there&apos;s time.</p>
      </header>

      <VaultAdd inputRef={addInput} onSaved={(result) => { if (result.status !== "full") add(result.item); }} />

      {loading ? (
        <VaultSkeleton />
      ) : error ? (
        <section className="vault-empty" role="alert">
          <p className="vault-empty-t">Could not load your Vault</p>
          <p className="vault-empty-s">Check your connection and try again.</p>
          <button type="button" className="btn btn-s btn-sm vault-retry" onClick={retry}>Try again</button>
        </section>
      ) : items.length === 0 ? (
        <section className="vault-empty vault-first">
          <span className="vault-first-icons" aria-hidden="true">
            {KINDS.map((k) => <span key={k} className={"vault-first-icon vault-k-" + KIND[k].css}><Icon n={KIND[k].icon} /></span>)}
          </span>
          <p className="vault-empty-t">Your Vault is empty</p>
          <p className="vault-empty-s">Paste a link to a video or article, or type the name of a movie or series. It waits here until you have the time.</p>
        </section>
      ) : (
        <>
          <section aria-label="Filters" className="vault-filters">
            <div role="group" aria-label="Type" className="vault-segs">
              <button type="button" className={"vault-seg" + (kind === "all" ? " on" : "")} aria-pressed={kind === "all"} onClick={() => setKind("all")}>
                All<span className="vault-seg-n">{counts.all}</span>
              </button>
              {KINDS.map((k) => (
                <button key={k} type="button" className={"vault-seg" + (kind === k ? " on" : "")} aria-pressed={kind === k} onClick={() => setKind(k)}>
                  {KIND[k].plural}<span className="vault-seg-n">{counts[k]}</span>
                </button>
              ))}
            </div>
            <div role="group" aria-label="Time available" className="vault-times">
              <span className="vault-times-l">I have time for</span>
              {WINDOWS.map(([mins, label]) => (
                <button key={label} type="button" className={"vault-chip" + (windowMins === mins ? " on" : "")} aria-pressed={windowMins === mins} onClick={() => setWindowMins(mins)}>
                  {label}
                </button>
              ))}
              {windowMins !== null && hiddenUnknown > 0 && (
                <button type="button" className={"vault-unknown" + (includeUnknown ? " on" : "")} aria-pressed={includeUnknown} onClick={() => setIncludeUnknown(!includeUnknown)}>
                  <span className="vault-unknown-box" aria-hidden="true"><Icon n="check" /></span>
                  Include unknown length ({hiddenUnknown})
                </button>
              )}
            </div>
          </section>

          <p className="vault-summary" aria-live="polite">
            {summaryLine(shown.length, kind === "all" ? counts.all : counts[kind], windowMins)}
          </p>

          {shown.length > 0 ? (
            <ul className="vault-grid" aria-label="Saved">
              {shown.map((item) => <VaultCard key={item.id} item={item} now={now} onDone={() => toggle(item, true)} onEdit={() => setEditing(item)} />)}
            </ul>
          ) : windowMins !== null ? (
            <section className="vault-empty">
              <p className="vault-empty-t">Nothing fits that window</p>
              <p className="vault-empty-s">Try a longer window, or save something shorter.</p>
            </section>
          ) : (
            <section className="vault-empty">
              <p className="vault-empty-t">{open.length === 0 ? "All caught up" : `No ${kind === "all" ? "items" : KIND[kind].plural.toLowerCase()} waiting`}</p>
              <p className="vault-empty-s">{open.length === 0 ? "Everything you saved is finished. Save something new for later." : "Pick another type, or save something new."}</p>
            </section>
          )}

          {finished.length > 0 && <FinishedList items={finished} onUndo={(item) => toggle(item, false)} onEdit={setEditing} />}
        </>
      )}

      {editingItem && <VaultEdit key={editingItem.id} item={editingItem} onClose={() => setEditing(null)} onDelete={onDelete} />}
      {undo && <UndoToast key={undo.id} item={undo} onUndo={onUndo} onExpire={() => setUndo((cur) => (cur?.id === undo.id ? null : cur))} />}
    </div>
  );
}

/** Shown after a delete. The item is already gone; Undo saves the browser-held copy again. */
function UndoToast({ item, onUndo, onExpire }: { item: VaultItemView; onUndo: (item: VaultItemView) => void; onExpire: () => void }) {
  // The timer starts once per toast; re-renders of the page must not restart it.
  const expire = useRef(onExpire);
  useEffect(() => { expire.current = onExpire; });
  useEffect(() => {
    const timer = setTimeout(() => expire.current(), UNDO_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className="vault-toast" role="status" aria-live="polite">
      <span className="vault-toast-t">Deleted &ldquo;{item.title}&rdquo;</span>
      <button type="button" className="vault-toast-undo" onClick={() => onUndo(item)}>Undo</button>
    </div>
  );
}

function VaultCard({ item, now, onDone, onEdit }: { item: VaultItemView; now: number; onDone: () => void; onEdit: () => void }) {
  const k = KIND[item.kind];
  const href = openHref(item);
  return (
    <li className={"vault-card vault-k-" + k.css}>
      <Cover item={item} />
      <div className="vault-body">
        <h3 className="vault-title">
          <button type="button" className="vault-title-btn" onClick={onEdit} aria-label={`Edit ${item.title}`}>
            <span className="vault-title-t">{item.title}</span>
          </button>
        </h3>
        <p className="vault-meta">{sourceLabel(item)} · {ageLabel(item.createdAt, now)}</p>
        <p className="vault-kind-m">{k.label}</p>
      </div>
      <div className={"vault-foot" + (href ? "" : " one")}>
        {href && (
          <a className="vault-act vault-open" href={href} target="_blank" rel="noopener noreferrer" aria-label={`Open ${item.title}`}>
            Open<Icon n="out" />
          </a>
        )}
        <button type="button" className="vault-act" onClick={onDone} aria-label={`Mark ${item.title} as ${k.verb.toLowerCase()}`}>
          <Icon n="check" />
          {k.verb}
        </button>
      </div>
    </li>
  );
}

function Cover({ item }: { item: VaultItemView }) {
  const k = KIND[item.kind];
  const poster = posterUrl(item.posterPath, "w342");
  const src = poster ?? item.imageUrl;
  const [failed, setFailed] = useState<string | null>(null);
  const length = lengthLabel(item);
  const showImage = !!src && failed !== src;
  return (
    <div className={"vault-cover" + (showImage ? (poster ? " poster" : " photo") : "")}>
      {showImage ? (
        <>
          {poster && (
            // eslint-disable-next-line @next/next/no-img-element -- a blurred copy of the poster fills the wide card cover; never next/image (spec)
            <img className="vault-backdrop" src={src} alt="" referrerPolicy="no-referrer" loading="lazy" decoding="async" aria-hidden="true" />
          )}
          {/* eslint-disable-next-line @next/next/no-img-element -- TMDB posters and linked images load as plain images, never through next/image (spec) */}
          <img className="vault-img" src={src} alt="" referrerPolicy="no-referrer" loading="lazy" decoding="async" onError={() => setFailed(src)} />
        </>
      ) : (
        <span className="vault-glyph" aria-hidden="true"><Icon n={k.icon} /></span>
      )}
      <span className="vault-kind">{k.label}</span>
      {length && <span className="vault-len">{length}</span>}
    </div>
  );
}

function FinishedList({ items, onUndo, onEdit }: { items: VaultItemView[]; onUndo: (item: VaultItemView) => void; onEdit: (item: VaultItemView) => void }) {
  const [all, setAll] = useState(false);
  const visible = all ? items : items.slice(0, FINISHED_PREVIEW);
  return (
    <section className="vault-done" aria-labelledby="vault-done-h">
      <h2 id="vault-done-h">Finished · {items.length}</h2>
      <ul className="vault-done-list">
        {visible.map((item) => (
          <li key={item.id} className="vault-done-row">
            <span className="vault-done-tick" aria-hidden="true"><Icon n="check" /></span>
            <button type="button" className="vault-done-title" onClick={() => onEdit(item)} aria-label={`Edit ${item.title}`}>{item.title}</button>
            <span className="vault-done-kind">{KIND[item.kind].label}</span>
            <button type="button" className="vault-undo" onClick={() => onUndo(item)} aria-label={`Undo: move ${item.title} back to your Vault`}>Undo</button>
          </li>
        ))}
      </ul>
      {items.length > FINISHED_PREVIEW && (
        <button type="button" className="vault-more" onClick={() => setAll(!all)} aria-expanded={all}>
          {all ? "Show fewer" : `Show all ${items.length}`}
        </button>
      )}
    </section>
  );
}

function VaultSkeleton() {
  return (
    <div className="vault-skel" aria-busy="true" aria-label="Loading your Vault">
      <div className="vault-skel-bar w-filters" />
      <div className="vault-skel-bar w-summary" />
      <div className="vault-grid">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="vault-card vault-skel-card">
            <div className="vault-cover" />
            <div className="vault-body">
              <div className="vault-skel-bar w-title" />
              <div className="vault-skel-bar w-meta" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
