import { readFileSync } from "node:fs";
import { afterAll, beforeEach, expect, it } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";

beforeEach(resetDb);
afterAll(() => testDb.$disconnect());

const FILE = new URL("../../prisma/migrations/20261225100000_ticket_fields/migration.sql", import.meta.url);

/** The statements that move existing data, as the migration runs them. */
function dataStatements(): string[] {
  const [, rest] = readFileSync(FILE, "utf8").split("-- data:start");
  return rest.split("-- data:end")[0].split(";").map((sql) => sql.trim()).filter(Boolean);
}

it("carries blockers, issue links and activity over to the new fields", async () => {
  const { id: userId } = await makeUser();
  const { id: projectId } = await testDb.project.create({ data: { userId, key: "FERN", name: "Fern", color: "#7a2fc2" } });
  const make = (number: number, extra: object = {}) =>
    testDb.ticket.create({ data: { userId, projectId, number, title: `t${number}`, position: number, ...extra } });
  const links = [
    "https://github.com/a/b/issues/278/", "https://github.com/a/b/pull/285", "https://github.com/a/b/issues/9#issuecomment-1", "https://example.com/issues/3",
  ];
  const blocker = await make(1, { linkUrl: links[0] });
  const blocked = await make(2, { linkUrl: links[1], blockedById: blocker.id });
  await make(3, { linkUrl: links[2] });
  await make(4, { linkUrl: links[3] });
  for (const text of ["Created", "Moved to Doing", "Moved to a new branch", "Fixed the undo stack"]) {
    await testDb.ticketActivity.create({ data: { ticketId: blocker.id, actor: "OWNER", text } });
  }

  const statements = dataStatements();
  expect(statements).toHaveLength(3);
  for (const sql of statements) await testDb.$executeRawUnsafe(sql);

  expect(await testDb.ticketLink.findMany({ select: { fromId: true, toId: true, kind: true } }))
    .toEqual([{ fromId: blocker.id, toId: blocked.id, kind: "BLOCKS" }]);
  expect(await testDb.ticket.findMany({ select: { issueUrl: true, linkUrl: true }, orderBy: { number: "asc" } })).toEqual([
    { issueUrl: "https://github.com/a/b/issues/278", linkUrl: null },
    ...links.slice(1).map((linkUrl) => ({ issueUrl: null, linkUrl })),
  ]);
  const activity = await testDb.ticketActivity.findMany({ select: { text: true, kind: true } });
  expect(Object.fromEntries(activity.map((a) => [a.text, a.kind]))).toEqual({
    Created: "HISTORY", "Moved to Doing": "HISTORY", "Moved to a new branch": "NOTE", "Fixed the undo stack": "NOTE",
  });
});
