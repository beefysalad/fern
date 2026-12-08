"use client"; // Error boundaries must be Client Components

/**
 * Shown only when the root layout itself fails. It replaces the whole document, so it carries its own minimal
 * styles (no app CSS or fonts load here) and follows the system light/dark setting.
 */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", fontFamily: "system-ui, sans-serif", colorScheme: "light dark", textAlign: "center", padding: 24 }}>
        <title>Something went wrong · Fern</title>
        <main role="alert">
          <h1 style={{ fontSize: 22, margin: "0 0 8px" }}>Something went wrong.</h1>
          <p style={{ margin: "0 0 20px", opacity: 0.7 }}>Fern could not load. Your data is safe.</p>
          <button type="button" onClick={() => retry()} style={{ font: "inherit", padding: "10px 18px", borderRadius: 10, border: "1px solid currentColor", background: "transparent", color: "inherit", cursor: "pointer" }}>
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
