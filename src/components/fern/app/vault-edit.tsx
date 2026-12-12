"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { editVaultItem } from "@/app/actions/vault";
import { parseLength, parseProgress, VAULT_LIMITS, type VaultItemView, type VaultKind } from "@/lib/fern/vault";
import type { VaultPatch } from "@/server/vault";
import { Icon } from "../icon";
import { useVault } from "../hooks/vault";
import { inPopup } from "@/lib/fern/fields";
import { Choice } from "../fields";
import { useFern } from "../store";

const KIND_OPTIONS: [VaultKind, string][] = [["MOVIE", "Movie"], ["SERIES", "Series"], ["VIDEO", "Video"], ["ARTICLE", "Article"]];
const LENGTH_MESSAGE = `Enter a whole number of minutes from ${VAULT_LIMITS.lengthMin} to 1,440, or leave it empty.`;

const FOCUSABLE = 'button:not(:disabled),input:not(:disabled),select:not(:disabled),a[href],[tabindex]:not([tabindex="-1"])';

/** Phones and tablets: focusing a text field there opens the on-screen keyboard, which covers the sheet's buttons. */
export function isCoarsePointer(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
}

/**
 * Edit one saved item: title, length and (for typed items) kind. Delete lives here too; after a
 * delete the opener is about to disappear, so the caller places focus instead (onDelete).
 */
export function VaultEdit({ item, onClose, onDelete }: { item: VaultItemView; onClose: () => void; onDelete?: (item: VaultItemView) => void }) {
  const { replace, remove } = useVault();
  const { toast } = useFern();
  const uid = useId();
  const dialog = useRef<HTMLFormElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [title, setTitle] = useState(item.title);
  const [length, setLength] = useState(item.lengthMins === null ? "" : String(item.lengthMins));
  const [kind, setKind] = useState<VaultKind>(item.kind);
  const [note, setNote] = useState(item.note ?? "");
  const [favorite, setFavorite] = useState(item.favorite);
  const [watching, setWatching] = useState(item.startedAt !== null);
  const [season, setSeason] = useState(item.season === null ? "" : String(item.season));
  const [episode, setEpisode] = useState(item.episode === null ? "" : String(item.episode));
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const parsed = parseLength(length);
  const titleOk = title.trim().length > 0 && title.trim().length <= VAULT_LIMITS.title;
  const lengthError = !parsed.ok;
  const seasonP = parseProgress(season), episodeP = parseProgress(episode);
  const isSeries = kind === "SERIES";
  const valid = titleOk && parsed.ok && (!isSeries || (seasonP.ok && episodeP.ok)) && note.trim().length <= VAULT_LIMITS.note;
  const showLengthError = lengthError && (touched || length.trim() !== "");

  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });

  // Focus moves in, is trapped while open, and returns to whatever opened the sheet (unless it was deleted).
  // Keys are handled on the document, so Escape and the trap work even when a click left focus on the page body.
  useEffect(() => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const root = dialog.current;
    // On touch the sheet itself takes focus, so the keyboard does not open over Save and Delete.
    if (isCoarsePointer()) root?.focus();
    else root?.querySelector<HTMLElement>("input")?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (!root) return;
      if (e.key === "Escape" && !inPopup(e)) { e.preventDefault(); close.current(); return; }
      if (e.key !== "Tab") return;
      const nodes = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (!nodes.length) { e.preventDefault(); root.focus(); return; }
      const firstNode = nodes[0], lastNode = nodes[nodes.length - 1];
      const active = document.activeElement;
      if (!(active instanceof Node) || active === root || !root.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? lastNode : firstNode).focus();
      } else if (e.shiftKey && active === firstNode) { e.preventDefault(); lastNode.focus(); }
      else if (!e.shiftKey && active === lastNode) { e.preventDefault(); firstNode.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
      if (opener.current?.isConnected) opener.current.focus();
    };
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid || busy) return;
    const patch: VaultPatch = {};
    if (title.trim() !== item.title) patch.title = title.trim();
    if (parsed.ok && parsed.value !== item.lengthMins) patch.lengthMins = parsed.value;
    if (item.tmdbId === null && kind !== item.kind) patch.kind = kind;
    if (note.trim() !== (item.note ?? "")) patch.note = note.trim() || null;
    if (favorite !== item.favorite) patch.favorite = favorite;
    if (isSeries) {
      if (watching !== (item.startedAt !== null)) patch.watching = watching;
      if (seasonP.ok && seasonP.value !== item.season) patch.season = seasonP.value;
      if (episodeP.ok && episodeP.value !== item.episode) patch.episode = episodeP.value;
    }
    if (!Object.keys(patch).length) return onClose();
    setBusy(true);
    setError("");
    try {
      const result = await editVaultItem(item.id, patch);
      if (result.ok) {
        replace(item.id, result.item);
        toast("Saved");
        onClose();
      } else if (result.rejected === "missing") {
        remove(item.id);
        toast("That item is no longer in your Vault");
        onClose();
      } else {
        setError("Those details were not accepted. Check the title and length, then try again.");
        setBusy(false);
      }
    } catch {
      setError("Could not save. Check your connection and try again.");
      setBusy(false);
    }
  };

  return createPortal(
    <div className="vault-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        ref={dialog} className="vault-sheet" role="dialog" aria-modal="true" aria-labelledby={uid + "-h"} tabIndex={-1}
        onSubmit={submit} noValidate
      >
        <span className="vault-sheet-grab" aria-hidden="true" />
        <div className="vault-sheet-head">
          <h2 id={uid + "-h"}>Edit item</h2>
          <button type="button" className="vault-sheet-x" onClick={onClose} aria-label="Close"><Icon n="x" /></button>
        </div>

        <div className="vault-field">
          <label htmlFor={uid + "-t"}>Title</label>
          <input
            id={uid + "-t"} className="vault-text" value={title} maxLength={VAULT_LIMITS.title} autoComplete="off"
            aria-invalid={!titleOk} aria-describedby={titleOk ? undefined : uid + "-te"} onChange={(e) => { setTitle(e.target.value); setError(""); }}
          />
          {!titleOk && <p className="vault-field-err" id={uid + "-te"}>Give it a title.</p>}
        </div>

        <div className="vault-field">
          <label htmlFor={uid + "-l"}>Length in minutes</label>
          <input
            id={uid + "-l"} className="vault-text" value={length} inputMode="numeric" autoComplete="off" placeholder="Unknown"
            aria-invalid={showLengthError} aria-describedby={uid + "-ld"}
            onChange={(e) => { setLength(e.target.value); setError(""); }} onBlur={() => setTouched(true)}
          />
          <p className={"vault-field-hint" + (showLengthError ? " err" : "")} id={uid + "-ld"} role={showLengthError ? "alert" : undefined}>
            {showLengthError ? LENGTH_MESSAGE : "Optional. It decides which time window the item fits."}
          </p>
        </div>

        {item.tmdbId === null && (
          <div className="vault-field">
            <label htmlFor={uid + "-k"}>Type</label>
            <Choice<VaultKind> id={uid + "-k"} className="w-full" value={kind} onChange={setKind} options={KIND_OPTIONS.map(([value, label]) => ({ value, label }))} />
          </div>
        )}

        {isSeries && (
          <div className="vault-field">
            <span className="vault-label" id={uid + "-pl"}>Progress</span>
            <button type="button" className={"vault-unknown" + (watching ? " on" : "")} aria-pressed={watching} onClick={() => setWatching(!watching)}>
              <span className="vault-unknown-box" aria-hidden="true"><Icon n="check" /></span>
              I&apos;m watching this
            </button>
            <div className="vault-prog" role="group" aria-labelledby={uid + "-pl"}>
              <label htmlFor={uid + "-s"}>Season</label>
              <input id={uid + "-s"} className="vault-text" value={season} inputMode="numeric" autoComplete="off" placeholder="—" aria-invalid={!seasonP.ok}
                onChange={(e) => { setSeason(e.target.value); if (e.target.value.trim()) setWatching(true); setError(""); }} />
              <label htmlFor={uid + "-e"}>Episode</label>
              <input id={uid + "-e"} className="vault-text" value={episode} inputMode="numeric" autoComplete="off" placeholder="—" aria-invalid={!episodeP.ok}
                onChange={(e) => { setEpisode(e.target.value); if (e.target.value.trim()) setWatching(true); setError(""); }} />
            </div>
            {(!seasonP.ok || !episodeP.ok) && <p className="vault-field-hint err" role="alert">Use a whole number from 1 to {VAULT_LIMITS.progressMax}, or leave it empty.</p>}
          </div>
        )}

        <div className="vault-field">
          <label htmlFor={uid + "-n"}>Why I saved this</label>
          <textarea id={uid + "-n"} className="vault-text vault-note-in" rows={3} value={note} maxLength={VAULT_LIMITS.note} placeholder="A recommendation, a reason, who to watch it with"
            onChange={(e) => { setNote(e.target.value); setError(""); }} />
          <p className="vault-field-hint">Optional. {VAULT_LIMITS.note - note.length} characters left.</p>
        </div>

        <div className="vault-field">
          <button type="button" className={"vault-unknown" + (favorite ? " on" : "")} aria-pressed={favorite} onClick={() => setFavorite(!favorite)}>
            <span className="vault-unknown-box" aria-hidden="true"><Icon n="check" /></span>
            Favorite
          </button>
        </div>

        {error && <p className="vault-field-err vault-sheet-err" role="alert">{error}</p>}

        <div className="vault-sheet-act">
          {onDelete && (
            <button type="button" className="vault-del" disabled={busy} onClick={() => { opener.current = null; onDelete(item); }}>
              <Icon n="trash" />Delete
            </button>
          )}
          <button type="button" className="vault-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="vault-primary" disabled={!valid || busy}>{busy ? "Saving" : "Save"}</button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
