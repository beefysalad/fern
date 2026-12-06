import { describe, expect, it } from "vitest";
import { googleSignInErrorMessage } from "./errors";

describe("Google sign-in error messages", () => {
  it("explains setup only for Better Auth's missing-provider error", () => {
    expect(googleSignInErrorMessage({ code: "PROVIDER_NOT_FOUND", status: 404 })).toBe(
      "Google sign-in isn't set up yet. Use your email and password instead.",
    );
  });

  it.each([
    { code: "INVALID_TOKEN", status: 401 },
    { code: "INTERNAL_SERVER_ERROR", status: 500 },
    { code: "ID_TOKEN_NOT_SUPPORTED", status: 404 },
    { status: 404 },
    {},
  ])("keeps other errors generic: %j", (error) => {
    expect(googleSignInErrorMessage(error)).toBe(
      "Google sign-in didn't work. Try again, or use your email and password.",
    );
  });
});
