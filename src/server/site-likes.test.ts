import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDb } from "@/test/db";
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
import { getLikes, setLike } from "./site-likes";

beforeEach(resetDb);

describe("site likes", () => {
  it("counts one like per address even when tapped twice", async () => {
    await setLike("a", true);
    expect(await setLike("a", true)).toEqual({ count: 1, liked: true });
    expect(await setLike("b", true)).toEqual({ count: 2, liked: true });
  });
  it("takes a like back", async () => {
    await setLike("a", true);
    await setLike("b", true);
    expect(await setLike("a", false)).toEqual({ count: 1, liked: false });
    expect(await setLike("a", false)).toEqual({ count: 1, liked: false });
  });
  it("lets an unknown address read the count but not add to it", async () => {
    await setLike("a", true);
    expect(await setLike(null, true)).toEqual({ count: 1, liked: false });
    expect(await getLikes(null)).toEqual({ count: 1, liked: false });
  });
});
