"use client"; // Error boundaries must be Client Components

import Link from "next/link";
import { useEffect } from "react";

/** A dashboard view that fails to render. The app shell (sidebar) stays, so the person can go elsewhere. */
export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <div className="mn-empty" role="alert" style={{ borderTop: 0 }}>
      <b>This view could not load.</b>
      <span>Your data is safe. Try again, or open another view.</span>
      <span style={{ display: "flex", gap: 8, marginTop: 12 }}>
        <button type="button" className="btn btn-p btn-sm" onClick={() => retry()}>Try again</button>
        <Link className="btn btn-s btn-sm" href="/today">Go to Today</Link>
      </span>
    </div>
  );
}
