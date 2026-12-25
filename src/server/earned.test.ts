import { beforeEach, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";
import { addDays, toDbDate } from "@/lib/fern/dates";
vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
import { getEarned } from "./earned";
import { archiveHabit, createHabit } from "./habits";
import { createProject } from "./projects";
import { createTicket } from "./tickets";

const today = "2026-12-25";
beforeEach(resetDb);
/** Done `days` days in a row, the last one `ago` days ago. */
async function habit(userId: string, name: string, days: number, ago: number) {
  const { id } = await createHabit(userId, name);
  await testDb.habitLog.createMany({ data: Array.from({ length: days }, (_, i) => ({ userId, habitId: id, date: toDbDate(addDays(today, -ago - i)) })) });
  return id;
}

it("gives a cup for 30 days in a row, and keeps it once the streak ended or the habit was archived", async () => {
  const { id: userId } = await makeUser(), { id: other } = await makeUser();
  await habit(userId, "Now", 30, 0);
  await habit(userId, "Almost", 29, 0);
  await habit(userId, "Ended", 45, 100);
  await archiveHabit(userId, await habit(userId, "Archived", 31, 200));
  await habit(other, "Theirs", 60, 0);
  expect((await getEarned(userId, today)).cups.map((c) => [c.name, c.best, c.unit])).toEqual([["Ended", 45, "days"], ["Archived", 31, "days"], ["Now", 30, "days"]]);
});
it("lists epics that are done, newest first, and nobody else's", async () => {
  const { id: userId } = await makeUser(), { id: other } = await makeUser();
  const project = { key: "FERN", name: "Fern", color: "#7a2fc2" };
  for (const id of [userId, other]) await createProject(id, project);
  const add = async (id: string, title: string, type: string, data: object) => {
    const t = await createTicket(id, "FERN", { title, type });
    await testDb.ticket.update({ where: { id: t.id }, data });
  };
  const done = (day: string) => ({ status: "DONE" as const, doneAt: toDbDate(day) });
  await add(userId, "First", "EPIC", done("2026-11-01"));
  await add(userId, "Second", "EPIC", done("2026-12-01"));
  await add(userId, "Open", "EPIC", {});
  await add(userId, "Dropped", "EPIC", { ...done("2026-12-02"), wontDo: true });
  await add(userId, "Deleted", "EPIC", { ...done("2026-12-03"), deletedAt: new Date() });
  await add(userId, "Not an epic", "FEATURE", done("2026-12-04"));
  await add(other, "Theirs", "EPIC", done("2026-12-05"));
  expect((await getEarned(userId, today)).epics.map((e) => [e.key, e.title])).toEqual([["FERN", "Second"], ["FERN", "First"]]);
});
