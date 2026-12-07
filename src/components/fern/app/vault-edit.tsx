"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { editVaultItem } from "@/app/actions/vault";
import { VAULT_LIMITS, type VaultItemView, type VaultKind } from "@/lib/fern/vault";
import { Icon } from "../icon";
import { useVault } from "../hooks/vault";
import { useFern } from "../store";

const KIND_OPTIONS: [VaultKind, string][] = [["MOVIE", "Movie"], ["SERIES", "Series"], ["VIDEO", "Video"], ["ARTICLE", "Article"]];
const LENGTH_MESSAGE = `Enter a whole number of minutes from ${VAULT_LIMITS.lengthMin} to 1,440, or leave it empty.`;

/** Empty means "no length" (null). Anything else must be a whole number in range. */
export function parseLength(raw: string): { ok: true; value: number | null } | { ok: false } {
  const text = raw.trim();
  if (text === "") return { ok: true, value: null };
  if (!/^\d+$/.test(text)) return { ok: false };
  const value = Number(text);
  return value >= VAULT_LIMITS.lengthMin && value <= VAULT_LIMITS.lengthMax ? { ok: true, value } : { ok: false };
}

const FOCUSABLE = 'button:not(:disabled),input:not(:disabled),select:not(:disabled),a[href],[tabindex]:not([tabindex="-1"])';

/** Edit one saved item: title, length and (for typed items) kind. Delete lives here too. */
export function VaultEdit({ item, onClose, onDelete }: { item: VaultItemView; onClose: () => void; onDelete?: (item: VaultItemView) => void }) {
  const { replace, remove } = useVault();
  const { toast } = useFern();
  const uid = useId();
  const dialog = useRef<HTMLFormElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [title, setTitle] = useState(item.title);
  const [length, setLength] = useState(item.lengthMins === null ? "" : String(item.lengthMins));
  const [kind, setKind] = useState<VaultKind>(item.kind);
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const parsed = parseLength(length);
  const titleOk = title.trim().length > 0 && title.trim().length <= VAULT_LIMITS.title;
  const lengthError = !parsed.ok;
  const valid = titleOk && parsed.ok;
  const showLengthError = lengthError && (touched || length.trim() !== "");

  // Focus moves in, is trapped while open, and returns to whatever opened the sheet.
  useEffect(() => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const first = dialog.current?.querySelector<HTMLElement>("input");
    first?.focus();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
      if (opener.current?.isConnected) opener.current.focus();
    };
  }, []);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") { e.stopPropagation(); onClose(); return; }
    if (e.key !== "Tab") return;
    const nodes = Array.from(dialog.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    if (!nodes.length) return;
    const firstNode = nodes[0], lastNode = nodes[nodes.length - 1];
    if (e.shiftKey && document.activeElement === firstNode) { e.preventDefault(); lastNode.focus(); }
    else if (!e.shiftKey && document.activeElement === lastNode) { e.preventDefault(); firstNode.focus(); }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid || busy) return;
    const patch: { title?: string; lengthMins?: number | null; kind?: VaultKind } = {};
    if (title.trim() !== item.title) patch.title = title.trim();
    if (parsed.ok && parsed.value !== item.lengthMins) patch.lengthMins = parsed.value;
    if (item.tmdbId === null && kind !== item.kind) patch.kind = kind;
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
        ref={dialog} className="vault-sheet" role="dialog" aria-modal="true" aria-labelledby={uid + "-h"}
        onSubmit={submit} onKeyDown={onKeyDown} noValidate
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
            <select id={uid + "-k"} className="vault-text vault-select" value={kind} onChange={(e) => setKind(e.target.value as VaultKind)}>
              {KIND_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
        )}

        {error && <p className="vault-field-err vault-sheet-err" role="alert">{error}</p>}

        <div className="vault-sheet-act">
          {onDelete && (
            <button type="button" className="vault-del" onClick={() => onDelete(item)}>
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
