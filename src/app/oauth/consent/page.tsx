import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { AccentStyle } from "@/components/fern/accent-style";
import { LogoLink } from "@/components/fern/landing/site-nav";
import { ThemeToggle } from "@/components/fern/theme";
import { ConsentCard, OAuthConsent } from "@/components/fern/app/oauth-consent";
import { getPreferences } from "@/server/preferences";
import { loadConsentRequest, searchToQuery } from "@/server/oauth-consent";
import { getSessionUser } from "@/server/session";

export const metadata: Metadata = { title: "Connect an app · Fern", referrer: "no-referrer" };

/**
 * Where an app such as Claude Code asks to use someone's Fern. It sits outside the (app) layout on purpose: no
 * sidebar, no data sync, and no onboarding redirect that would drop the signed request on the way.
 */
export default function ConsentPage({ searchParams }: PageProps<"/oauth/consent">) {
  return (
    <main style={{ minHeight: "100svh", display: "flex", flexDirection: "column", background: "var(--bg-soft)", color: "var(--text)" }}>
      <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "18px 20px" }}>
        <LogoLink />
        <ThemeToggle />
      </header>
      <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: "8px 16px 48px" }}>
        <Suspense fallback={<ConsentCard><p style={{ color: "var(--text-2)", margin: 0 }}>Loading…</p></ConsentCard>}>
          <Consent searchParams={searchParams} />
        </Suspense>
      </div>
    </main>
  );
}

// Request-time reads (session, query) sit below Suspense (cacheComponents).
async function Consent({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const oauthQuery = searchToQuery(await searchParams);
  const user = await getSessionUser();
  // The proxy only checks that a cookie exists; an expired session still goes to sign-in and comes back here.
  if (!user) redirect(`/auth?next=${encodeURIComponent(`/oauth/consent?${oauthQuery}`)}`);
  const [request, prefs] = await Promise.all([loadConsentRequest(oauthQuery), getPreferences(user.id).catch(() => null)]);
  const accent = prefs ? <AccentStyle accent={prefs.accent} /> : null;
  if (!request.ok) {
    return (
      <>
        {accent}
        <Problem title={request.reason === "unknown-client" ? "This app is not available" : "This link has expired"}>
          {request.reason === "unknown-client"
            ? "The app that sent you here is not registered with Fern any more. Start the connection again from the app."
            : "Requests to connect an app only last a few minutes. Go back to the app and start connecting again."}
        </Problem>
      </>
    );
  }
  return (
    <>
      {accent}
      <OAuthConsent clientName={request.clientName} redirectHost={request.redirectHost} email={user.email} requested={request.requested} oauthQuery={request.oauthQuery} />
    </>
  );
}

function Problem({ title, children }: { title: string; children: ReactNode }) {
  return (
    <ConsentCard>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <h1 style={{ fontSize: 24, lineHeight: 1.2, letterSpacing: "-.03em", margin: 0 }}>{title}</h1>
        <p style={{ color: "var(--text-2)", fontSize: 14, lineHeight: 1.5, margin: 0 }}>{children}</p>
      </div>
      <div style={{ display: "flex" }}>
        <Link className="btn btn-s" href="/today">Go to Fern</Link>
      </div>
    </ConsentCard>
  );
}
