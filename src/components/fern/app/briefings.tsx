"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { BRIEFING_GROUPS, briefingAge, itemAge, safeLink, taskFromItem, type BriefingItem, type BriefingKind, type BriefingView } from "@/lib/fern/briefing";
import { isLocked, lockAdding, unlock, type ItemLocks } from "@/lib/fern/briefing-locks";
import { todayIn } from "@/lib/fern/dates";
import { askTabs, type AskTab } from "@/lib/fern/briefing-ask";
import { ASSISTANTS } from "@/lib/fern/assistant";
import { briefingDayLabel, filterBriefings, needsSummary, sinkDealtWith, type BriefingFilter } from "@/lib/fern/briefing-page";
import { Icon } from "../icon";
import { useFern } from "../store";
import { useAccountDay } from "../hooks/account";
import { useModal, useOpener } from "../hooks/modal";
import { useBriefings } from "../hooks/briefings";
import { useAssistant } from "../hooks/assistant";
import { AssistantPicker } from "../assistant-picker";
import { PageIntro } from "../intro/page-intro";
import { PageHeader } from "./shared";
import { inPopup } from "@/lib/fern/fields";

const KIND_LABEL: Record<BriefingKind, string> = { DAILY: "Daily", WEEKLY: "Weekly", CUSTOM: "Custom" };
const FILTERS: [BriefingFilter, string][] = [["all", "All"], ["DAILY", "Daily"], ["WEEKLY", "Weekly"]];
const SAVE_ERROR = "Could not save, try again.";

function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("failed");
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), 2000);
  };
  return (
    <button type="button" className="btn btn-a bfp-copy" aria-label={`Copy ${label}`} onClick={() => void copy()}>
      {state === "copied" && <Icon n="check" />}{state === "copied" ? "Copied" : state === "failed" ? "Press Ctrl C" : "Copy prompt"}
    </button>
  );
}

/** What to say to the chosen assistant. Fern cannot write a briefing itself. One prompt at a time, in tabs. */
function AskBody({ connected }: { connected: boolean }) {
  const [tab, setTab] = useState<AskTab["id"]>("daily");
  const [assistant, setAssistant] = useAssistant();
  const tabs = askTabs(assistant);
  const cur = tabs.find((t) => t.id === tab) ?? tabs[0];
  const name = ASSISTANTS.find((a) => a.id === assistant)?.label ?? "your assistant";
  return (
    <div className="bfp-ask">
      <p className="bfp-ask-s">Fern does not write briefings. Your assistant does, from your other apps. Copy a prompt and give it to {name}.</p>
      {!connected && <p className="bfp-ask-s">No assistant is connected to Fern yet. Connect one in Settings first.</p>}
      <div><AssistantPicker value={assistant} onChange={setAssistant} /></div>
      <div className="seg bfp-tabs" role="tablist" aria-label="Which briefing">
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={t.id === tab} className={t.id === tab ? "on" : ""} onClick={() => setTab(t.id)}>{t.label}</button>
        ))}
      </div>
      <code className="bfp-code" role="tabpanel" tabIndex={0} aria-label={`${cur.label} prompt`}>{cur.text}</code>
      <CopyButton key={`${assistant}-${cur.id}`} text={cur.text} label={`the ${cur.label.toLowerCase()} prompt`} />
      <p className="bfp-ask-s">{cur.hint}</p>
      <p className="bfp-ask-s">It appears here a moment after your assistant saves it. Fern keeps briefings for 30 days.</p>
    </div>
  );
}

/** The New briefing prompts in a sheet: from the bottom on a phone, centered on a desktop. */
function AskSheet({ connected, onClose }: { connected: boolean; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useModal(box, true, useOpener());
  // Held in a ref so a re-render of the page does not re-focus the tab or re-add the listener while the sheet is open.
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    box.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !inPopup(e) && close.current();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  return createPortal(
    <div className="bfp-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className="bfp-sheet" role="dialog" aria-modal="true" aria-label="New briefing">
        <span className="bfp-grab" aria-hidden="true" />
        <div className="bfp-sheet-h">
          <h2>New briefing</h2>
          <button type="button" className="bfp-x" aria-label="Close" onClick={onClose}><Icon n="x" /></button>
        </div>
        <AskBody connected={connected} />
      </div>
    </div>,
    document.body,
  );
}

/** Everything an assistant wrote is untrusted: it is only ever rendered as plain text, and a link only when safeLink allows it. */
function Item({ item, today, tasked, handled, unsaved, busy, onAdd, onHandle }: {
  item: BriefingItem; today: string; tasked: boolean; handled: boolean; unsaved: boolean; busy: boolean;
  onAdd: (item: BriefingItem) => void; onHandle: (item: BriefingItem, handled: boolean) => void;
}) {
  const link = item.url ? safeLink(item.url) : null;
  const dealt = handled || tasked;
  return (
    <li className={"bfp-item" + (dealt ? " is-dealt" : "")}>
      <button
        type="button" className={"bfp-circle" + (handled ? " on" : "")} aria-pressed={handled} disabled={tasked || unsaved}
        aria-label={`${handled ? "Mark not handled" : "Mark handled"}: ${item.text}`} onClick={() => onHandle(item, !handled)}
      >
        <span>{handled && <Icon n="check" />}</span>
      </button>
      <div className="bfp-item-body">
        <span className="bfp-item-text">{item.text}</span>
        <span className="bfp-item-meta">
          {item.priority === 1 && !dealt && <span className="bfp-dot" role="img" aria-label="Top priority" title="Top priority" />}
          {item.when && <span>{itemAge(item.when, today)}</span>}
          {item.source && <span>{item.source}</span>}
          {link && <a className="bf-link" href={link.href} target="_blank" rel="noopener noreferrer">{link.host}</a>}
        </span>
      </div>
      {tasked ? (
        <span className="bfp-tasked" role="img" aria-label="Added to tasks"><Icon n="check" /></span>
      ) : unsaved ? (
        <span className="bfp-unsaved" role="status">Added, not saved</span>
      ) : (
        <button type="button" className="bfp-add" disabled={busy || handled} aria-busy={busy} aria-label={`Add to tasks: ${item.text}`} onClick={() => onAdd(item)}>
          {busy ? <span className="bfp-spin" aria-hidden="true" /> : <Icon n="plus" />}
        </button>
      )}
    </li>
  );
}

/** One briefing's content. `head` is the title block: the latest briefing has it, an earlier one gets its title from its own header. */
function Detail({ briefing, today, timeZone, locks, savedPageId, head, saving, deleting, onAdd, onHandle, onSave, onDelete }: {
  briefing: BriefingView; today: string; timeZone: string; locks: ItemLocks; savedPageId: string | undefined; head: boolean; saving: boolean; deleting: boolean; onSave: (briefing: BriefingView) => void; onDelete: (briefing: BriefingView) => void; onAdd: (briefing: BriefingView, item: BriefingItem) => void;
  onHandle: (briefing: BriefingView, item: BriefingItem, handled: boolean) => void;
}) {
  const [confirming, setConfirming] = useState(false);

  const taskedIds = new Set(briefing.taskedItems);
  const handledIds = new Set(briefing.handledItems);
  const sections = [...briefing.sections].sort((a, b) => BRIEFING_GROUPS.indexOf(a.group) - BRIEFING_GROUPS.indexOf(b.group));
  const age = briefingAge(briefing.updatedAt, new Date(), timeZone);
  const pageId = savedPageId ?? null;

  const confirmDelete = () => {
    setConfirming(false);
    onDelete(briefing);
  };

  return (
    <section className="bfp-detail" aria-label={briefing.title} data-tour={head ? "briefings-detail" : undefined}>
      {head && (
        <header className="bfp-dhead">
          <h2 className="bfp-title">{briefing.title}</h2>
          <div className="bfp-when">
            <span className="bfp-kind">{KIND_LABEL[briefing.kind]}</span>
            <span>Written by your assistant · {age}</span>
            <span>{briefingDayLabel(briefing.forDate)}{briefing.sources.length > 0 && <> · from {briefing.sources.join(", ")}</>}</span>
          </div>
        </header>
      )}
      <p className="bfp-sum">{briefing.summary}</p>
      {sections.map((section) => {
        const folded = section.group === "waiting" || section.group === "done";
        const dealt = new Set([...briefing.handledItems, ...briefing.taskedItems]);
        const items = section.group === "needs" ? sinkDealtWith(section.items, dealt) : section.items;
        const open = section.items.filter((i) => !dealt.has(i.id)).length;
        const list = items.length > 0 && (
          <ul className="bfp-items">
            {items.map((item) => {
              const lock = isLocked(locks, `${briefing.id}:${item.id}`);
              return <Item key={item.id} item={item} today={today} tasked={taskedIds.has(item.id)} handled={handledIds.has(item.id)} unsaved={lock === "unsaved"} busy={lock === "adding"} onAdd={(it) => onAdd(briefing, it)} onHandle={(it, h) => onHandle(briefing, it, h)} />;
            })}
          </ul>
        );
        return folded ? (
          <details className="bfp-fold" key={section.id}>
            <summary><span>{section.heading}</span><span className="bfp-count">{section.items.length}</span><Icon n="chevr" /></summary>
            {list}
          </details>
        ) : (
          <div className="bfp-sec" key={section.id}>
            <h3 className="bfp-sec-h">{section.heading}{section.group === "needs" && <span className="bfp-count"> · {open}</span>}</h3>
            {list}
          </div>
        );
      })}
      <footer className="bfp-foot">
        {pageId ? (
          <span className="bfp-saved" role="status">Saved. <Link className="link" href={`/pages/${pageId}`}>Open the page</Link></span>
        ) : (
          <button type="button" className="btn btn-s btn-sm" disabled={saving} onClick={() => onSave(briefing)}>
            {saving ? "Saving" : "Save as a page"}
          </button>
        )}
        <button type="button" className="btn btn-sm bfp-del" disabled={deleting} onClick={() => setConfirming(true)}>Delete</button>
        <span className="bfp-note">Your assistant wrote this from your apps. Fern cannot check it, so look at the source before you act.</span>
      </footer>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this briefing?</AlertDialogTitle>
            <AlertDialogDescription>It is removed from Fern for good. Tasks and pages you made from it stay.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={confirmDelete}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

/** An earlier briefing: a card that opens in place, so the page stays one column. */
function Earlier({ b, open, timeZone, onToggle, children }: { b: BriefingView; open: boolean; timeZone: string; onToggle: () => void; children: React.ReactNode }) {
  const { left, text } = needsSummary(b);
  return (
    <li id={`bf-${b.id}`} className={"bfp-earl" + (open ? " open" : "")}>
      <button type="button" className="bfp-earl-h" aria-expanded={open} onClick={onToggle}>
        <span className="bfp-row-top">
          <span className="bfp-kind">{KIND_LABEL[b.kind]}</span>
          <span className="bfp-row-m">{briefingAge(b.updatedAt, new Date(), timeZone)}</span>
        </span>
        <b className="bfp-row-t">{b.title}</b>
        <span className={"bfp-row-c" + (left > 0 ? " open" : "")}>{text}</span>
        <Icon n="chevr" />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div className="bfp-earl-b" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.24, ease: [0.2, 0.7, 0.2, 1] }}>
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  );
}

/** The Today card links here with ?b=<id>. Read in its own Suspense boundary so a later link, while this page is already open, still lands. */
function LinkSync({ onLink }: { onLink: (id: string) => void }) {
  const id = useSearchParams().get("b");
  useEffect(() => { if (id) onLink(id); }, [id, onLink]);
  return null;
}

export function BriefingsView() {
  const { briefings, assistantConnected, loaded, error, userId } = useBriefings();
  const { today, preferences } = useAccountDay();
  const [filter, setFilter] = useState<BriefingFilter>("all");
  // The Today card links here with ?b=<id>, so the briefing it showed is the one that opens. Read once, on the client.
  // The newest briefing is always open. Earlier ones open in place; the linked one is opened by LinkSync.
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const [savedPages, setSavedPages] = useState<Record<string, string>>({});
  // The linked briefing to bring into view once its card exists (the data may still be loading on a deep link).
  const scrollTo = useRef<string | null>(null);
  const [, nudge] = useState(0);
  const showLinked = useCallback((id: string) => {
    scrollTo.current = id;
    setFilter("all");
    setOpen((o) => new Set(o).add(id));
    nudge((n) => n + 1);
  }, []);
  const [ask, setAsk] = useState(false);
  // Held here, not in Detail, so a lock survives switching briefings, filtering the list empty and coming back.
  const [locks, setLocks] = useState<ItemLocks>({});
  const { addTask, toast } = useFern();
  const { claim, release, handle, remove, saveAsPage } = useBriefings();

  const day = today ?? (preferences.isError ? todayIn("UTC") : null);
  const shown = useMemo(() => filterBriefings(briefings, filter), [briefings, filter]);
  const [latest, ...earlier] = shown;
  // If the saved zone cannot be read, the page still works on UTC rather than staying blank.
  const timeZone = preferences.data?.timeZone ?? "UTC";
  const ready = loaded && !error && !!day;

  // Save and delete are owned here, not by the card: a card that collapses mid-request would drop a per-call callback.
  const onSave = (briefing: BriefingView) => {
    saveAsPage.mutateAsync(briefing.id).then((r) => setSavedPages((m) => ({ ...m, [briefing.id]: r.pageId })), () => toast(SAVE_ERROR));
  };
  const onDelete = (briefing: BriefingView) => {
    remove.mutateAsync(briefing.id).catch(() => toast("Could not delete, try again."));
  };
  // Awaited per call, not mutate() callbacks: one shared mutation drops the callbacks of a call that another call overtakes.
  const onHandle = (briefing: BriefingView, item: BriefingItem, handled: boolean) => {
    handle.mutateAsync({ id: briefing.id, itemId: item.id, handled }).catch(() => toast("Could not save that, try again."));
  };
  const onAdd = async (briefing: BriefingView, item: BriefingItem) => {
    const key = `${briefing.id}:${item.id}`;
    if (isLocked(locks, key) || briefing.taskedItems.includes(item.id)) return;
    setLocks((l) => lockAdding(l, key));
    const done = () => setLocks((l) => unlock(l, key, "adding"));
    const fail = (message: string) => { toast(message); done(); };
    // The server hands the item to one caller only, so a second tab cannot make a second task.
    try {
      const r = await claim.mutateAsync({ id: briefing.id, itemId: item.id });
      if (!r.ok) return fail("Could not add that, try again.");
      // Already added from somewhere else: the briefing now shows it as added, and no task is made here.
      if (!r.claimed) return done();
      addTask(taskFromItem(item), done, () => {
        release.mutateAsync({ id: briefing.id, itemId: item.id }).then(() => fail("Could not save the task, try again."), () => fail("Could not save the task or undo adding it. Reload the page."));
      });
    } catch {
      fail("Could not add that, try again.");
    }
  };

  useEffect(() => {
    const id = scrollTo.current;
    if (!id || !ready) return;
    const el = document.getElementById(`bf-${id}`);
    if (!el) return;
    scrollTo.current = null;
    el.scrollIntoView({ block: "start", behavior: "smooth" });
  });

  return (
    <div className="page bfp">
      <PageIntro page="briefings" />
      <div className="bfp-head">
        <PageHeader
          title={<>Briefings{" "}<span className="bfp-beta" title="Briefings are in beta. They may change, and your assistant can get things wrong.">Beta</span></>}
          sub="Written by your assistant from your other apps. This is a beta, so check before you act."
          action={{ label: "New briefing", onClick: () => setAsk(true), tour: "briefings-new" }}
        />
        <div className="seg bfp-filter" role="group" aria-label="Kind" data-tour="briefings-filter">
          {FILTERS.map(([k, label]) => (
            <button key={k} type="button" className={filter === k ? "on" : ""} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label}</button>
          ))}
        </div>
      </div>

      <Suspense fallback={null}><LinkSync onLink={showLinked} /></Suspense>
      {ask && <AskSheet connected={assistantConnected} onClose={() => setAsk(false)} />}

      {!userId || (!error && !ready) ? (
        <div className="bfp-skel" aria-busy="true" aria-label="Loading your briefings">
          <div className="bfp-skel-bar" /><div className="bfp-skel-bar" /><div className="bfp-skel-bar" />
        </div>
      ) : error ? (
        <section className="vault-empty" role="alert">
          <p className="vault-empty-t">Could not load your briefings</p>
          <p className="vault-empty-s">Check your connection and reload the page.</p>
        </section>
      ) : briefings.length === 0 ? (
        <section className="bfp-empty">
          <span className="bfp-empty-ic" aria-hidden="true"><Icon n="spark" /></span>
          <p className="vault-empty-t">No briefings yet</p>
          <p className="vault-empty-s">Your assistant writes them from your other apps. Tell it what you need and it saves the summary here.</p>
          <AskBody connected={assistantConnected} />
        </section>
      ) : shown.length === 0 ? (
        <section className="bfp-empty">
          <p className="vault-empty-t">No {filter === "DAILY" ? "daily" : "weekly"} briefings</p>
          <p className="vault-empty-s">Pick All to see the others.</p>
        </section>
      ) : (
        <div className="bfp-cols">
          <section aria-label="Latest briefing" id={`bf-${latest.id}`}>
            <h2 className="bfp-grp">Latest</h2>
            <div className="bfp-card">
              <Detail
                key={latest.id} briefing={latest} today={day ?? todayIn("UTC")} timeZone={timeZone} locks={locks} savedPageId={savedPages[latest.id]} head
                saving={saveAsPage.isPending && saveAsPage.variables === latest.id} deleting={remove.isPending && remove.variables === latest.id} onAdd={(br, it) => void onAdd(br, it)} onHandle={onHandle} onSave={onSave} onDelete={onDelete}
              />
            </div>
          </section>
          {earlier.length > 0 && (
            <section aria-label="Earlier briefings">
              <h2 className="bfp-grp">Earlier</h2>
              <ul className="bfp-rows">
                {earlier.map((b) => (
                  <Earlier key={b.id} b={b} open={open.has(b.id)} timeZone={timeZone} onToggle={() => setOpen((o) => { const n = new Set(o); if (!n.delete(b.id)) n.add(b.id); return n; })}>
                    <Detail briefing={b} today={day ?? todayIn("UTC")} timeZone={timeZone} locks={locks} savedPageId={savedPages[b.id]} head={false}
                      saving={saveAsPage.isPending && saveAsPage.variables === b.id} deleting={remove.isPending && remove.variables === b.id} onAdd={(br, it) => void onAdd(br, it)} onHandle={onHandle} onSave={onSave} onDelete={onDelete} />
                  </Earlier>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
