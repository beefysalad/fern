import { describe, expect, it } from "vitest";
import config from "../../../../next.config";

describe("Passwords response headers", () => {
  it("rejects framing of the Passwords route", async () => {
    const rules = await config.headers!();
    const rule = rules.find(({ source }) => source === "/passwords" || source === "/passwords/:path*");
    expect(rule?.headers).toEqual(expect.arrayContaining([
      { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
      { key: "X-Frame-Options", value: "DENY" },
    ]));
  });
});
