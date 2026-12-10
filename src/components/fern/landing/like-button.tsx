"use client";

import { useEffect, useRef, useState } from "react";
import { fetchLikes, setSiteLike } from "@/app/actions/site-likes";

type State = { count: number; liked: boolean };

/** A like for Fern. Loads the count after the page is up, flips instantly on tap and settles to the server's answer. */
export function LikeButton() {
  const [s, setS] = useState<State | null>(null);
  const [pop, setPop] = useState(0);
  const seq = useRef(0);

  useEffect(() => {
    let live = true;
    fetchLikes().then((v) => { if (live) setS(v); }, () => {});
    return () => { live = false; };
  }, []);

  const tap = () => {
    const next = !(s?.liked ?? false);
    const id = ++seq.current;
    setS((o) => ({ count: Math.max(0, (o?.count ?? 0) + (next ? 1 : -1)), liked: next }));
    if (next) setPop((n) => n + 1);
    setSiteLike(next).then(
      (v) => { if (id === seq.current) setS(v); },
      () => { if (id === seq.current) setS((o) => (o ? { count: Math.max(0, o.count + (next ? -1 : 1)), liked: !next } : o)); },
    );
  };

  return (
    <button type="button" className={"ab-like" + (s?.liked ? " on" : "")} aria-pressed={s?.liked ?? false} onClick={tap} key={pop}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.9a4.3 4.3 0 0 1 7.5 2.6c0 5.4-7.5 10-7.5 10Z" /></svg>
      <span>{s?.liked ? "Liked" : "Like Fern"}</span>
      {s && s.count > 0 ? <b>{s.count}</b> : null}
    </button>
  );
}
