"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ProjectView } from "@/lib/fern/tickets";
import { useProjects } from "../../hooks/projects";
import { PageIntro } from "../../intro/page-intro";
import { PageHeader } from "../shared";
import "./projects.css";

function ProjectCard({ p }: { p: ProjectView }) {
  return (
    <li>
      <Link href={"/projects/" + p.key} className="pj-card">
        <span className="pj-card-h">
          <span className="dot" style={{ background: p.color }} />
          <b>{p.name}</b>
          <span className="pj-key">{p.key}</span>
        </span>
        {p.description && <span className="pj-desc">{p.description}</span>}
        <span className="pj-now">
          <small>Now</small>
          {p.current ? p.current.title : "Nothing in progress"}
          {p.current?.leftOff && <em>Left off: {p.current.leftOff}</em>}
        </span>
        {p.total ? (
          <>
            <span className="pj-prog" aria-hidden="true"><i style={{ width: (p.done / p.total) * 100 + "%" }} /></span>
            <span className="pj-desc">{p.done} of {p.total} done</span>
          </>
        ) : (
          <span className="pj-desc">No tickets yet</span>
        )}
      </Link>
    </li>
  );
}

const Cards = ({ projects }: { projects: ProjectView[] }) => (
  <ul className="pj-grid">{projects.map((p) => <ProjectCard key={p.id} p={p} />)}</ul>
);

export function ProjectsOverview() {
  const router = useRouter();
  const { projects, loading, error } = useProjects();
  const active = projects.filter((p) => !p.parked);
  const parked = projects.filter((p) => p.parked);
  return (
    <div className="page pj">
      <PageIntro page="projects" />
      <PageHeader
        title="Projects"
        sub="Things you are building, and where you left each one."
        action={{ label: "New project", onClick: () => router.push("/projects/new"), tour: "projects-new" }}
      />
      {loading ? (
        <div className="pj-grid" aria-busy="true" aria-label="Loading your projects">
          <div className="vault-skel-bar pj-skel" /><div className="vault-skel-bar pj-skel" /><div className="vault-skel-bar pj-skel" />
        </div>
      ) : error ? (
        <section className="vault-empty" role="alert">
          <p className="vault-empty-t">Could not load your projects</p>
          <p className="vault-empty-s">Check your connection and reload the page.</p>
        </section>
      ) : (
        <>
          {active.length ? <Cards projects={active} /> : (
            <section className="vault-empty">
              <p className="vault-empty-t">{parked.length ? "No active projects" : "No projects yet"}</p>
              <p className="vault-empty-s">Create a project, then add tickets to it.</p>
            </section>
          )}
          {parked.length > 0 && (
            <>
              <h2 className="pj-sub">Parked</h2>
              <Cards projects={parked} />
            </>
          )}
        </>
      )}
    </div>
  );
}
