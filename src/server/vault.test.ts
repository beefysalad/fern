import { beforeEach, describe, expect, it } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";

beforeEach(resetDb);

describe("vault: database constraints", () => {
  it("rejects lengthMins of 0, -5 and 1441 but accepts null and 1440", async () => {
    const { id: userId } = await makeUser();
    for (const lengthMins of [0, -5, 1441]) {
      await expect(testDb.vaultItem.create({
        data: { userId, kind: "MOVIE", title: "A movie", lengthMins },
      })).rejects.toThrow();
    }
    for (const lengthMins of [null, 1440]) {
      const item = await testDb.vaultItem.create({
        data: { userId, kind: "MOVIE", title: "A movie", lengthMins },
      });
      expect(item.lengthMins).toBe(lengthMins);
    }
    expect(await testDb.vaultItem.count({ where: { userId } })).toBe(2);
  });

  it("rejects titles of 0 and 201 chars by CHECK but accepts 1 and 200 chars", async () => {
    const { id: userId } = await makeUser();
    for (const title of ["", "x".repeat(201)]) {
      await expect(testDb.vaultItem.create({
        data: { userId, kind: "MOVIE", title },
      })).rejects.toThrow(/VaultItem_title_length_check/);
    }
    for (const title of ["x", "x".repeat(200)]) {
      const item = await testDb.vaultItem.create({
        data: { userId, kind: "MOVIE", title },
      });
      expect(item.title).toBe(title);
    }
    expect(await testDb.vaultItem.count({ where: { userId } })).toBe(2);
  });

});
