import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Page not found · Fern" };

export default function NotFound() {
  return (
    <main className="mn-empty" style={{ minHeight: "60vh", justifyContent: "center", borderTop: 0 }}>
      <b>That page is not here.</b>
      <span>The link may be old, or the page was moved.</span>
      <span style={{ display: "flex", gap: 8, marginTop: 12 }}>
        <Link className="btn btn-p btn-sm" href="/">Go home</Link>
        <Link className="btn btn-s btn-sm" href="/today">Open Fern</Link>
      </span>
    </main>
  );
}
