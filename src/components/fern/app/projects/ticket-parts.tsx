"use client";

// What the page of a ticket and that of a new one have in common.
import Link from "next/link";
import type { ProjectView } from "@/lib/fern/tickets";
import { Icon } from "../../icon";

export function Note({ title, text, retry }: { title: string; text: string; retry?: boolean }) {
  return (
    <div className="page">
      <section className="vault-empty" role="alert">
        <p className="vault-empty-t">{title}</p>
        <p className="vault-empty-s">{text}</p>
        {retry
          ? <button type="button" className="btn btn-s btn-sm vault-retry" onClick={() => location.reload()}>Try again</button>
          : <Link href="/projects" className="btn btn-s btn-sm vault-retry">Back to Projects</Link>}
      </section>
    </div>
  );
}
export const NotFound = () => <Note title="Ticket not found" text="It may have been deleted, or the address is not right." />;
export const Failed = ({ what }: { what: string }) => <Note title={`Could not load ${what}`} text="Check your connection and try again." retry />;
export const Loading = () => <div className="page"><div className="pg-skel" aria-busy="true" role="status" aria-label="Loading ticket" /></div>;

export function Crumbs({ projectKey, project, last }: { projectKey: string; project?: ProjectView; last: string }) {
  return (
    <nav className="pg-crumbs" aria-label="Breadcrumb">
      <Link href="/projects">Projects</Link>
      <span><Icon n="chevr" /><Link href={`/projects/${projectKey}`}><span className="pg-t">{project?.name ?? projectKey}</span></Link></span>
      <span aria-current="page"><Icon n="chevr" />{last}</span>
    </nav>
  );
}

/** One line while typing, as many as it needs to be read. */
export function TitleBox({ value, onChange, describedBy, invalid, disabled, focusRef }: {
  value: string; onChange: (text: string) => void; describedBy?: string; invalid: boolean; disabled?: boolean; focusRef?: React.Ref<HTMLTextAreaElement>;
}) {
  return (
    <textarea
      ref={focusRef}
      className="pg-title tk-title"
      rows={1}
      value={value}
      readOnly={disabled}
      placeholder="What needs doing?"
      aria-label="Title"
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
      onChange={(e) => onChange(e.target.value.replace(/\s*\n\s*/g, " "))}
      onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
    />
  );
}
