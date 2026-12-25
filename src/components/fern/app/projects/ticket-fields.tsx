"use client";

import Link from "next/link";
import { useId, useMemo, useState, type RefObject } from "react";
import { pageTitle, type TreeRow } from "@/lib/fern/page-tree";
import { FIELDS, isSet, linkOptions, typedField, type FieldKey, type TypedKey } from "@/lib/fern/ticket-fields";
import { parentOptions } from "@/lib/fern/ticket-parent";
import {
  PRIORITIES, refOf, SIZES, TYPES,
  type TicketCard, type TicketDetail, type TicketFields as Fields, type TicketPriority, type TicketSize, type TicketStatus, type TicketType,
} from "@/lib/fern/tickets";
import { Choice, DateChoice } from "../../fields";
import { Icon } from "../../icon";
import { Hues } from "./hues";
import { PickList } from "./pick-list";
import { StatusChoice, type StatusTo } from "./status-choice";
import { ShowOnToday } from "./today-tickets";
import { Row, TypedField } from "./typed-field";

type WithNone<T> = { value: T | "NONE"; label: string }[];
const PRIORITY_OPTIONS: WithNone<TicketPriority> = [{ value: "NONE", label: "None" }, ...PRIORITIES];
const SIZE_HINTS: Record<TicketSize, string> = { SMALL: "under an hour", MEDIUM: "an evening", LARGE: "a few days" };
const SIZE_OPTIONS: WithNone<TicketSize> = [{ value: "NONE", label: "None" }, ...SIZES.map((s) => ({ value: s.value, label: `${s.label}, ${SIZE_HINTS[s.value]}` }))];
const nameOf = (key: FieldKey) => FIELDS.find((f) => f.key === key)!.label;

/** An empty field is drawn quietly. */
const flat = (value: unknown) => (value ? "tk-flat" : "tk-flat none");

type Patch = Partial<Fields> & { type?: TicketType; color?: string };
type Props = {
  self: { key: string; number?: number };
  status: TicketStatus;
  wontDo?: boolean;
  type: TicketType;
  color?: string | null;
  values: Partial<Fields>;
  showOnToday: boolean;
  /** The page linked now, which may be in Trash and so not among `pages`. */
  page?: TicketDetail["page"];
  tickets: TicketCard[];
  pages: TreeRow[];
  onStatus: (to: StatusTo) => void;
  onToday: (on: boolean) => void;
  /** Resolves false when it was not saved. */
  onPatch: (patch: Patch) => Promise<boolean>;
  /** A new ticket keeps every keystroke in its draft; an existing one saves a field once you leave it. */
  drafting?: boolean;
  /** Only what is changed most, for quick view. */
  brief?: boolean;
  /** True while the page goes away because the ticket was deleted. */
  deleted?: RefObject<boolean>;
};

/** Every field of a ticket, each changed in place. */
export function TicketFields({ self, status, wontDo = false, type, color, values, showOnToday, page, tickets, pages, onStatus, onToday, onPatch, drafting = false, brief = false, deleted }: Props) {
  const id = useId();
  const [addLink, setAddLink] = useState(false);
  // Once on screen it stays, also while it is emptied to type another.
  if (isSet(values, "linkUrl") && !addLink) setAddLink(true);
  const isEpic = type === "EPIC";
  const idOf = (key: string) => `${id}-${key}`;
  const { labels = [], parent = null, blockedBy = [], relatesTo = [], pageId = null } = values;

  const labelOptions = useMemo(() =>
    [...new Set([...labels, ...tickets.flatMap((t) => t.labels)])].sort((a, b) => a.localeCompare(b)).map((label) => ({ value: label, label })),
  [labels, tickets]);
  const pageOptions = pages.map((p) => ({ value: p.id, label: pageTitle(p.title) }));
  if (page && !pageOptions.some((o) => o.value === page.id)) pageOptions.unshift({ value: page.id, label: pageTitle(page.title) + (page.trashed ? " (in Trash)" : "") });

  const typed = (key: TypedKey) => (
    <TypedField
      key={key} id={idOf(key)} field={key} label={nameOf(key)}
      ticket={self.number === undefined ? "New ticket" : refOf({ key: self.key, number: self.number })}
      value={typedField(values, key)} drafting={drafting} deleted={deleted} onPatch={onPatch}
    />
  );
  const date = (key: "startDate" | "dueDate", limits: { min?: string; max?: string }) => (
    <Row id={idOf(key)} label={nameOf(key)}>
      <DateChoice id={idOf(key)} className={flat(values[key])} value={values[key] ?? ""} placeholder="None" {...limits} onChange={(ymd) => void onPatch({ [key]: ymd || null })} />
      {values[key] && <button type="button" className="tk-go" aria-label={`Clear ${nameOf(key)}`} title="Clear" onClick={() => void onPatch({ [key]: null })}><Icon n="x" /></button>}
    </Row>
  );
  const links = (key: "blockedBy" | "relatesTo", chosen: number[]) => (
    <Row id={idOf(key)} label={nameOf(key)}>
      <PickList<number> id={idOf(key)} label={nameOf(key)} many value={chosen} options={linkOptions(tickets, self, chosen)} empty="No other open tickets" onChange={(next) => void onPatch({ [key]: next })} />
    </Row>
  );

  const details = (
    <section className="tk-group" aria-label="Details">
      <Row id={idOf("status")} label="Status">
        <StatusChoice id={idOf("status")} className="tk-flat" status={status} wontDo={wontDo} drafting={drafting} onChange={onStatus} />
      </Row>
      {!drafting && (
        <Row id={idOf("type")} label="Type">
          <Choice<TicketType> id={idOf("type")} className="tk-flat" value={type} options={TYPES} onChange={(next) => void onPatch({ type: next })} />
        </Row>
      )}
      <Row id={idOf("priority")} label="Priority">
        <Choice<TicketPriority | "NONE"> id={idOf("priority")} className={flat(values.priority)} value={values.priority ?? "NONE"} options={PRIORITY_OPTIONS} onChange={(next) => void onPatch({ priority: next === "NONE" ? null : next })} />
      </Row>
      {!isEpic && (
        <>
          <Row id={idOf("size")} label={nameOf("size")}>
            <Choice<TicketSize | "NONE"> id={idOf("size")} className={flat(values.size)} value={values.size ?? "NONE"} options={SIZE_OPTIONS} onChange={(next) => void onPatch({ size: next === "NONE" ? null : next })} />
          </Row>
          <Row id={idOf("parent")} label={nameOf("parent")}>
            <PickList<number> id={idOf("parent")} label={nameOf("parent")} value={parent === null ? [] : [parent]} options={parentOptions(tickets, self, type, parent)} empty="No epics or tickets yet" onChange={([next]) => void onPatch({ parent: next ?? null })} />
            {parent !== null && <Link className="tk-go" href={`/projects/${self.key}/${parent}`} aria-label={`Open ${self.key}-${parent}`} title={`Open ${self.key}-${parent}`}><Icon n="chevr" /></Link>}
          </Row>
        </>
      )}
      <Row id={idOf("labels")} label={nameOf("labels")}>
        <PickList<string> id={idOf("labels")} label={nameOf("labels")} many canAdd value={labels} options={labelOptions} empty="Type a name to add a label" onChange={(next) => void onPatch({ labels: next })} />
      </Row>
      {isEpic && !drafting && (
        <div className="tk-row" role="group" aria-label="Color"><span>Color</span><div className="tk-cell"><Hues value={color ?? null} onPick={(next) => void onPatch({ color: next })} /></div></div>
      )}
    </section>
  );
  const today = !isEpic && <ShowOnToday status={status} on={showOnToday} onChange={onToday} />;

  if (brief) {
    return (
      <div className="tk-panel">
        {details}
        <section className="tk-group" aria-label="Planning">
          {date("dueDate", { min: values.startDate ?? undefined })}
          {typed("prUrl")}
          {today}
        </section>
      </div>
    );
  }

  return (
    <div className="tk-panel">
      {details}

      <section className="tk-group" aria-labelledby={idOf("plan")}>
        <h3 id={idOf("plan")}>Planning</h3>
        {date("startDate", { max: values.dueDate ?? undefined })}
        {date("dueDate", { min: values.startDate ?? undefined })}
        {typed("shipsIn")}
        {typed("environment")}
        {today}
      </section>

      {drafting && (
        <section className="tk-group" aria-labelledby={idOf("links")}>
          <h3 id={idOf("links")}>Linked tickets</h3>
          {links("blockedBy", blockedBy)}
          {links("relatesTo", relatesTo)}
        </section>
      )}

      <section className="tk-group" aria-labelledby={idOf("dev")}>
        <h3 id={idOf("dev")}>Development</h3>
        {typed("branch")}
        {typed("prUrl")}
        {typed("issueUrl")}
      </section>

      <section className="tk-group" aria-labelledby={idOf("fern")}>
        <h3 id={idOf("fern")}>In Fern</h3>
        <Row id={idOf("pageId")} label={nameOf("pageId")}>
          <PickList<string> id={idOf("pageId")} label={nameOf("pageId")} value={pageId === null ? [] : [pageId]} options={pageOptions} empty="No pages yet" onChange={([next]) => void onPatch({ pageId: next ?? null })} />
          {pageId && !page?.trashed && <Link className="tk-go" href={`/pages/${pageId}`} aria-label="Open page" title="Open page"><Icon n="chevr" /></Link>}
        </Row>
        {addLink ? typed("linkUrl") : (
          <button type="button" className="tk-add" onClick={() => { setAddLink(true); requestAnimationFrame(() => document.getElementById(idOf("linkUrl"))?.focus()); }}>
            <Icon n="plus" />Add a link
          </button>
        )}
      </section>
    </div>
  );
}
