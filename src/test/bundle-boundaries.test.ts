import { describe, expect, it } from "vitest";
import { reachable } from "./import-graph";

const STORE = "src/components/fern/store.tsx";
const OVERLAYS = "src/components/fern/overlays.tsx";
const ENTRIES = [
  "src/app/page.tsx",
  "src/app/about/page.tsx",
  "src/app/auth/page.tsx",
  "src/app/auth/reset/page.tsx",
  "src/app/developer/page.tsx",
  "src/app/review/page.tsx",
  "src/app/privacy/page.tsx",
  "src/app/terms/page.tsx",
  "src/app/changelog/page.tsx",
  "src/app/oauth/consent/page.tsx",
  "src/app/welcome/page.tsx",
  "src/app/layout.tsx",
  "src/app/error.tsx",
  "src/app/not-found.tsx",
  "src/app/global-error.tsx",
  "src/app/welcome/layout.tsx",
];

describe("bundle boundaries", () => {
  it("app layout reaches the store and overlays (positive control)", () => {
    const r = reachable("src/app/(app)/layout.tsx");
    expect(r.has(STORE)).toBe(true);
    expect(r.has(OVERLAYS)).toBe(true);
  });
  for (const entry of ENTRIES) {
    it(`${entry} reaches neither the store nor overlays`, () => {
      const r = reachable(entry);
      expect(r.has(STORE)).toBe(false);
      expect(r.has(OVERLAYS)).toBe(false);
    });
  }
});
