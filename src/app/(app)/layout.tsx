import { Suspense, type ReactNode } from "react";
import { AppShell } from "@/components/fern/app/shell";
import { TimeZoneSync } from "@/components/fern/time-zone-sync";
import { requireUser } from "@/server/session";

// Request-time session access has to sit below a Suspense boundary (cacheComponents).
async function AuthGate({ children }: { children: ReactNode }) {
  const user = await requireUser();
  return (
    <AppShell initialUserName={user.name}>
      <TimeZoneSync />
      {children}
    </AppShell>
  );
}

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<div style={{ minHeight: "100dvh", background: "var(--bg)" }} />}>
      <AuthGate>{children}</AuthGate>
    </Suspense>
  );
}
