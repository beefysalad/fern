import { describe, expect, it } from "vitest";
import config from "../../next.config";

type Rule = { source: string; headers: { key: string; value: string }[] };

async function rules(): Promise<Rule[]> {
  return (await config.headers!()) as Rule[];
}

function matches(source: string, path: string): boolean {
  if (source === "/:path*") return true;
  if (source.endsWith("/:path*")) {
    const base = source.slice(0, -"/:path*".length);
    return path === base || path.startsWith(`${base}/`);
  }
  return source === path;
}

// Next's documented order: later rules override earlier ones for the same key.
async function resolve(path: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const rule of await rules()) {
    if (!matches(rule.source, path)) continue;
    for (const h of rule.headers) out[h.key] = h.value;
  }
  return out;
}

describe("site-wide security headers", () => {
  it("puts the global rule first with the four headers", async () => {
    const [first] = await rules();
    expect(first.source).toBe("/:path*");
    expect(first.headers).toEqual([
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    ]);
  });

  it("keeps the specific overrides", async () => {
    expect((await resolve("/auth/reset"))["Referrer-Policy"]).toBe("no-referrer");
    expect((await resolve("/sw.js"))["Content-Security-Policy"]).toBe(
      "default-src 'self'; script-src 'self'",
    );
    expect((await resolve("/today"))["X-Frame-Options"]).toBe("DENY");
    expect((await resolve("/passwords"))["Content-Security-Policy"]).toBe(
      "frame-ancestors 'none'",
    );
  });
});
