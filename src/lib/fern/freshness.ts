const MIN_GAP_MS = 60_000;

/** The server rendered an older day than the person's clock shows, and the last attempt was not within a minute. */
export function rolloverDue(a: { serverToday: string; liveToday: string | null; lastAt: number | null; now: number }): boolean {
  if (a.liveToday === null || a.liveToday === a.serverToday) return false;
  return a.lastAt === null || a.now - a.lastAt >= MIN_GAP_MS;
}

/** The tab was shown again and the last refresh was at least a minute ago. */
export function focusRefreshDue(a: { lastAt: number | null; now: number }): boolean {
  return a.lastAt === null || a.now - a.lastAt >= MIN_GAP_MS;
}
