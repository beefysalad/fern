import { describe, expect, it } from "vitest";
import { GET as open } from "./open/route";
import { GET as startGoogle } from "./start-google/route";
import { GET as connectCalendar } from "./connect-calendar/route";

// In the desktop app the shell intercepts these paths before they load. Anywhere else (a normal browser, a stale link)
// they must do nothing at all: no session reads, no writes, just a redirect home.
describe("inert desktop routes", () => {
  for (const [name, handler] of [["open", open], ["start-google", startGoogle], ["connect-calendar", connectCalendar]] as const) {
    it(`/desktop/${name} redirects to / with no side effects`, () => {
      const response = handler();
      expect(response.status).toBe(302);
      expect(response.headers.get("location")).toBe("/");
      expect(response.headers.get("set-cookie")).toBeNull();
      expect(response.headers.get("cache-control")).toContain("no-store");
    });
  }
});
