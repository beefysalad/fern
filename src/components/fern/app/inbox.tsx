"use client";

import { dueLabel, fmt } from "@/lib/fern/utils";
import { Icon } from "../icon";
import { useFern } from "../store";

export function InboxView() {
  const { s, selectMail, mailAdd, archive, toast } = useFern();
  const e = s.emails.find((x) => x.id === s.sel) ?? s.emails[0];
  return (
    <div className="page">
      <h1>Inbox</h1>
      <div className="date">
        {s.emails.filter((m) => m.unread).length} unread · {s.emails.filter((m) => m.act && !m.added).length} with action items
      </div>
      <div className="banner">
        <Icon n="mail" />
        <span>Showing sample email. Connect Gmail to read your own inbox (read-only).</span>
        <button className="btn btn-s btn-sm" onClick={() => toast("Gmail sync is not available in this prototype")}>
          Connect Gmail
        </button>
      </div>
      <div className="mail">
        <div className="mlist">
          {s.emails.length ? (
            s.emails.map((m) => (
              <button
                key={m.id}
                className={"mi" + (m.unread ? " unread" : "") + (e && m.id === e.id ? " on" : "")}
                onClick={() => selectMail(m.id)}
              >
                <div className="top">
                  <b>{m.from}</b>
                  <time>{m.time}</time>
                </div>
                <div className="sj">{m.subj}</div>
                <div className="pv">{m.body.replace(/\s+/g, " ")}</div>
                {m.act && (
                  <span className={"tg" + (m.added ? "" : " acc")}>
                    {m.added ? <Icon n="check" /> : <Icon n="spark" />}
                    {m.added ? "In tasks" : "Action found"}
                  </span>
                )}
              </button>
            ))
          ) : (
            <div className="empty">Inbox zero.</div>
          )}
        </div>
        {e && (
          <div className="mdet">
            <h2>{e.subj}</h2>
            <div className="mfrom">
              <span
                className="av"
                style={{
                  width: 36, height: 36, borderRadius: "50%", display: "grid", placeItems: "center", fontWeight: 600,
                  background: `color-mix(in srgb,${e.col} 16%,transparent)`, color: e.col,
                }}
              >
                {e.from[0]}
              </span>
              <div>
                {e.from}
                <small>
                  {e.role} · {e.time}
                </small>
              </div>
            </div>
            <div className="mbody">{e.body}</div>
            {e.act && (
              <div className="acts">
                <h5>
                  <Icon n="spark" />
                  Action item found
                </h5>
                <div className="actrow">
                  <span className="t">
                    {e.act.title}
                    <small>
                      {dueLabel(e.act.due)}
                      {e.act.time != null ? " at " + fmt(e.act.time) : ""} · {e.act.list}
                    </small>
                  </span>
                  {e.added ? (
                    <span className="tg" style={{ color: "var(--good)", background: "var(--good-soft)", borderColor: "transparent" }}>
                      <Icon n="check" />
                      Added to tasks
                    </span>
                  ) : (
                    <button className="btn btn-a btn-sm" onClick={() => mailAdd(e.id)}>
                      Add to tasks
                    </button>
                  )}
                </div>
              </div>
            )}
            <div className="mbtns">
              <button className="btn btn-s btn-sm" onClick={() => toast("Draft reply created (demo)")}>
                <Icon n="reply" />
                Reply
              </button>
              <button className="btn btn-s btn-sm" onClick={() => archive(e.id)}>
                <Icon n="archive" />
                Archive
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
