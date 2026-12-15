import { Suspense, cache, type ReactNode } from "react";
import { redirect } from "next/navigation";
import { FernProvider } from "@/components/fern/store";
import { Overlays } from "@/components/fern/overlays";
import { AccentStyle } from "@/components/fern/accent-style";
import { AppShell } from "@/components/fern/app/shell";
import { SidebarUser } from "@/components/fern/app/sidebar-user";
import { ActivityPing } from "@/components/fern/activity-ping";
import { CalendarAutoSync } from "@/components/fern/calendar-sync";
import { EventsSync } from "@/components/fern/events-sync";
import { FreshnessSync } from "@/components/fern/freshness-sync";
import { TasksSync } from "@/components/fern/tasks-sync";
import { PreferencesSeed } from "@/components/fern/preferences-seed";
import { PreferenceSync } from "@/components/fern/preference-sync";
import { SleepReminder } from "@/components/fern/sleep-reminder";
import { FlowClock } from "@/components/fern/flow-clock";
import { TimeZoneSync } from "@/components/fern/time-zone-sync";
import { todayIn } from "@/lib/fern/dates";
import { calendarWindow, toClientEvents } from "@/lib/fern/event-view";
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
const loadRealPrefs = cache((userId: string) => getPreferences(userId).catch(() => null));
const loadPrefs = cache(async (userId: string) =>
  (await loadRealPrefs(userId)) ?? {
    theme: "SYSTEM" as const,
    widgetOrder: [] as string[],
    timeZone: "UTC",
    accent: "violet" as const,
    palette: "fern" as const,
    onboardedAt: new Date() as Date | null,
  },
);

// Rendered outside AppShell's hydration-gated children so the accent is in the first HTML (no violet flash)
// and a first-time user is redirected to /welcome without the dashboard painting first.
async function Theme() {
  const user = await requireUser();
  const prefs = await loadPrefs(user.id);
  if (!prefs.onboardedAt) redirect("/welcome");
  return <AccentStyle accent={prefs.accent} palette={prefs.palette} />;
}

async function Guard() {
  const user = await requireUser();
  const prefs = await loadPrefs(user.id);
  const real = await loadRealPrefs(user.id);
  const today = todayIn(prefs.timeZone);
  const window = calendarWindow(today, prefs.timeZone);
  const [tasks, lists, events] = await Promise.all([listTasks(user.id), listLists(user.id), listEvents(user.id, window)]);
  return (
    <>
      {real ? <PreferencesSeed userId={user.id} prefs={real} /> : null}
      <TimeZoneSync />
      <ActivityPing />
      <SleepReminder />
      <FlowClock />
      <PreferenceSync theme={prefs.theme} widgetOrder={prefs.widgetOrder} />
      <TasksSync tasks={toClientTasks(tasks, today)} today={today} timeZone={prefs.timeZone} listIds={listIdsByName(lists)} />
      <FreshnessSync today={today} />
      <EventsSync events={toClientEvents(events, today, prefs.timeZone)} />
      <CalendarAutoSync />
    </>
  );
}

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <FernProvider>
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
    <Overlays />
    </FernProvider>
  );
}
