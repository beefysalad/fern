import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ConsentCard } from "@/components/fern/app/oauth-consent";
import { getSessionUser } from "@/server/session";
import { ConfirmForm } from "./confirm-form";

export const metadata: Metadata = { title: "Sign in to the desktop app · Fern", referrer: "no-referrer" };

type ConfirmProps = { searchParams: Promise<{ c?: string | string[]; s?: string | string[] }> };

export default function ConfirmPage({ searchParams }: ConfirmProps) {
  return (
    <main style={{ minHeight: "100svh", display: "flex", alignItems: "center", justifyContent: "center", padding: 16, background: "var(--bg-soft)", color: "var(--text)" }}>
      <Suspense fallback={<ConsentCard><p style={{ margin: 0 }}>Loading…</p></ConsentCard>}>
        <Confirmation searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

// Session and query access stay below Suspense for cacheComponents.
async function Confirmation({ searchParams }: ConfirmProps) {
  const { c: challenge, s: state } = await searchParams;
  if (
    typeof challenge !== "string" || challenge.length !== 43 || /[^A-Za-z0-9_-]/.test(challenge) ||
    typeof state !== "string" || state.length < 16 || state.length > 128 || /[^A-Za-z0-9_-]/.test(state)
  ) {
    return (
      <ConsentCard>
        <h1 style={{ fontSize: 24, margin: 0 }}>This sign-in link is invalid</h1>
        <p style={{ margin: 0, color: "var(--text-2)" }}>Start again from the Fern desktop app.</p>
      </ConsentCard>
    );
  }

  const user = await getSessionUser();
  const next = `/desktop/confirm?${new URLSearchParams({ c: challenge, s: state })}`;
  if (!user) redirect(`/auth?next=${encodeURIComponent(next)}`);

  return (
    <ConsentCard>
      <h1 style={{ fontSize: 24, lineHeight: 1.3, letterSpacing: "-.03em", margin: 0, overflowWrap: "anywhere" }}>
        Sign in to the Fern desktop app as {user.email}?
      </h1>
      <ConfirmForm expectedUserId={user.id} challenge={challenge} state={state} />
    </ConsentCard>
  );
}
