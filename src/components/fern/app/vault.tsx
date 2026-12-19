"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { qk } from "@/components/query-keys";
import { authClient } from "@/lib/auth-client";
import { defaultWatchUrl, emptyState, filterVault, isWatching, lengthLabel, matchesSearch, nextUndo, normalizeWatchUrl, parseLength, pickOne, posterUrl, progressLabel, summaryLine, undoAfterDelete, VAULT_LIMITS, watchButton, WATCH_URL_MESSAGE, type VaultItemView, type VaultKind, type VaultSort } from "@/lib/fern/vault";
import { Icon, type IconName } from "../icon";
import { useFern } from "../store";
import { useVault } from "../hooks/vault";
import { VaultAdd } from "./vault-add";
import { isCoarsePointer, VaultEdit } from "./vault-edit";
import { PageIntro } from "../intro/page-intro";
import type { VaultPatch } from "@/server/vault";

const KIND: Record<VaultKind, { label: string; plural: string; verb: "Watched" | "Read"; icon: IconName; css: string }> = {
  MOVIE: { label: "Movie", plural: "Movies", verb: "Watched", icon: "film", css: "movie" },
  SERIES: { label: "Series", plural: "Series", verb: "Watched", icon: "tv", css: "series" },
  VIDEO: { label: "Video", plural: "Videos", verb: "Watched", icon: "play", css: "video" },
  ARTICLE: { label: "Article", plural: "Articles", verb: "Read", icon: "article", css: "article" },
};
const KINDS: VaultKind[] = ["MOVIE", "SERIES", "VIDEO", "ARTICLE"];
const WINDOWS: [number | null, string][] = [[null, "Any"], [20, "20 min"], [60, "1 hour"], [120, "2 hours"]];
const SORTS: [VaultSort, string][] = [["newest", "Newest first"], ["oldest", "Oldest first"], ["shortest", "Shortest first"]];
const FINISHED_PREVIEW = 8;
/** Long enough to read and reach (WCAG 2.2.1), and paused while the toast is hovered or focused. */
const UNDO_MS = 10_000;
/** After a pause, the toast never vanishes sooner than this. */
const UNDO_RESUME_MIN_MS = 2000;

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

type LinkEditor = { offered: boolean; initial: string | null };

/** An episode offer must use the current default and must never interrupt a draft or the edit sheet. */
export function episodeLinkOffer(current: LinkEditor | null, watchUrl: string | null, sheetOpen: boolean): LinkEditor | null {
  if (current || sheetOpen || watchUrl === null) return current;
  return { offered: true, initial: watchUrl };
}

const vaultSheetOpen = (doc: Document) => !!doc.querySelector('.vault-sheet[role="dialog"]');

/** Delayed focus must respect the portal's current presence, even if it opened after the write started. */
export function focusCardControl(control: HTMLElement | null, onlyIfFocusLost = false) {
  if (!control?.isConnected) return;
  const doc = control.ownerDocument;
  if (vaultSheetOpen(doc)) return;
  if (onlyIfFocusLost && doc.activeElement !== null && doc.activeElement !== doc.body) return;
  control.focus();
}

export function VaultView() {
  const { items, loading, error, retry, setDone, add, editItem, setWatchLink, deleteItem, restoreItem, track } = useVault();
  const client = useQueryClient();
  const { data: session } = authClient.useSession();
  const { toast } = useFern();
  const now = useHourClock();
  const [kind, setKind] = useState<"all" | VaultKind>("all");
  const [windowMins, setWindowMins] = useState<number | null>(null);
  const [includeUnknown, setIncludeUnknown] = useState(false);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<VaultSort>("newest");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  // The suggestion from "Pick something for me", shown above the list until it is dismissed or acted on.
  const [pickedId, setPickedId] = useState<string | null>(null);

  const open = useMemo(() => items.filter((i) => i.doneAt === null), [items]);
  // Finished items follow the search too, so something already seen can still be found.
  const finished = useMemo(
    () => items.filter((i) => i.doneAt !== null && matchesSearch(i, search)).sort((x, y) => (x.doneAt! < y.doneAt! ? 1 : x.doneAt! > y.doneAt! ? -1 : 0)),
    [items, search],
  );
  const counts = useMemo(() => {
    const c = { all: open.length, MOVIE: 0, SERIES: 0, VIDEO: 0, ARTICLE: 0 };
    for (const i of open) c[i.kind] += 1;
    return c;
  }, [open]);
  const { shown, hiddenUnknown } = useMemo(() => filterVault(items, { kind, windowMins, includeUnknown, query: search, favoritesOnly, sort }), [items, kind, windowMins, includeUnknown, search, favoritesOnly, sort]);
  // The toggle stays mounted so it can collapse smoothly; keep its last count so the label does not change while it closes.
  const unknownOpen = windowMins !== null && hiddenUnknown > 0;
  const [unknownCount, setUnknownCount] = useState(hiddenUnknown);
  if (unknownOpen && unknownCount !== hiddenUnknown) setUnknownCount(hiddenUnknown);

  const [editing, setEditing] = useState<VaultItemView | null>(null);
  const [undo, setUndo] = useState<VaultItemView | null>(null);
  // The sheet always shows the current copy of the item, so an edit made elsewhere is not overwritten by a stale one.
  const editingItem = editing ? items.find((i) => i.id === editing.id) ?? null : null;
  const currentWatchUrl = (id: string) => {
    // The action reconciles its cache before resolving, which may precede the component's render.
    const current = client.getQueryData<VaultItemView[]>(qk.vault(session?.user.id ?? ""))?.find((i) => i.id === id);
    return current ? defaultWatchUrl(current) : null;
  };

  // Deletes still on their way to the server, so Undo can wait for one before saving the item again.
  const deleting = useRef(new Map<string, Promise<boolean>>());
  const addInput = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const summary = useRef<HTMLParagraphElement>(null);

  /** A place for focus that opens no on-screen keyboard: the list summary, or the heading once the Vault is empty. */
  const focusSafe = useCallback((summaryStays: boolean) => {
    (summaryStays && summary.current?.isConnected ? summary.current : heading.current)?.focus();
  }, []);

  const onDelete = useCallback(async (item: VaultItemView) => {
    // The card that opened the sheet is about to go. On desktop focus lands on the add bar; on touch it goes
    // somewhere that opens no keyboard, so the keyboard does not cover the Undo toast.
    if (isCoarsePointer()) focusSafe(items.length > 1);
    else addInput.current?.focus();
    setEditing(null);
    setUndo(item);
    const pending = deleteItem(item);
    deleting.current.set(item.id, pending);
    const ok = await pending;
    if (deleting.current.get(item.id) === pending) deleting.current.delete(item.id);
    if (!ok) setUndo((cur) => (cur?.id === item.id ? null : cur));
  }, [deleteItem, focusSafe, items.length]);
  // The toast goes away while the item is saved again; a failed restore brings it back with the same item.
  const onUndo = useCallback(async (item: VaultItemView) => {
    focusSafe(true);
    setUndo(null);
    const restored = await undoAfterDelete(deleting.current.get(item.id), () => restoreItem(item));
    setUndo((cur) => nextUndo(cur, item, restored));
  }, [restoreItem, focusSafe]);

  const toggle = (item: VaultItemView, done: boolean) => {
    setDone(item.id, done);
    toast(done ? "Moved to Finished" : "Back in your Vault");
  };
  /** The row holding this control is about to leave its list: focus the same control on a neighbouring row, else the summary. */
  const focusNeighbour = (e: MouseEvent<HTMLElement>, selector: string) => {
    const row = e.currentTarget.closest("li");
    const next = (row?.nextElementSibling ?? row?.previousElementSibling)?.querySelector<HTMLElement>(selector);
    if (next) next.focus();
    else focusSafe(true);
  };
  const kindOpen = kind === "all" ? counts.all : counts[kind];
  const empty = emptyState({ kindOpen, totalOpen: counts.all, windowMins, plural: kind === "all" ? "items" : KIND[kind].plural, query: search, favoritesOnly });
  const picked = pickedId ? shown.find((i) => i.id === pickedId) ?? null : null;
  const pickedAction = picked ? watchButton(picked) : null;
  const pickForMe = () => {
    const next = pickOne(shown, pickedId);
    setPickedId(next?.id ?? null);
    if (next) requestAnimationFrame(() => document.getElementById("vault-pick")?.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }));
  };

  return (
    <div className="page vault">
      <PageIntro page="vault" />
      <header className="vault-head">
        <h1 ref={heading} tabIndex={-1}>Vault</h1>
        <p className="date">Movies, series, videos and articles to get to when there&apos;s time.</p>
      </header>

      <VaultAdd inputRef={addInput} track={track} onSaved={(result) => { if (result.status !== "full") add(result.item); }} />

      {/* Fixed on screen, but placed here in the DOM so Tab reaches Undo right after the add bar. */}
      {undo && <UndoToast key={undo.id} item={undo} onUndo={(item) => void onUndo(item)} onExpire={() => setUndo((cur) => (cur?.id === undo.id ? null : cur))} />}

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
            <div role="group" aria-label="Type" className="vault-segs" data-tour="vault-types">
              <button type="button" className={"vault-seg" + (kind === "all" ? " on" : "")} aria-pressed={kind === "all"} onClick={() => setKind("all")}>
                All<span className="vault-seg-n">{counts.all}</span>
              </button>
              {KINDS.map((k) => (
                <button key={k} type="button" className={"vault-seg" + (kind === k ? " on" : "")} aria-pressed={kind === k} onClick={() => setKind(k)}>
                  {KIND[k].plural}<span className="vault-seg-n">{counts[k]}</span>
                </button>
              ))}
            </div>
            <div role="group" aria-label="Time available" className="vault-times" data-tour="vault-time">
              <span className="vault-times-l">I have time for</span>
              {WINDOWS.map(([mins, label]) => (
                <button key={label} type="button" className={"vault-chip" + (windowMins === mins ? " on" : "")} aria-pressed={windowMins === mins} onClick={() => setWindowMins(mins)}>
                  {label}
                </button>
              ))}
            </div>
            <div className="vault-find">
              <label className="vault-search">
                <Icon n="search" />
                <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search your Vault" aria-label="Search your Vault by title, site or note" autoComplete="off" spellCheck={false} />
              </label>
              <button type="button" className={"vault-chip vault-fav-chip" + (favoritesOnly ? " on" : "")} aria-pressed={favoritesOnly} onClick={() => setFavoritesOnly(!favoritesOnly)}>
                <Icon n="heart" />Favorites
              </button>
              <label className="vault-sort">
                <span className="vault-sr">Sort</span>
                <select value={sort} onChange={(e) => setSort(e.target.value as VaultSort)} aria-label="Sort order">
                  {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </label>
            </div>
          </section>

          {/* The unknown-length toggle lives on the summary row, so picking a time chip never resizes the filter row. */}
          <div className="vault-sumrow">
            <p className="vault-summary" aria-live="polite" ref={summary} tabIndex={-1}>
              {summaryLine(shown.length, kindOpen, windowMins)}
            </p>
            <button type="button" className="vault-pickbtn" onClick={pickForMe} disabled={shown.length === 0}>
              <Icon n="shuffle" />Pick something for me
            </button>
            {/* Always mounted so the phone layout can animate it open; hidden state is visibility:hidden (not focusable, not announced). */}
            <div className="vault-unknown-wrap" data-open={unknownOpen}>
              <div className="vault-unknown-in">
                <button type="button" className={"vault-unknown" + (includeUnknown ? " on" : "")} aria-pressed={includeUnknown} tabIndex={unknownOpen ? undefined : -1} onClick={() => setIncludeUnknown(!includeUnknown)}>
                  <span className="vault-unknown-box" aria-hidden="true"><Icon n="check" /></span>
                  Include unknown length ({unknownCount})
                </button>
              </div>
            </div>
          </div>

          {picked && (
            <section className="vault-pick" id="vault-pick" aria-label="Suggestion">
              <p className="vault-pick-l">How about</p>
              <p className="vault-pick-t">{picked.title}</p>
              <p className="vault-pick-m">{[KIND[picked.kind].label, lengthLabel(picked)].filter(Boolean).join(" · ")}</p>
              {picked.note && <p className="vault-pick-n">&ldquo;{picked.note}&rdquo;</p>}
              <div className="vault-pick-a">
                <button type="button" className="vault-primary" onClick={() => { toggle(picked, true); setPickedId(null); }}>{KIND[picked.kind].verb}</button>
                {pickedAction && <a className="vault-ghost" href={pickedAction.href} target="_blank" rel="noopener noreferrer" aria-label={`${pickedAction.label} ${picked.title}`}>{pickedAction.label}</a>}
                <button type="button" className="vault-ghost" onClick={pickForMe} disabled={shown.length < 2}>Try another</button>
                <button type="button" className="vault-ghost" onClick={() => setPickedId(null)} aria-label="Dismiss suggestion">Not now</button>
              </div>
            </section>
          )}

          {shown.length > 0 ? (
            <ul className="vault-grid" aria-label="Saved">
              {shown.map((item) => (
                <VaultCard key={item.id} item={item} now={now} picked={item.id === pickedId} onEdit={() => setEditing(item)} onDelete={() => void onDelete(item)}
                  onFavorite={() => void editItem(item.id, { favorite: !item.favorite })} onEditItem={(patch) => editItem(item.id, patch)} onWatchLink={(url) => setWatchLink(item.id, url)}
                  sheetOpen={editingItem !== null} currentWatchUrl={() => currentWatchUrl(item.id)}
                  onDone={(e) => { focusNeighbour(e, ".vault-watched"); toggle(item, true); }} />
              ))}
            </ul>
          ) : (
            <section className="vault-empty">
              <p className="vault-empty-t">{empty.title}</p>
              <p className="vault-empty-s">{empty.body}</p>
            </section>
          )}

          {finished.length > 0 && (
            <FinishedList items={finished} onEdit={setEditing} onDelete={(item) => void onDelete(item)}
              onUndo={(item, e) => { focusNeighbour(e, ".vault-undo"); toggle(item, false); }} />
          )}
        </>
      )}

      {editingItem && <VaultEdit key={editingItem.id} item={editingItem} onClose={() => setEditing(null)} onDelete={onDelete} />}
    </div>
  );
}

/** Shown after a delete. The item is already gone; Undo saves the browser-held copy again. */
function UndoToast({ item, onUndo, onExpire }: { item: VaultItemView; onUndo: (item: VaultItemView) => void; onExpire: () => void }) {
  // The timer starts once per toast; re-renders of the page must not restart it. Hover or focus inside pauses it.
  const expire = useRef(onExpire);
  useEffect(() => { expire.current = onExpire; });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const left = useRef(UNDO_MS);
  const startedAt = useRef(0);
  const held = useRef({ hover: false, focus: false });

  const run = useCallback(() => {
    if (timer.current !== null) return;
    startedAt.current = Date.now();
    timer.current = setTimeout(() => expire.current(), left.current);
  }, []);
  const sync = () => {
    if (!held.current.hover && !held.current.focus) return run();
    if (timer.current === null) return;
    clearTimeout(timer.current);
    timer.current = null;
    left.current = Math.max(UNDO_RESUME_MIN_MS, left.current - (Date.now() - startedAt.current));
  };
  useEffect(() => {
    run();
    return () => { if (timer.current !== null) clearTimeout(timer.current); timer.current = null; };
  }, [run]);

  return (
    <div
      className="vault-toast" role="status" aria-live="polite"
      onPointerEnter={() => { held.current.hover = true; sync(); }}
      onPointerLeave={() => { held.current.hover = false; sync(); }}
      onFocus={() => { held.current.focus = true; sync(); }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) { held.current.focus = false; sync(); } }}
    >
      <span className="vault-toast-t">Deleted &ldquo;{item.title}&rdquo;</span>
      <button type="button" className="vault-toast-undo" onClick={() => onUndo(item)}>Undo</button>
    </div>
  );
}

function VaultCard({ item, now, picked, onDone, onEdit, onDelete, onFavorite, onEditItem, onWatchLink, sheetOpen, currentWatchUrl }: {
  item: VaultItemView; now: number; picked: boolean; onDone: (e: MouseEvent<HTMLButtonElement>) => void; onEdit: () => void; onDelete: () => void;
  onFavorite: () => void; onEditItem: (patch: VaultPatch) => Promise<boolean>; onWatchLink: (url: string | null) => Promise<boolean>;
  sheetOpen: boolean; currentWatchUrl: () => string | null;
}) {
  const k = KIND[item.kind];
  const action = watchButton(item);
  const watching = isWatching(item);
  const progress = progressLabel(item);
  const watchUrl = defaultWatchUrl(item);
  const [linkEditor, setLinkEditor] = useState<LinkEditor | null>(null);
  const [otherLinksOpen, setOtherLinksOpen] = useState(false);
  const otherLinksId = useId();
  const linkTrigger = useRef<HTMLButtonElement>(null);
  const closeLinkEditor = () => {
    setLinkEditor(null);
    requestAnimationFrame(() => focusCardControl(linkTrigger.current, true));
  };
  const offerWatchLink = () => {
    const current = currentWatchUrl();
    const modal = vaultSheetOpen(document);
    setLinkEditor((previous) => episodeLinkOffer(previous, current, modal));
  };
  return (
    <li className={"vault-card vault-k-" + k.css + (picked ? " picked" : "")}>
      <Cover item={item} />
      <div className="vault-body">
        <div className="vault-head">
          <h3 className="vault-title">
            <button type="button" className="vault-title-btn" onClick={onEdit} aria-label={`Edit ${item.title}`}>
              <span className="vault-title-t">{item.title}</span>
            </button>
          </h3>
          <ItemTools title={item.title} onEdit={onEdit} onDelete={onDelete} favorite={item.favorite} onFavorite={onFavorite} />
        </div>
        <p className="vault-meta">{sourceLabel(item)} · {ageLabel(item.createdAt, now)}</p>
        {item.note && <p className="vault-note-t">{item.note}</p>}
        <p className="vault-kind-m">{k.label}</p>
        {item.kind === "SERIES" && <SeriesProgress item={item} watching={watching} progress={progress} onEditItem={onEditItem} onNextSaved={offerWatchLink} />}
        {item.lengthMins === null && <AddLength item={item} onEditItem={onEditItem} />}
        <div className="vault-watch-controls">
          {linkEditor === null && (
            <button type="button" ref={linkTrigger} className="vault-start" onClick={() => setLinkEditor({ offered: false, initial: watchUrl })} aria-label={`${watchUrl ? "Change link" : "Add watch link"} for ${item.title}`}>
              {watchUrl ? "Change link" : "Add watch link"}
            </button>
          )}
          {item.watchLinks.length > 1 && (
            <button type="button" className="vault-start" onClick={() => setOtherLinksOpen(!otherLinksOpen)} aria-label={`${item.watchLinks.length} links for ${item.title}`} aria-expanded={otherLinksOpen} aria-controls={otherLinksId}>
              {item.watchLinks.length} links
            </button>
          )}
        </div>
        {linkEditor !== null && <WatchLinkField item={item} initial={linkEditor.initial} offered={linkEditor.offered} hidden={linkEditor.offered && sheetOpen} current={watchUrl} onSave={onWatchLink} onClose={closeLinkEditor} />}
        {item.watchLinks.length > 1 && (
          <ul className="vault-other-links" id={otherLinksId} hidden={!otherLinksOpen}>
            {item.watchLinks.slice(1).map((link) => (
              <li key={link.url}><a href={link.url} target="_blank" rel="noopener noreferrer">{link.label ?? new URL(link.url).hostname}<Icon n="out" /></a></li>
            ))}
          </ul>
        )}
      </div>
      <div className={"vault-foot" + (action ? "" : " one")}>
        {action && (
          <a className="vault-act vault-open" href={action.href} target="_blank" rel="noopener noreferrer" aria-label={`${action.label} ${item.title}`}>
            <span>{action.label}</span><Icon n="out" />
          </a>
        )}
        <button type="button" className="vault-act vault-watched" onClick={onDone} aria-label={`Mark ${item.title} as ${k.verb.toLowerCase()}`}>
          <Icon n="check" />
          {k.verb}
        </button>
      </div>
    </li>
  );
}

/** A series is either waiting or being watched; once watched it shows where you are, with a step to the next episode. */
function SeriesProgress({ item, watching, progress, onEditItem, onNextSaved }: { item: VaultItemView; watching: boolean; progress: string | null; onEditItem: (patch: VaultPatch) => Promise<boolean>; onNextSaved: () => void }) {
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  if (!watching) {
    return <button type="button" className="vault-start" onClick={() => void onEditItem({ watching: true })} aria-label={`Start watching ${item.title}`}>Start watching</button>;
  }
  const next = (item.episode ?? 0) + 1;
  const nextEpisode = async () => {
    if (pending.current || next > VAULT_LIMITS.progressMax) return;
    pending.current = true;
    setBusy(true);
    try {
      if (await onEditItem({ episode: next })) onNextSaved();
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  return (
    <div className="vault-watching">
      <span className="vault-watch-pill">Watching{progress ? ` · ${progress}` : ""}</span>
      <button type="button" className="vault-start" disabled={busy || next > VAULT_LIMITS.progressMax} onClick={() => void nextEpisode()} aria-label={`Finished episode ${item.episode ?? 0} of ${item.title}; go to episode ${next}`}>
        Next episode
      </button>
    </div>
  );
}

/** The same inline field adds, replaces or clears the default link. An episode step offers it without requiring a change. */
function WatchLinkField({ item, initial, offered, hidden, current, onSave, onClose }: {
  item: VaultItemView; initial: string | null; offered: boolean; hidden: boolean; current: string | null; onSave: (url: string | null) => Promise<boolean>; onClose: () => void;
}) {
  // An offer shows the link as it is now, even if the edit window changed it while the offer was hidden. Typing takes over.
  const base = offered ? current : initial;
  const [typed, setTyped] = useState<string | null>(null);
  const value = typed ?? base ?? "";
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const refocusAfterFailure = useRef(false);
  const errorId = useId();
  useEffect(() => { focusCardControl(input.current); }, []);
  useEffect(() => {
    if (offered && !hidden && current === null && typed === null && !pending.current) onClose();
  }, [offered, hidden, current, typed, onClose]);
  useEffect(() => {
    if (!busy && refocusAfterFailure.current) {
      refocusAfterFailure.current = false;
      focusCardControl(input.current, true);
    }
  }, [busy, error]);
  const save = async () => {
    if (pending.current) return;
    const trimmed = value.trim();
    const clearing = base !== null && trimmed === "";
    const normalized = clearing ? null : normalizeWatchUrl(trimmed);
    if (!clearing && normalized === null) {
      setError(WATCH_URL_MESSAGE);
      return;
    }
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      if (await onSave(normalized)) onClose();
      else {
        setError("Could not save the link. Please try again.");
        refocusAfterFailure.current = true;
      }
    } catch {
      setError("Could not save the link. Please try again.");
      refocusAfterFailure.current = true;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  return (
    <div hidden={hidden}>
      <form className="vault-len-in vault-watch-in" onSubmit={(e) => { e.preventDefault(); void save(); }} aria-busy={busy}
        onKeyDown={(e) => { if (e.key === "Escape" && !pending.current) { e.preventDefault(); e.stopPropagation(); onClose(); } }}>
        <input ref={input} value={value} onChange={(e) => { setTyped(e.target.value); setError(""); }} inputMode="url" autoComplete="off" autoCapitalize="off" spellCheck={false}
          disabled={busy} placeholder="https://" aria-label={`Watch link for ${item.title}`} aria-invalid={!!error} aria-describedby={error ? errorId : undefined} />
        <button type="submit" disabled={busy}>{busy ? "Saving" : "Set"}</button>
        <button type="button" className="vault-watch-cancel" disabled={busy} onClick={onClose}>{offered ? "Skip" : "Cancel"}</button>
      </form>
      {error && <p className="vault-field-err vault-watch-error" id={errorId} role="alert">{error}</p>}
    </div>
  );
}

/** A length is what puts an item in a time window, so one with none gets a quick way to say it. */
function AddLength({ item, onEditItem }: { item: VaultItemView; onEditItem: (patch: VaultPatch) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const parsed = parseLength(value);
  const ok = parsed.ok && parsed.value !== null;
  const unit = item.kind === "SERIES" ? "minutes per episode" : "minutes";
  if (!open) return <button type="button" className="vault-start" onClick={() => setOpen(true)} aria-label={`Add a length for ${item.title}`}>Add length</button>;
  const save = async () => {
    if (!ok || busy) return;
    setBusy(true);
    const saved = await onEditItem({ lengthMins: parsed.value });
    setBusy(false);
    if (saved) setOpen(false);
  };
  return (
    <form className="vault-len-in" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <input value={value} onChange={(e) => setValue(e.target.value)} inputMode="numeric" autoComplete="off" autoFocus placeholder={unit} aria-label={`Length of ${item.title} in ${unit}`} aria-invalid={value.trim() !== "" && !ok}
        onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } }} />
      <button type="submit" disabled={!ok || busy}>Set</button>
    </form>
  );
}

/** Edit and Delete on the item itself, so neither hides behind the title. Delete shows the Undo toast, so it needs no confirm. */
function ItemTools({ title, onEdit, onDelete, favorite, onFavorite }: { title: string; onEdit: () => void; onDelete: () => void; favorite?: boolean; onFavorite?: () => void }) {
  return (
    <div className="vault-tools">
      {onFavorite && (
        <button type="button" className={"vault-tool fav" + (favorite ? " on" : "")} onClick={onFavorite} aria-pressed={favorite} aria-label={`${favorite ? "Remove" : "Add"} ${title} ${favorite ? "from" : "to"} favorites`} title="Favorite"><Icon n="heart" /></button>
      )}
      <button type="button" className="vault-tool" onClick={onEdit} aria-label={`Edit ${title}`} title="Edit"><Icon n="pen" /></button>
      <button type="button" className="vault-tool del" onClick={onDelete} aria-label={`Delete ${title}`} title="Delete"><Icon n="trash" /></button>
    </div>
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

function FinishedList({ items, onUndo, onEdit, onDelete }: {
  items: VaultItemView[]; onUndo: (item: VaultItemView, e: MouseEvent<HTMLButtonElement>) => void; onEdit: (item: VaultItemView) => void; onDelete: (item: VaultItemView) => void;
}) {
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
            <button type="button" className="vault-undo" onClick={(e) => onUndo(item, e)} aria-label={`Undo: move ${item.title} back to your Vault`}>Undo</button>
            <ItemTools title={item.title} onEdit={() => onEdit(item)} onDelete={() => onDelete(item)} />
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
