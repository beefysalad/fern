import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ConsentCard } from "@/components/fern/app/oauth-consent";
import { getSessionUser } from "@/server/session";
import { CalendarView } from "./calendar-view";
import { INTENT_SHAPE, viewFor } from "./state";

export const metadata: Metadata = { title: "Connect Google Calendar · Fern", referrer: "no-referrer" };

type Props = { searchParams: Promise<{ intent?: string | string[] }> };

export default function DesktopCalendarPage({ searchParams }: Props) {
  return (
    <main style={{ minHeight: "100svh", display: "flex", alignItems: "center", justifyContent: "center", padding: 16, background: "var(--bg-soft)", color: "var(--text)" }}>
      <Suspense fallback={<ConsentCard><p style={{ margin: 0 }}>Loading…</p></ConsentCard>}>
        <Body searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

// Session and query access stay below Suspense for cacheComponents. Nothing here spends the intent.
async function Body({ searchParams }: Props) {
  const { intent } = await searchParams;
  const user = await getSessionUser();
  const value = typeof intent === "string" && INTENT_SHAPE.test(intent) ? intent : "";
  if (!user) redirect(`/auth?next=${encodeURIComponent(`/desktop/calendar?${new URLSearchParams({ intent: value })}`)}`);
  return <CalendarView view={await viewFor(value, user)} intent={value} />;
}
