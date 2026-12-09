import { describe, expect, it } from "vitest";
import { TOKEN_FORM_DEFAULTS } from "./api-token-shape";

describe("TOKEN_FORM_DEFAULTS", () => {
  it("starts read-only and expiring in 30 days", () => {
    expect(TOKEN_FORM_DEFAULTS).toEqual({ readOnly: true, expiry: "30" });
  });
});
