import { Suspense, type ReactNode } from "react";
import { AppShell } from "@/components/fern/app/shell";
import { SidebarUser } from "@/components/fern/app/sidebar-user";
import { TimeZoneSync } from "@/components/fern/time-zone-sync";
import { requireUser } from "@/server/session";

// Request-time session access has to sit below a Suspense boundary (cacheComponents), and the
// layout must always render {children} so Next can validate instant navigation. So the shell and
// children render unconditionally; the guards (SidebarUser, Guard) redirect signed-out visitors.
async function Guard() {
  await requireUser();
  return <TimeZoneSync />;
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
