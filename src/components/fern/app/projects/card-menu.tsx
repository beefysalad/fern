"use client";

import Link from "next/link";
import { laneFields, type Group, type Lane } from "@/lib/fern/board-view";
import { keyboardMove, type Move } from "@/lib/fern/ticket-view";
import { refOf, STATUSES, type TicketCard, type TicketPatch } from "@/lib/fern/tickets";
import { Icon } from "../../icon";
import { useFern } from "../../store";
import { DotsMenu } from "./dots-menu";
import { ticketHref } from "./ticket-card";
import { PriorityIcon, StatusIcon, TypeIcon } from "./ticket-marks";

export function LaneMark({ group, lane }: { group: Group; lane: Lane }) {
  if (group === "epic") return lane.epic ? <TypeIcon type="EPIC" color={lane.epic.color} /> : null;
  const { priority, type } = laneFields(group, lane.id);
  return type ? <TypeIcon type={type} /> : <PriorityIcon priority={priority ?? null} />;
}

/** Everything a card can do without opening it. On a phone, the way to move it. */
export function CardMenu({ ticket: t, lane, lanes, group, open, onOpen, onMove, onPeek, onPatch }: {
  ticket: TicketCard; lane: Lane; lanes: Lane[]; group: Group; open: boolean; onOpen: (open: boolean) => void;
  onMove: (to: Move & { wontDo?: boolean }, lane?: Lane) => void; onPeek: () => void; onPatch: (patch: TicketPatch) => void;
}) {
  const { toast } = useFern();
  const ref = refOf(t);
  const copy = async () => {
    const text = `Work on ${ref}`;
    try {
      await navigator.clipboard.writeText(text);
      toast(`Copied “${text}”`);
    } catch { toast(`Could not copy. Type: ${text}`); }
  };
  return (
    <DotsMenu label={`Actions for ${ref}`} open={open} onOpen={onOpen}>
      <Link href={ticketHref(t)}><Icon n="out" />Open ticket</Link>
      <button type="button" className="bm-eye" onClick={onPeek}><Icon n="eye" />Quick view</button>
      <p className="dm-h">Move to</p>
      {STATUSES.map(({ value, label }) => {
        const here = t.status === value && !t.wontDo;
        return (
          <button key={value} type="button" disabled={here} onClick={() => onMove(value === "DONE" ? { status: value, wontDo: false } : { status: value })}>
            <StatusIcon status={value} />{label}{here && <span className="dm-end">Here</span>}
          </button>
        );
      })}
      {!t.wontDo && <button type="button" onClick={() => onMove({ status: "DONE", wontDo: true })}><Icon n="x" />Won&apos;t do</button>}
      {t.status !== "DONE" && (["up", "down"] as const).map((direction) => {
        const to = keyboardMove(lane.tickets, t.id, direction);
        return (
          <button key={direction} type="button" disabled={!to} onClick={() => { if (to) onMove(to); }}>
            <Icon n="chevr" style={{ transform: `rotate(${direction === "up" ? -90 : 90}deg)` }} />Move {direction}
          </button>
        );
      })}
      {lanes.length > 1 && (
        <>
          <p className="dm-h">{group === "epic" ? "Epic" : group === "priority" ? "Priority" : "Type"}</p>
          {lanes.map((other) => (
            <button key={other.id} type="button" disabled={other === lane} onClick={() => onMove({ status: t.status }, other)}>
              <LaneMark group={group} lane={other} /><span className="dm-cut">{other.name}</span>
            </button>
          ))}
        </>
      )}
      <div className="dm-hr" />
      {t.status !== "DONE" && <button type="button" onClick={() => onPatch({ showOnToday: !t.showOnToday })}><Icon n="sun" />{t.showOnToday ? "Take off Today" : "Show on Today"}</button>}
      <button type="button" onClick={() => void copy()}><Icon n="copy" />Copy “Work on {ref}”</button>
    </DotsMenu>
  );
}
