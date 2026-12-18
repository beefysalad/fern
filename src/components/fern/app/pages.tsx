"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { findPages } from "@/app/actions/pages";
import { useQuery } from "@tanstack/react-query";
import { PAGE_LIMITS } from "@/lib/fern/page-doc";
import { ancestorsOf, buildTree, pageTitle, visibleRows, type TreeRow } from "@/lib/fern/page-tree";
import { Icon } from "../icon";
import { useTrash, usePageActions, usePageTree } from "../hooks/pages";
import { PageView } from "./page-view";
import { PageHeader } from "./shared";
import { PageIntro } from "../intro/page-intro";
import { requestRename } from "@/lib/fern/page-rename";

const EXPANDED_KEY = "fern.pages.expanded";
const readExpanded = (): Set<string> => {
  try { return new Set(JSON.parse(localStorage.getItem(EXPANDED_KEY) ?? "[]") as string[]); } catch { return new Set(); }
};

type Row = TreeRow & { updatedAt: Date };
const depthOf = (rows: Row[], id: string) => ancestorsOf(rows, id).length + 1;
const descendantIds = (rows: Row[], id: string): Set<string> => {
  const out = new Set<string>([id]);
  for (let grew = true; grew;) { grew = false; for (const r of rows) if (r.parentId && out.has(r.parentId) && !out.has(r.id)) { out.add(r.id); grew = true; } }
  return out;
};

export function PagesView({ mode, id }: { mode: "home" | "page" | "trash"; id?: string }) {
  const [sheet, setSheet] = useState(false);
  return (
    <div className="pg">
      <aside className={"pg-tree" + (sheet ? " open" : "")} aria-label="Pages">
        <PageTree activeId={mode === "page" ? id : undefined} trashActive={mode === "trash"} onNavigate={() => setSheet(false)} />
      </aside>
      {sheet && <button className="pg-scrim" type="button" aria-label="Close pages list" onClick={() => setSheet(false)} />}
      <div className="pg-main">
        <button className="btn btn-s btn-sm pg-sheet-btn" type="button" onClick={() => setSheet(true)}><Icon n="doc" />All pages</button>
        {mode === "page" && id ? <PageView id={id} /> : mode === "trash" ? <TrashView /> : <PagesHome />}
      </div>
    </div>
  );
}

function PageTree({ activeId, trashActive, onNavigate }: { activeId?: string; trashActive: boolean; onNavigate: () => void }) {
  const { rows, loaded } = usePageTree();
  const actions = usePageActions();
  const router = useRouter();
  const [expanded, setExpanded] = useState<Set<string>>(readExpanded);
  const [menu, setMenu] = useState<{ id: string; moving: boolean } | null>(null);
  const [q, setQ] = useState("");
  const tree = useMemo(() => buildTree(rows), [rows]);
  const shown = useMemo(() => {
    const open = new Set(expanded);
    if (activeId) for (const a of ancestorsOf(rows, activeId)) open.add(a.id);
    return visibleRows(tree, open);
  }, [tree, expanded, rows, activeId]);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !menuRef.current?.contains(e.target as Node)) setMenu(null);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [menu]);

  const toggle = (id: string) => {
    const next = new Set(expanded);
    if (!next.delete(id)) next.add(id);
    setExpanded(next);
    try { localStorage.setItem(EXPANDED_KEY, JSON.stringify([...next])); } catch { /* Not remembered on this device. */ }
  };
  const siblingsOf = (r: Row) => rows.filter((x) => x.parentId === r.parentId);
  const shift = (r: Row, by: -1 | 1) => {
    const ids = siblingsOf(r).map((x) => x.id);
    const i = ids.indexOf(r.id), j = i + by;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    actions.reorder({ parentId: r.parentId, ids });
  };

  const results = useQuery({ queryKey: ["pages", actions.userId, "search", q.trim()], queryFn: () => findPages(q.trim()), enabled: !!actions.userId && q.trim().length > 0, staleTime: 10_000 });
  const menuRow = menu ? (rows.find((r) => r.id === menu.id) as Row | undefined) : undefined;
  const moveTargets = menuRow ? (() => { const off = descendantIds(rows as Row[], menuRow.id); return (rows as Row[]).filter((r) => !off.has(r.id)); })() : [];

  return (
    <>
      <div className="pg-tree-head">
        <b>Pages</b>
        <button className="icon-btn" type="button" aria-label="New page" title="New page" disabled={actions.creating} onClick={() => actions.create(null)}><Icon n="plus" /></button>
      </div>
      <div className="pg-search" data-tour="pages-search"><Icon n="search" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search pages" aria-label="Search pages" maxLength={100} /></div>
      <div className="pg-rows">
        {q.trim() ? (
          results.data?.length ? results.data.map((h) => (
            <Link key={h.id} className="pg-hit" href={`/pages/${h.id}`} onClick={onNavigate}><b><Icon n="doc" />{pageTitle(h.title)}</b><span>{h.preview}</span></Link>
          )) : <p className="pg-none">{results.isFetching ? "Searching…" : "No pages match."}</p>
        ) : !loaded ? <p className="pg-none">Loading…</p> : shown.length === 0 ? (
          <p className="pg-none">No pages yet.</p>
        ) : shown.map(({ node, depth }) => (
          <div key={node.id} className={"pg-row" + (node.id === activeId ? " on" : "")} style={{ paddingLeft: 6 + depth * 14 }}>
            <button className={"pg-chev" + (node.children.length ? "" : " none") + (expanded.has(node.id) || (activeId && ancestorsOf(rows, activeId).some((a) => a.id === node.id)) ? " open" : "")} type="button" aria-label={expanded.has(node.id) ? "Collapse" : "Expand"} tabIndex={node.children.length ? 0 : -1} onClick={() => toggle(node.id)}><Icon n="chevr" /></button>
            <Link className="pg-name" href={`/pages/${node.id}`} onClick={onNavigate}><Icon n="doc" /><span className="pg-t">{pageTitle(node.title)}</span>{node.pinnedToday && <Icon n="pin" />}</Link>
            <button className="pg-ico" type="button" aria-label={`More for ${pageTitle(node.title)}`} aria-haspopup="menu" aria-expanded={menu?.id === node.id} onClick={() => setMenu(menu?.id === node.id ? null : { id: node.id, moving: false })}><Icon n="dots" /></button>
            <button className="pg-ico" type="button" aria-label={`Add a page inside ${pageTitle(node.title)}`} title="Add a page inside" disabled={depth + 1 >= PAGE_LIMITS.treeDepth} onClick={() => { if (!expanded.has(node.id)) toggle(node.id); actions.create(node.id); }}><Icon n="plus" /></button>
            {menu?.id === node.id && menuRow && (
              <div className="pg-menu" role="menu" ref={menuRef}>
                {menu.moving ? (
                  <>
                    <p>Move to</p>
                    <button role="menuitem" type="button" disabled={menuRow.parentId === null} onClick={() => { actions.move({ id: menuRow.id, parentId: null, position: 9999 }); setMenu(null); }}>Top level</button>
                    {moveTargets.filter((t) => t.id !== menuRow.parentId).map((t) => (
                      <button key={t.id} role="menuitem" type="button" style={{ paddingLeft: 10 + (depthOf(rows as Row[], t.id) - 1) * 10 }} onClick={() => { actions.move({ id: menuRow.id, parentId: t.id, position: 9999 }); setMenu(null); }}>{pageTitle(t.title)}</button>
                    ))}
                  </>
                ) : (
                  <>
                    <button role="menuitem" type="button" onClick={() => { if (node.id === activeId) requestRename(node.id); else router.push(`/pages/${node.id}#rename`); setMenu(null); onNavigate(); }}>Rename</button>
                    <button role="menuitem" type="button" onClick={() => { actions.pin(node.id, !node.pinnedToday); setMenu(null); }}>{node.pinnedToday ? "Unpin from Today" : "Pin to Today"}</button>
                    <button role="menuitem" type="button" onClick={() => setMenu({ id: node.id, moving: true })}>Move to…</button>
                    <button role="menuitem" type="button" disabled={siblingsOf(menuRow)[0]?.id === node.id} onClick={() => { shift(menuRow, -1); setMenu(null); }}>Move up</button>
                    <button role="menuitem" type="button" disabled={siblingsOf(menuRow).at(-1)?.id === node.id} onClick={() => { shift(menuRow, 1); setMenu(null); }}>Move down</button>
                    <button role="menuitem" type="button" className="danger" onClick={() => { actions.trash(node.id); setMenu(null); if (activeId && descendantIds(rows as Row[], node.id).has(activeId)) router.push("/pages"); }}>Move to Trash</button>
                  </>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
      <Link className={"pg-trash-link" + (trashActive ? " on" : "")} href="/pages/trash" onClick={onNavigate} data-tour="pages-trash"><Icon n="trash" />Trash</Link>
    </>
  );
}

function PagesHome() {
  const { rows, loaded } = usePageTree();
  const actions = usePageActions();
  const recent = [...rows].sort((a, b) => +new Date(b.updatedAt) - +new Date(a.updatedAt)).slice(0, 6);
  return (
    <div className="pg-doc">
      <PageIntro page="pages" />
      <PageHeader title="Pages" sub="Notes, plans and longer writing. Any page can hold more pages." action={{ label: "New page", onClick: () => actions.create(null), disabled: actions.creating, tour: "pages-new" }} />
      {loaded && rows.length === 0 ? (
        <div className="mn-card"><div className="mn-empty">
          <Icon n="doc" /><b>No pages yet.</b>
          <span>Make a page for meeting notes, a journal or a plan. Type / for headings, to-dos and tables.</span>
          <button className="btn btn-s btn-sm" type="button" onClick={() => actions.create(null)}><Icon n="plus" />Add your first page</button>
        </div></div>
      ) : (
        <div className="mn-card">
          <div className="mn-head"><h3>Recent</h3><p>The pages you edited last.</p></div>
          {recent.map((r) => (
            <Link key={r.id} className="pg-recent" href={`/pages/${r.id}`}><Icon n="doc" /><b>{pageTitle(r.title)}</b><span>{new Date(r.updatedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span></Link>
          ))}
        </div>
      )}
    </div>
  );
}

function TrashView() {
  const trash = useTrash();
  const actions = usePageActions();
  const [confirming, setConfirming] = useState<string | null>(null);
  const items = trash.data ?? [];
  return (
    <div className="pg-doc">
      <div className="mn-top"><div><h1>Trash</h1><div className="date">Restore a page with everything inside it, or delete it for good.</div></div></div>
      <div className="mn-card">
        {items.length === 0 && <div className="mn-empty"><Icon n="trash" /><b>Trash is empty.</b><span>Pages you delete wait here until you remove them.</span></div>}
        {items.map((t) => (
          <div key={t.id} className="pg-recent">
            <Icon n="doc" /><b>{pageTitle(t.title)}</b>
            <span>{t.pageCount > 1 ? `${t.pageCount} pages` : "1 page"}</span>
            {confirming === t.id ? (
              <span className="pg-confirm">Delete for good? This cannot be undone.
                <button className="btn btn-sm btn-s" type="button" onClick={() => setConfirming(null)}>Cancel</button>
                <button className="btn btn-sm btn-a" type="button" onClick={() => { actions.erase(t.id); setConfirming(null); }}>Delete</button>
              </span>
            ) : (
              <span className="pg-confirm">
                <button className="btn btn-sm btn-s" type="button" onClick={() => actions.restore(t.id)}>Restore</button>
                <button className="btn btn-sm btn-s" type="button" onClick={() => setConfirming(t.id)}>Delete forever</button>
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
