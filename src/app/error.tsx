"use client"; // Error boundaries must be Client Components

import Link from "next/link";
import { useEffect } from "react";

/** Any page that fails to render. Server errors arrive with only a digest, never their message. */
export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <main className="mn-empty" role="alert" style={{ minHeight: "60vh", justifyContent: "center", borderTop: 0 }}>
      <b>Something went wrong.</b>
      <span>This page could not load. Your data is safe.</span>
      <span style={{ display: "flex", gap: 8, marginTop: 12 }}>
        <button type="button" className="btn btn-p btn-sm" onClick={() => retry()}>Try again</button>
        <Link className="btn btn-s btn-sm" href="/">Go home</Link>
      </span>
    </main>
  );
}
