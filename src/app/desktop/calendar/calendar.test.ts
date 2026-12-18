import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";

vi.mock("@/lib/db", () => ({ db: testDb }));

import { issueCalendarIntent } from "@/server/desktop-auth";
import { CalendarView } from "./calendar-view";
import { viewFor } from "./state";

const html = (node: ReactNode) => renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() }, node));
const view = (v: Parameters<typeof CalendarView>[0]["view"], intent: string) => createElement(CalendarView, { view: v, intent });

describe("/desktop/calendar", () => {
  beforeEach(resetDb);
  afterAll(() => testDb.$disconnect());

  it("reading the page never spends the intent", async () => {
    const user = await makeUser({ email: "owner@x.com" });
    const intent = await issueCalendarIntent(user.id);
    for (let i = 0; i < 3; i++) expect(await viewFor(intent, user)).toEqual({ kind: "ready", email: "owner@x.com" });
    expect((await testDb.desktopCalendarIntent.findFirstOrThrow()).consumedAt).toBeNull();
  });

  it("shows only the browser's own account when the intent belongs to someone else", async () => {
    const appUser = await makeUser({ email: "app-account@x.com" });
    const browserUser = await makeUser({ email: "browser-account@x.com" });
    const intent = await issueCalendarIntent(appUser.id);
    const found = await viewFor(intent, browserUser);
    expect(found).toEqual({ kind: "mismatch", email: "browser-account@x.com" });
    const markup = html(view(found, intent));
    expect(markup).toContain("browser-account@x.com");
    expect(markup).toContain("Switch account");
    expect(markup).not.toContain("app-account@x.com");
    expect(markup).not.toContain("Continue to Google");
  });

  it("offers Continue and Switch account for the right account", async () => {
    const user = await makeUser({ email: "owner@x.com" });
    const intent = await issueCalendarIntent(user.id);
    const markup = html(view(await viewFor(intent, user), intent));
    expect(markup).toContain("Continue to Google");
    expect(markup).toContain("Switch account");
  });

  it("treats a malformed, unknown, expired or used intent as expired, naming nobody", async () => {
    const user = await makeUser({ email: "owner@x.com" });
    const expired = await issueCalendarIntent(user.id);
    await testDb.desktopCalendarIntent.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    for (const intent of [undefined, "", "short", "A".repeat(43), expired]) {
      const found = await viewFor(intent, user);
      expect(found).toEqual({ kind: "invalid" });
      const markup = html(view(found, "x"));
      expect(markup).toContain("expired");
      expect(markup).not.toContain("owner@x.com");
    }
  });
});
