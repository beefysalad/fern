import { describe, expect, it } from "vitest";
import { signOutPrint } from "./nav-data";

describe("signOutPrint", () => {
  it("is empty when nothing would be deleted", () => {
    expect(signOutPrint([], "")).toBe("");
  });
  it("differs when the held pages or the drafts change, so an earlier warning does not cover them", () => {
    const a = signOutPrint(["Plan"], "");
    expect(signOutPrint(["Plan"], "")).toBe(a);
    expect(signOutPrint(["Plan", "Notes"], "")).not.toBe(a);
    expect(signOutPrint([], "k@h")).not.toBe(a);
    expect(signOutPrint([], "k@h")).not.toBe(signOutPrint([], "k@h2"));
  });
});
