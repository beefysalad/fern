"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { addPage, fetchPage, removePage, writePage } from "@/app/actions/pages";
import { qk } from "@/components/query-keys";
import { isSaveShortcut } from "@/lib/fern/save-shortcut";
import { PageSaver, type SaveStatus } from "@/lib/fern/page-saver";
import { trackOpenPage, untrackOpenPage, type OpenPage } from "@/lib/fern/open-pages";
import { clearDraft, findDrafts, hashContent, pruneDrafts, writeDraft, type PageDraft } from "@/lib/fern/page-drafts";
import { PAGE_LIMITS, type PageBlock } from "@/lib/fern/page-doc";
import { ancestorsOf, pageTitle } from "@/lib/fern/page-tree";
import type { PageFull } from "@/server/pages";
import { Icon } from "../icon";
import { useFern } from "../store";
import { usePage, usePageActions, usePageTree } from "../hooks/pages";
import { onRenameRequest } from "@/lib/fern/page-rename";

const PageEditor = dynamic(() => import("./page-editor"), { ssr: false, loading: () => <div className="pg-skel" aria-label="Loading editor" /> });

type Base = { title: string; doc: PageBlock[]; revision: number };
const DRAFT_DELAY_MS = 400;
const STATUS: Record<SaveStatus, string> = { saved: "Saved", saving: "Saving…", retrying: "Not saved, retrying", conflict: "Not saved", invalid: "Not saved", missing: "Not saved" };

export function PageView({ id }: { id: string }) {
  const query = usePage(id);
  if (query.isPending) return <div className="pg-doc"><div className="pg-skel" /></div>;
  if (!query.data) {
    return (
      <div className="pg-doc">
        <div className="mn-empty"><Icon n="doc" /><b>That page is not here.</b><span>It may have been moved to Trash or deleted.</span><Link className="btn btn-s btn-sm" href="/pages">Back to Pages</Link></div>
      </div>
    );
  }
  return <PageBody key={id} page={query.data} />;
}

/** Holds the text this page started from. A reload from the server swaps it and remounts the editor. */
function PageBody({ page }: { page: PageFull }) {
  const [base, setBase] = useState<Base>({ title: page.title, doc: page.doc, revision: page.revision });
  const [epoch, setEpoch] = useState(0);
  const reload = useCallback((next: Base) => { setBase(next); setEpoch((n) => n + 1); }, []);
  return <Editing key={epoch} page={page} base={base} onReload={reload} />;
}

function Editing({ page, base, onReload }: { page: PageFull; base: Base; onReload: (b: Base) => void }) {
  const router = useRouter();
  const client = useQueryClient();
  const { toast } = useFern();
  const toastRef = useRef(toast);
  useEffect(() => { toastRef.current = toast; });
  const { rows, userId, loaded } = usePageTree();
  const actions = usePageActions();
  const [title, setTitle] = useState(base.title);
  const [status, setStatus] = useState<SaveStatus>("saved");
  const [conflict, setConflict] = useState<Base | null>(null);
  const [offer, setOffer] = useState<{ tabId: string; draft: PageDraft; mode: "restore" | "copy" } | null>(null);
  const [initial, setInitial] = useState(base.doc);
  const [editorKey, setEditorKey] = useState(0);
  const titleRef = useRef(base.title);
  const docRef = useRef(base.doc);
  const revisionRef = useRef(base.revision);
  const revealed = useRef(false);
  const ctx = useRef({ userId, client });
  useEffect(() => { ctx.current = { userId, client }; });
  const saverRef = useRef<PageSaver | null>(null);
  const tabId = useMemo(() => crypto.randomUUID(), []);
  const titleInput = useRef<HTMLTextAreaElement>(null);
  const crumbs = ancestorsOf(rows, page.id);
  const me = rows.find((r) => r.id === page.id);

  // The browser copy is written once typing pauses (a whole page per keystroke made big pages lag), and at once
  // when the tab is hidden or closed, which is when it is needed.
  const draftTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const writeNow = useCallback(() => {
    clearTimeout(draftTimer.current);
    draftTimer.current = undefined;
    if (!userId) return;
    writeDraft(localStorage, userId, page.id, tabId, { baseRevision: revisionRef.current, hash: hashContent(titleRef.current, docRef.current), title: titleRef.current, doc: docRef.current, at: Date.now() });
  }, [userId, page.id, tabId]);
  const persist = useCallback(() => {
    clearTimeout(draftTimer.current);
    draftTimer.current = setTimeout(writeNow, DRAFT_DELAY_MS);
  }, [writeNow]);
  const writePending = useCallback(() => { if (draftTimer.current !== undefined) writeNow(); }, [writeNow]);
  const writePendingRef = useRef(writePending);
  useEffect(() => { writePendingRef.current = writePending; });

  // What sign-out saves first. Tracked while the page is on screen, and after it is hidden or closed for as long as
  // its save is still pending (the saver keeps retrying in the background).
  const shown = useRef(false);
  const [openPage] = useState<OpenPage>(() => ({
    title: () => pageTitle(titleRef.current),
    hasUnsaved: () => saverRef.current?.hasUnsaved ?? false,
    flush: () => { writePendingRef.current(); return saverRef.current?.flush() ?? Promise.resolve(); },
    needsPerson: () => saverRef.current?.waitsForPerson ?? false,
  }));

  useEffect(() => {
    // One saver for the life of this editor. Next hides and re-shows a page you left, and its queue must survive that.
    const saver = saverRef.current ?? new PageSaver({
      revision: revisionRef.current,
      save: (call) => {
        // Too big to send at all (the server would refuse it before reading it): treat it like any refused document.
        if (call.doc && new TextEncoder().encode(JSON.stringify(call.doc)).length > PAGE_LIMITS.bytes) return Promise.resolve({ ok: false, rejected: "invalid" } as const);
        return writePage(page.id, call) as never;
      },
      onStatus: setStatus,
      onConflict: (latest) => setConflict(latest),
      onSaved: ({ revision, moreWaiting }) => {
        revisionRef.current = revision;
        if (!moreWaiting) {
          clearTimeout(draftTimer.current); // saved, so a copy still waiting to be written is not needed
          draftTimer.current = undefined;
          clearDraft(localStorage, ctx.current.userId, page.id, tabId);
          if (!shown.current && !saverRef.current?.hasUnsaved) untrackOpenPage(page.id, openPage); // left, and now saved
        }
        void ctx.current.client.invalidateQueries({ queryKey: qk.pageTree(ctx.current.userId) });
      },
    });
    saverRef.current = saver;
    shown.current = true;
    trackOpenPage(page.id, openPage);
    // Next keeps a page you left mounted but hidden. When it comes back, pick up changes made elsewhere in the meantime.
    if (revealed.current) {
      void fetchPage(page.id).then((p) => {
        if (p.revision > revisionRef.current && !saver.hasUnsaved) onReload({ title: p.title, doc: p.doc, revision: p.revision });
      }).catch(() => undefined);
    }
    revealed.current = true;
    const flush = () => { writePending(); void saver.flush(); };
    const hide = () => document.visibilityState === "hidden" && flush();
    const warn = (e: BeforeUnloadEvent) => { if (saver.hasUnsaved) e.preventDefault(); };
    // Ctrl+S / Cmd+S: save now instead of the browser's "Save page as" dialog. The status next to the title shows how it went.
    const save = (e: KeyboardEvent) => {
      if (!isSaveShortcut(e)) return;
      e.preventDefault();
      writePending();
      void saver.flush().then(() => { if (!saver.hasUnsaved) toastRef.current("Saved"); });
    };
    document.addEventListener("keydown", save);
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", warn);
    return () => {
      document.removeEventListener("keydown", save);
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", warn);
      shown.current = false;
      writePending();
      void saver.flush();
      // Still saving: onSaved lets go once that lands. Text only the person can resolve (a conflict, a refused save)
      // stays tracked too, so signing out can say it would delete that text instead of doing it silently.
      if (!saver.hasUnsaved) untrackOpenPage(page.id, openPage);
    };
  }, [page.id, userId, tabId, client, onReload, writePending, openPage]);

  // Unsaved text left behind by a closed tab or a lost connection.
  useEffect(() => {
    if (!userId) return;
    pruneDrafts(localStorage);
    const mine = hashContent(base.title, base.doc);
    const found = findDrafts(localStorage, userId, page.id, tabId).find((d) => d.draft.hash !== mine);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Reads browser storage, which does not exist on the server.
    if (found) setOffer({ ...found, mode: found.draft.baseRevision === base.revision ? "restore" : "copy" });
  }, [userId, page.id, tabId, base.title, base.doc, base.revision]);

  // Rename from another page lands here with #rename; Rename on this page, already open, asks directly.
  useEffect(() => {
    const focus = () => {
      titleInput.current?.focus();
      titleInput.current?.select();
    };
    if (location.hash === "#rename") {
      focus();
      history.replaceState(history.state, "", location.pathname + location.search); // a reload does not focus it again
    }
    return onRenameRequest(page.id, focus);
  }, [page.id]);

  const onTitle = (value: string) => {
    const next = value.replace(/\n/g, " ").slice(0, 200);
    setTitle(next);
    titleRef.current = next;
    persist();
    saverRef.current?.edit({ title: next });
  };
  const onDoc = useCallback((doc: PageBlock[]) => {
    docRef.current = doc;
    persist();
    saverRef.current?.edit({ doc });
  }, [persist]);

  const saveCopy = async (copyTitle: string, doc: PageBlock[]) => {
    try {
      const { id } = await addPage({ parentId: page.parentId, title: copyTitle.slice(0, 200) });
      const result = await writePage(id, { title: copyTitle.slice(0, 200), doc, baseRevision: 1, saveId: crypto.randomUUID() }).catch(() => ({ ok: false }));
      if (!result.ok) {
        void removePage(id).catch(() => undefined); // Do not leave an empty copy behind.
        throw new Error("copy");
      }
      await actions.refresh();
      toast("Saved as a copy next to the original");
      return true;
    } catch {
      toast("Could not save the copy. Your text is still in this browser.");
      return false;
    }
  };

  const reloadTheirs = () => {
    if (!conflict) return;
    // The local text is being thrown away: a copy still waiting to be written must not bring it back, and this
    // editor's saver (replaced by the reload) must not keep sign-out waiting on it.
    clearTimeout(draftTimer.current);
    draftTimer.current = undefined;
    saverRef.current?.dispose();
    untrackOpenPage(page.id, openPage);
    clearDraft(localStorage, userId, page.id, tabId);
    onReload(conflict);
  };
  const keepMine = async () => {
    if (await saveCopy(`${pageTitle(titleRef.current)} (copy)`, docRef.current)) reloadTheirs();
  };
  const restoreDraft = () => {
    if (!offer) return;
    setTitle(offer.draft.title); titleRef.current = offer.draft.title;
    docRef.current = offer.draft.doc; setInitial(offer.draft.doc); setEditorKey((n) => n + 1);
    clearDraft(localStorage, userId, page.id, offer.tabId);
    persist();
    saverRef.current?.edit({ title: offer.draft.title, doc: offer.draft.doc });
    setOffer(null);
  };
  const copyDraft = async () => {
    if (!offer) return;
    if (await saveCopy(`${pageTitle(offer.draft.title)} (recovered)`, offer.draft.doc)) { clearDraft(localStorage, userId, page.id, offer.tabId); setOffer(null); }
  };
  const dropDraft = () => { if (offer) clearDraft(localStorage, userId, page.id, offer.tabId); setOffer(null); };

  return (
    <div className="pg-doc" onBlurCapture={() => void saverRef.current?.flush()}>
      <div className="pg-bar">
        <nav className="pg-crumbs" aria-label="Breadcrumb">
          <Link href="/pages">Pages</Link>
          {crumbs.map((c) => (<span key={c.id}><Icon n="chevr" /><Link href={`/pages/${c.id}`}><Icon n="doc" /><span className="pg-t">{pageTitle(c.title)}</span></Link></span>))}
        </nav>
        <span className={"pg-status " + status} role="status">{STATUS[status]}</span>
        <button className={"btn btn-sm " + (me?.pinnedToday ? "btn-a" : "btn-s")} type="button" aria-pressed={!!me?.pinnedToday} onClick={() => actions.pin(page.id, !me?.pinnedToday)}>
          <Icon n="pin" />{me?.pinnedToday ? "Pinned to Today" : "Pin to Today"}
        </button>
        <button className="icon-btn" type="button" aria-label="Move to Trash" title="Move to Trash" onClick={() => { void saverRef.current?.flush().then(() => { actions.trash(page.id); router.push("/pages"); }); }}>
          <Icon n="trash" />
        </button>
      </div>

      {conflict && (
        <div className="pg-banner warn" role="alert">
          <div><b>This page changed somewhere else.</b> Your latest edits were not saved, so nothing was overwritten.</div>
          <div className="pg-banner-act">
            <button className="btn btn-s btn-sm" type="button" onClick={reloadTheirs}>Reload their version</button>
            <button className="btn btn-a btn-sm" type="button" onClick={() => void keepMine()}>Keep mine as a copy</button>
          </div>
        </div>
      )}
      {status === "invalid" && (
        <div className="pg-banner warn" role="alert"><div><b>This page cannot be saved as it is.</b> Something in it is not supported or the page is too large. Remove the last thing you added, or check any links start with http, https or mailto. Your text is kept in this browser meanwhile.</div></div>
      )}
      {status === "missing" && (
        <div className="pg-banner warn" role="alert"><div><b>This page is no longer here.</b> It was moved to Trash or deleted, so new edits cannot be saved. Your text is kept in this browser.</div><div className="pg-banner-act"><Link className="btn btn-s btn-sm" href="/pages/trash">Open Trash</Link></div></div>
      )}
      {offer && !conflict && (
        <div className="pg-banner" role="status">
          <div>{offer.mode === "restore" ? <><b>Unsaved changes found.</b> They were not saved last time this page was open.</> : <><b>Older unsaved text found.</b> The page has changed since, so it can be kept as a copy instead.</>}</div>
          <div className="pg-banner-act">
            <button className="btn btn-s btn-sm" type="button" onClick={dropDraft}>Discard</button>
            {offer.mode === "restore"
              ? <button className="btn btn-a btn-sm" type="button" onClick={restoreDraft}>Restore unsaved changes</button>
              : <button className="btn btn-a btn-sm" type="button" onClick={() => void copyDraft()}>Save as a copy</button>}
          </div>
        </div>
      )}

      <textarea
        ref={titleInput}
        className="pg-title"
        rows={1}
        value={title}
        placeholder="Untitled"
        aria-label="Page title"
        readOnly={!!conflict}
        onChange={(e) => onTitle(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
      />
      <nav className="pg-subs" aria-label="Subpages">
        {rows.filter((r) => r.parentId === page.id).map((c) => (
          <Link key={c.id} className="pg-sub" href={`/pages/${c.id}`}><Icon n="doc" /><span className="pg-t">{pageTitle(c.title)}</span></Link>
        ))}
        <button className="pg-sub add" type="button" disabled={!loaded || actions.creating || crumbs.length + 1 >= PAGE_LIMITS.treeDepth} title={crumbs.length + 1 >= PAGE_LIMITS.treeDepth ? "Pages can only go six levels deep" : undefined} onClick={() => actions.create(page.id)}>
          <Icon n="plus" />Add subpage
        </button>
      </nav>
      <div className="pg-editor">
        <PageEditor key={editorKey} initial={initial} editable={!conflict} onDoc={onDoc} />
      </div>
    </div>
  );
}
