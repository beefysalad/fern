import { Suspense, cache, type ReactNode } from "react";
import { redirect } from "next/navigation";
import { AccentStyle } from "@/components/fern/accent-style";
import { AppShell } from "@/components/fern/app/shell";
import { SidebarUser } from "@/components/fern/app/sidebar-user";
import { EventsSync } from "@/components/fern/events-sync";
import { TasksSync } from "@/components/fern/tasks-sync";
import { PreferenceSync } from "@/components/fern/preference-sync";
import { TimeZoneSync } from "@/components/fern/time-zone-sync";
import { addDays, dayRangeUtc, todayIn } from "@/lib/fern/dates";
import { toClientEvents } from "@/server/event-view";
import { listEvents } from "@/server/events";
import { getPreferences } from "@/server/preferences";
import { listIdsByName, toClientTasks } from "@/server/task-view";
import { listLists, listTasks } from "@/server/tasks";
import { requireUser } from "@/server/session";

// Request-time session access has to sit below a Suspense boundary (cacheComponents), and the
// layout must always render {children} so Next can validate instant navigation. So the shell and
// children render unconditionally; the guards (SidebarUser, Guard) redirect signed-out visitors.
// One preference read per request, shared by Guard and Theme below.
// With no preference row there is nothing to onboard into, so treat the user as onboarded (avoids a /today <-> /welcome loop).
const loadPrefs = cache(async (userId: string) =>
  getPreferences(userId).catch(() => ({
    theme: "SYSTEM" as const,
    widgetOrder: [] as string[],
    timeZone: "UTC",
    accent: "violet" as const,
    onboardedAt: new Date() as Date | null,
  })),
);

// Rendered outside AppShell's hydration-gated children so the accent is in the first HTML (no violet flash)
// and a first-time user is redirected to /welcome without the dashboard painting first.
async function Theme() {
  const user = await requireUser();
  const prefs = await loadPrefs(user.id);
  if (!prefs.onboardedAt) redirect("/welcome");
  return <AccentStyle accent={prefs.accent} />;
}

async function Guard() {
  const user = await requireUser();
  const prefs = await loadPrefs(user.id);
  const today = todayIn(prefs.timeZone);
  // Calendar window: about six months back and a year ahead, in the user's own days.
  const window = { from: dayRangeUtc(addDays(today, -180), prefs.timeZone).start, to: dayRangeUtc(addDays(today, 365), prefs.timeZone).end };
  const [tasks, lists, events] = await Promise.all([listTasks(user.id), listLists(user.id), listEvents(user.id, window)]);
  return (
    <>
      <TimeZoneSync />
      <PreferenceSync theme={prefs.theme} widgetOrder={prefs.widgetOrder} />
      <TasksSync tasks={toClientTasks(tasks, today)} today={today} timeZone={prefs.timeZone} listIds={listIdsByName(lists)} />
      <EventsSync events={toClientEvents(events, today, prefs.timeZone)} />
    </>
  );
}

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <>
    <Suspense fallback={null}>
      <Theme />
    </Suspense>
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
    </>
  );
}
