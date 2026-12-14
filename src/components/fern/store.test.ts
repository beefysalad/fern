import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/actions/preferences", () => ({}));
vi.mock("@/app/actions/events", () => ({}));
vi.mock("@/app/actions/tasks", () => ({}));
import { palItems } from "./store";

describe("command palette navigation", () => {
  it("opens Passwords from the full list or a name search", () => {
    const expected = { k: "nav", label: "Open Passwords", v: "passwords" };
    expect(palItems("")).toContainEqual(expected);
    expect(palItems("passwords")).toContainEqual(expected);
    expect(palItems("calendar")).not.toContainEqual(expected);
  });
});
