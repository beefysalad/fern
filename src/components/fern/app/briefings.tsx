"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BRIEFING_GROUPS, briefingAge, itemAge, safeLink, taskFromItem, type BriefingItem, type BriefingKind, type BriefingView } from "@/lib/fern/briefing";
import { isLocked, lockAdding, unlock, type ItemLocks } from "@/lib/fern/briefing-locks";
import { todayIn } from "@/lib/fern/dates";
import { ASK_TABS, type AskTab } from "@/lib/fern/briefing-ask";
import { briefingDayLabel, filterBriefings, groupByRecency, needsSummary, sinkDealtWith, type BriefingFilter } from "@/lib/fern/briefing-page";
import { Icon } from "../icon";
import { useFern } from "../store";
import { useAccountDay } from "../hooks/account";
import { useModal, useOpener } from "../hooks/modal";
import { useBriefings } from "../hooks/briefings";
import { PageIntro } from "../intro/page-intro";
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

/** What to say to Claude. Fern cannot write a briefing itself. One prompt at a time, in tabs. */
function AskBody({ connected }: { connected: boolean }) {
  const [tab, setTab] = useState<AskTab["id"]>("daily");
  const cur = ASK_TABS.find((t) => t.id === tab) ?? ASK_TABS[0];
  return (
    <div className="bfp-ask">
      <p className="bfp-ask-s">Fern does not write briefings. Claude does, from your other apps. Copy a prompt and give it to Claude.</p>
      {!connected && <p className="bfp-ask-s">Claude is not connected to Fern yet. Connect it in Settings first.</p>}
      <div className="bfp-seg" role="tablist" aria-label="Which briefing">
        {ASK_TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={t.id === tab} className={"bfp-seg-b" + (t.id === tab ? " on" : "")} onClick={() => setTab(t.id)}>{t.label}</button>
        ))}
      </div>
      <code className="bfp-code" role="tabpanel">{cur.text}</code>
      <CopyButton key={cur.id} text={cur.text} label={`the ${cur.label.toLowerCase()} prompt`} />
      <p className="bfp-ask-s">{cur.hint}</p>
      <p className="bfp-ask-s">It appears here a moment after Claude saves it. Fern keeps briefings for 30 days.</p>
    </div>
  );
}

/** The New briefing prompts in a sheet: from the bottom on a phone, centered on a desktop. */
function AskSheet({ connected, onClose }: { connected: boolean; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useModal(box, true, useOpener());
  useEffect(() => {
    box.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !inPopup(e) && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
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

/** Everything Claude wrote is untrusted: it is only ever rendered as plain text, and a link only when safeLink allows it. */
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

type Failure = { id: string; message: string } | null;

function Detail({ briefing, today, timeZone, locks, failure, onAdd, onHandle, onBack, onGone, setFailure }: {
  briefing: BriefingView; today: string; timeZone: string; locks: ItemLocks; failure: Failure; onAdd: (briefing: BriefingView, item: BriefingItem) => void;
  onHandle: (briefing: BriefingView, item: BriefingItem, handled: boolean) => void;
  onBack: () => void; onGone: () => void; setFailure: (f: Failure) => void;
}) {
  const { remove, saveAsPage } = useBriefings();
  const error = failure?.id === briefing.id ? failure.message : null;
  const [saved, setSaved] = useState<{ id: string; pageId: string } | null>(null);
  const [confirming, setConfirming] = useState(false);

  const taskedIds = new Set(briefing.taskedItems);
  const handledIds = new Set(briefing.handledItems);
  const sections = [...briefing.sections].sort((a, b) => BRIEFING_GROUPS.indexOf(a.group) - BRIEFING_GROUPS.indexOf(b.group));
  const age = briefingAge(briefing.updatedAt, new Date(), timeZone);
  const pageId = saved?.id === briefing.id ? saved.pageId : null;

  const onSave = () => {
    setFailure(null);
    saveAsPage.mutate(briefing.id, {
      onSuccess: (r) => setSaved({ id: briefing.id, pageId: r.pageId }),
      onError: () => setFailure({ id: briefing.id, message: SAVE_ERROR }),
    });
  };
  const onDelete = () => {
    setConfirming(false);
    setFailure(null);
    remove.mutate(briefing.id, { onSuccess: onGone, onError: () => setFailure({ id: briefing.id, message: "Could not delete, try again." }) });
  };

  return (
    <section className="bfp-detail" aria-label={briefing.title} data-tour="briefings-detail">
      <button type="button" className="bfp-back" onClick={onBack}><Icon n="chevl" />Briefings</button>
      <header className="bfp-dhead">
        <h2 className="bfp-title">{briefing.title}</h2>
        <div className="bfp-when">
          <span className="bfp-kind">{KIND_LABEL[briefing.kind]}</span>
          <span>Written by Claude · {age}</span>
          <span>{briefingDayLabel(briefing.forDate)}{briefing.sources.length > 0 && <> · from {briefing.sources.join(", ")}</>}</span>
        </div>
      </header>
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
      {error && <p className="bf-err" role="alert">{error}</p>}
      <footer className="bfp-foot">
        {pageId ? (
          <span className="bfp-saved" role="status">Saved. <Link className="link" href={`/pages/${pageId}`}>Open the page</Link></span>
        ) : (
          <button type="button" className="btn btn-s btn-sm" disabled={saveAsPage.isPending} onClick={onSave}>
            {saveAsPage.isPending ? "Saving" : "Save as a page"}
          </button>
        )}
        <button type="button" className="btn btn-sm bfp-del" disabled={remove.isPending} onClick={() => setConfirming(true)}>Delete</button>
        <span className="bfp-note">Claude wrote this from your apps. Fern cannot check it, so look at the source before you act.</span>
      </footer>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this briefing?</AlertDialogTitle>
            <AlertDialogDescription>It is removed from Fern for good. Tasks and pages you made from it stay.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={onDelete}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

function Row({ b, on, card, timeZone, onPick }: { b: BriefingView; on: boolean; card: boolean; timeZone: string; onPick: () => void }) {
  const { left, text } = needsSummary(b);
  return (
    <li>
      <button type="button" className={"bfp-row" + (card ? " is-card" : " is-slim") + (on ? " on" : "")} aria-pressed={on} onClick={onPick}>
        {card && (
          <span className="bfp-row-top">
            <span className="bfp-kind">{KIND_LABEL[b.kind]}</span>
            <span className="bfp-row-m">{briefingAge(b.updatedAt, new Date(), timeZone)}</span>
          </span>
        )}
        <b className="bfp-row-t">{b.title}</b>
        {card && <span className="bfp-row-p">{b.summary}</span>}
        <span className={"bfp-row-c" + (left > 0 ? " open" : "")}>{text}</span>
        <Icon n="chevr" />
      </button>
    </li>
  );
}

export function BriefingsView() {
  const { briefings, assistantConnected, loaded, error, userId } = useBriefings();
  const { today, preferences } = useAccountDay();
  const [filter, setFilter] = useState<BriefingFilter>("all");
  // The Today card links here with ?b=<id>, so the briefing it showed is the one that opens. Read once, on the client.
  const linked = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("b");
  const [picked, setPicked] = useState<string | null>(linked);
  // On a phone the list and the detail take turns; on a desktop both show and this is ignored.
  const [reading, setReading] = useState(linked !== null);
  const [ask, setAsk] = useState(false);
  // Held here, not in Detail, so a lock survives switching briefings, filtering the list empty and coming back.
  const [locks, setLocks] = useState<ItemLocks>({});
  const [failure, setFailure] = useState<Failure>(null);
  const { addTask } = useFern();
  const { claim, release, handle } = useBriefings();

  const day = today ?? (preferences.isError ? todayIn("UTC") : null);
  const shown = useMemo(() => filterBriefings(briefings, filter), [briefings, filter]);
  const groups = useMemo(() => (day ? groupByRecency(shown, day) : []), [shown, day]);
  const ordered = groups.flatMap((g) => g.items);
  // The newest briefing is open by default; a pick that is gone (deleted, filtered out) falls back to it.
  const current = ordered.find((b) => b.id === picked) ?? ordered[0] ?? null;
  // If the saved zone cannot be read, the page still works on UTC rather than staying blank.
  const timeZone = preferences.data?.timeZone ?? "UTC";
  const ready = loaded && !error && !!day;

  const onHandle = (briefing: BriefingView, item: BriefingItem, handled: boolean) => {
    setFailure(null);
    handle.mutate({ id: briefing.id, itemId: item.id, handled }, { onError: () => setFailure({ id: briefing.id, message: "Could not save that, try again." }) });
  };
  const onAdd = (briefing: BriefingView, item: BriefingItem) => {
    const key = `${briefing.id}:${item.id}`;
    if (isLocked(locks, key) || briefing.taskedItems.includes(item.id)) return;
    setFailure(null);
    setLocks((l) => lockAdding(l, key));
    const done = () => setLocks((l) => unlock(l, key, "adding"));
    const fail = (message: string) => { setFailure({ id: briefing.id, message }); done(); };
    // The server hands the item to one caller only, so a second tab cannot make a second task.
    claim.mutate({ id: briefing.id, itemId: item.id }, {
      onSuccess: (r) => {
        if (!r.ok) return fail("Could not add that, try again.");
        // Already added from somewhere else: the briefing now shows it as added, and no task is made here.
        if (!r.claimed) return done();
        addTask(taskFromItem(item), done, () => {
          release.mutate({ id: briefing.id, itemId: item.id });
          fail("Could not save the task, try again.");
        });
      },
      onError: () => fail("Could not add that, try again."),
    });
  };

  return (
    <div className={"page bfp" + (reading ? " is-reading" : "")}>
      <PageIntro page="briefings" />
      <header className="bfp-head">
        <div className="bfp-title-row">
          <h1>
            Briefings
            <span className="bfp-beta" title="Briefings are in beta. They may change, and Claude can get things wrong.">Beta</span>
          </h1>
          <button type="button" className="btn btn-a bfp-new" aria-label="New briefing" aria-haspopup="dialog" aria-expanded={ask} data-tour="briefings-new" onClick={() => setAsk(true)}>
            <Icon n="plus" />New
          </button>
        </div>
        <p className="date bfp-sub">Written by Claude from your other apps. This is a beta, so check before you act.</p>
        <Tabs value={filter} onValueChange={(v) => { setFilter(v as BriefingFilter); setReading(false); }}>
          <TabsList className="bfp-seg" aria-label="Kind" data-tour="briefings-filter">
            {FILTERS.map(([k, label]) => <TabsTrigger key={k} value={k} className="bfp-seg-b">{label}</TabsTrigger>)}
          </TabsList>
        </Tabs>
      </header>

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
          <p className="vault-empty-s">Claude writes them from your other apps. Tell it what you need and it saves the summary here.</p>
          <AskBody connected={assistantConnected} />
        </section>
      ) : shown.length === 0 ? (
        <section className="bfp-empty">
          <p className="vault-empty-t">No {filter === "DAILY" ? "daily" : "weekly"} briefings</p>
          <p className="vault-empty-s">Pick All to see the others.</p>
        </section>
      ) : (
        <div className={"bfp-cols" + (reading ? " is-reading" : "")}>
          <nav className="bfp-list" aria-label="Briefings">
            {groups.map((g) => (
              <section key={g.title} aria-label={g.title}>
                <h2 className="bfp-grp">{g.title}</h2>
                <ul className="bfp-rows">
                  {g.items.map((b) => <Row key={b.id} b={b} on={current?.id === b.id} card={b.forDate === day} timeZone={timeZone} onPick={() => { setPicked(b.id); setReading(true); }} />)}
                </ul>
              </section>
            ))}
          </nav>
          {current && (
            <Detail
              briefing={current} today={day ?? todayIn("UTC")} timeZone={timeZone} locks={locks} failure={failure} onAdd={onAdd} onHandle={onHandle} setFailure={setFailure}
              onBack={() => setReading(false)}
              onGone={() => { setPicked(null); setReading(false); }}
            />
          )}
        </div>
      )}
    </div>
  );
}
