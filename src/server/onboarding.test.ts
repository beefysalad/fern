import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";

vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));

import { completeOnboarding } from "@/server/onboarding";
import type { OnboardingInput } from "@/lib/fern/onboarding";

beforeEach(resetDb);

const input: OnboardingInput = { name: "Patrick", accent: "teal", avatar: "flame", comingFrom: "other", useFor: ["work", "health"] };

async function userWithPreference() {
  const { id } = await makeUser({ name: "Old Name" });
  await testDb.preference.create({ data: { userId: id } });
  return id;
}
const prefOf = (userId: string) => testDb.preference.findUniqueOrThrow({ where: { userId } });

describe("completeOnboarding", () => {
  it("saves the name, choices and onboardedAt", async () => {
    const id = await userWithPreference();
    await completeOnboarding(id, input);
    const pref = await prefOf(id);
    expect((await testDb.user.findUniqueOrThrow({ where: { id } })).name).toBe("Patrick");
    expect(pref).toMatchObject({ accent: "teal", avatar: "flame", comingFrom: "other", useFor: ["work", "health"] });
    expect(pref.onboardedAt).toBeInstanceOf(Date);
  });

  it("keeps the first onboardedAt when completed again", async () => {
    const id = await userWithPreference();
    await completeOnboarding(id, input);
    const first = (await prefOf(id)).onboardedAt;
    await completeOnboarding(id, { ...input, accent: "rose" });
    const pref = await prefOf(id);
    expect(pref.onboardedAt).toEqual(first);
    expect(pref.accent).toBe("rose");
  });

  it("only touches the given user", async () => {
    const a = await userWithPreference();
    const b = await userWithPreference();
    await completeOnboarding(a, input);
    expect((await prefOf(b)).onboardedAt).toBeNull();
    expect((await testDb.user.findUniqueOrThrow({ where: { id: b } })).name).toBe("Old Name");
  });

  it("rejects a user without a preference row and leaves the name alone", async () => {
    const { id } = await makeUser({ name: "Old Name" });
    await expect(completeOnboarding(id, input)).rejects.toThrow();
    expect((await testDb.user.findUniqueOrThrow({ where: { id } })).name).toBe("Old Name");
  });
});
