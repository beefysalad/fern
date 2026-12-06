import { Suspense, type ReactNode } from "react";
import { AppShell } from "@/components/fern/app/shell";
import { SidebarUser } from "@/components/fern/app/sidebar-user";
import { PreferenceSync } from "@/components/fern/preference-sync";
import { TimeZoneSync } from "@/components/fern/time-zone-sync";
import { getPreferences } from "@/server/preferences";
import { requireUser } from "@/server/session";

// Request-time session access has to sit below a Suspense boundary (cacheComponents), and the
// layout must always render {children} so Next can validate instant navigation. So the shell and
// children render unconditionally; the guards (SidebarUser, Guard) redirect signed-out visitors.
async function Guard() {
  const user = await requireUser();
  // A missing preference row must never take the whole app down; fall back to defaults.
  const prefs = await getPreferences(user.id).catch(() => ({ theme: "SYSTEM" as const, widgetOrder: [] as string[] }));
  return (
    <>
      <TimeZoneSync />
      <PreferenceSync theme={prefs.theme} widgetOrder={prefs.widgetOrder} />
    </>
  );
}

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <AppShell
      userSlot={
        <Suspense fallback={<span className="av" />}>
          <SidebarUser />
        </Suspense>
      }
    >
      <Suspense fallback={null}>
        <Guard />
      </Suspense>
      {children}
    </AppShell>
  );
}
