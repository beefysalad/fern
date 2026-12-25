"use client";

// A project's mark: its logo, or its first letter or dot in its color.
import { useState, type CSSProperties, type ReactNode } from "react";
import { logoUrl } from "@/lib/fern/logo";
import "./project-badge.css";

type Marked = { id?: string; name: string; color: string; logo: string | null };

const savedLogo = ({ id, logo }: Marked) => (id && logo ? logoUrl({ id, logo }) : null);

/** The picture, or `plain` when there is none or it cannot load. A different address is tried afresh. */
function Picture({ src, className, plain }: { src: string | null; className: string; plain: ReactNode }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (!src || src === failed) return plain;
  return (
    <span className={className} aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element -- Private and already small, so there is nothing for an image service to do. */}
      <img src={src} alt="" draggable={false} onError={() => setFailed(src)} />
    </span>
  );
}

/** `preview` is a picture that was picked and is not saved yet. */
export function ProjectBadge({ project, preview }: { project: Marked; preview?: string | null }) {
  const letter = <span className="mk-proj" style={{ "--c": project.color } as CSSProperties} aria-hidden="true">{[...project.name.trim()][0]?.toUpperCase()}</span>;
  return <Picture src={preview ?? savedLogo(project)} className="mk-proj img" plain={letter} />;
}

/** Beside a pinned project in the sidebar and the phone's More sheet. */
export function NavMark({ project }: { project: Marked }) {
  return <Picture src={savedLogo(project)} className="mk-nav" plain={<span className="dot" style={{ background: project.color }} />} />;
}
