// The icons and chips of a ticket on the board, in quick view and on the Projects page.
import type { CSSProperties, ReactNode } from "react";
import { dayName, dueTone } from "@/lib/fern/project-view";
import { PRIORITIES, SIZES, TYPES, type TicketCard, type TicketPriority, type TicketSize, type TicketStatus, type TicketType } from "@/lib/fern/tickets";
import { Icon } from "../../icon";
import "./ticket-marks.css";

const TYPE_DRAWING: Record<TicketType, ReactNode> = {
  FEATURE: <path d="M6 2v8M2 6h8" />,
  BUG: <circle cx="6" cy="6" r="2.6" fill="currentColor" />,
  CHORE: <path d="M2.5 6.3l2.4 2.4 4.6-5" />,
  IDEA: <path d="M4.4 8.2h3.2M5 10.3h2M6 1.7a2.9 2.9 0 00-1.6 5.2h3.2A2.9 2.9 0 006 1.7z" />,
  EPIC: <path d="M6.8 1.6L3 6.8h3L5.2 10.4 9 5.2H6z" fill="currentColor" strokeWidth="1" />,
};

export function TypeIcon({ type, color }: { type: TicketType; /** An epic has its own. */ color?: string | null }) {
  const name = TYPES.find((t) => t.value === type)!.label;
  return (
    <span className={`mk-type ${type.toLowerCase()}`} style={color ? { background: color } : undefined} role="img" aria-label={name} title={name}>
      <svg viewBox="0 0 12 12" aria-hidden="true">{TYPE_DRAWING[type]}</svg>
    </span>
  );
}

export function StatusIcon({ status }: { status: TicketStatus }) {
  return (
    <svg className={`mk-status ${status.toLowerCase()}`} viewBox="0 0 16 16" aria-hidden="true">
      {status === "DONE" ? <><circle cx="8" cy="8" r="7" fill="currentColor" stroke="none" /><path d="M4.9 8.3l2.1 2.1 4.1-4.5" stroke="var(--bg)" /></> : (
        <>
          <circle cx="8" cy="8" r="6.1" strokeDasharray={status === "BACKLOG" ? "2.2 1.63" : undefined} />
          {status === "DOING" && <path d="M8 4.7a3.3 3.3 0 010 6.6z" fill="currentColor" stroke="none" />}
        </>
      )}
    </svg>
  );
}

const BARS: Record<TicketPriority, number> = { URGENT: 0, HIGH: 3, MEDIUM: 2, LOW: 1 };

export function PriorityIcon({ priority }: { priority: TicketPriority | null }) {
  const name = priority ? `${PRIORITIES.find((p) => p.value === priority)!.label} priority` : "No priority";
  return (
    <svg className={`mk-pri ${(priority ?? "none").toLowerCase()}`} viewBox="0 0 16 16" role="img" aria-label={name}>
      <title>{name}</title>
      {priority === "URGENT" ? <><rect x="1.5" y="1.5" width="13" height="13" rx="3.5" /><path d="M8 4.6v4M8 11.3v.1" stroke="var(--bg)" strokeWidth="1.9" strokeLinecap="round" /></>
        : !priority ? <path d="M2.5 8h2M7 8h2M11.5 8h2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          : [0, 1, 2].map((i) => <rect key={i} className={i < BARS[priority] ? "" : "off"} x={2 + i * 4.4} y={10 - i * 3.6} width="3" height={4 + i * 3.6} rx="1" />)}
    </svg>
  );
}

export function SizeMark({ size }: { size: TicketSize }) {
  const name = SIZES.find((s) => s.value === size)!.label;
  return <span className="mk-size" role="img" aria-label={`Size: ${name}`} title={`Size: ${name}`}>{name[0]}</span>;
}

export function EpicChip({ epic }: { epic: TicketCard }) {
  return (
    <span className="mk-epic" style={{ "--c": epic.color ?? "var(--accent)" } as CSSProperties} title={`Epic: ${epic.title}`}>
      <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M5.9.6L1.9 5.6h2.7L4.1 9.4l4-5H5.4z" /></svg>
      <span>{epic.title}</span>
    </span>
  );
}

/** The same color for a label everywhere it shows. */
function hue(label: string): string {
  let h = 7;
  for (const char of label) h = (h * 31 + char.codePointAt(0)!) >>> 0;
  return `hsl(${(h % 12) * 30} 55% 55%)`;
}

export const LabelDot = ({ label }: { label: string }) => <i className="mk-dot" style={{ background: hue(label) }} aria-hidden="true" />;
export const LabelChip = ({ label }: { label: string }) => <span className="mk-label"><LabelDot label={label} /><span>{label}</span></span>;

export function DueMark({ day, today }: { day: string; today: string }) {
  const tone = dueTone(day, today);
  return <span className={"mk-due " + tone}><Icon n="cal" />{tone === "bad" && "Overdue, "}{dayName(day, today)}</span>;
}

export function StepRing({ done, total }: { done: number; total: number }) {
  return (
    <svg className="mk-ring" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="5.5" />
      <circle className="on" cx="8" cy="8" r="5.5" pathLength="100" strokeDasharray={`${total ? (100 * done) / total : 0} 100`} transform="rotate(-90 8 8)" />
    </svg>
  );
}

/** A project by its first letter, in its color. */
export function ProjectBadge({ name, color }: { name: string; color: string }) {
  return <span className="mk-proj" style={{ "--c": color } as CSSProperties} aria-hidden="true">{[...name.trim()][0]?.toUpperCase()}</span>;
}
