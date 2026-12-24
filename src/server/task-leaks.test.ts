import { beforeEach, describe, expect, it, vi } from "vitest";
import { toDbDate } from "@/lib/fern/dates";
import { makeUser, resetDb, testDb } from "@/test/db";

vi.mock("@/lib/db", async () => ({ db: (await import("@/test/db")).testDb }));
import { readTools } from "@/mcp/read-tools";
import { listEvents } from "./events";
import { getFlowSummary } from "./flow";
import { createProject } from "./projects";
import { listTasks } from "./tasks";
import { createTicket, listTodayTickets } from "./tickets";

beforeEach(resetDb);

const NOW = new Date("2026-12-24T12:00:00.000Z");
const range = { from: new Date("2026-12-01T00:00:00Z"), to: new Date("2027-01-01T00:00:00Z") };

// Tickets are not tasks: they never reach the task list, the Flow picker, Calendar or an assistant's list_tasks.
describe("a full backlog of tickets", () => {
  it("leaves tasks, Flow and Calendar exactly as they were", async () => {
    const userId = (await makeUser()).id;
    await testDb.preference.create({ data: { userId, timeZone: "UTC" } });
    await testDb.task.create({ data: { userId, title: "task", dueDate: toDbDate("2026-12-24") } });
    await testDb.event.create({
      data: { userId, title: "event", startsAt: new Date("2026-12-24T09:00:00Z"), endsAt: new Date("2026-12-24T10:00:00Z"), kind: "MEETING" },
    });
    await testDb.flowSession.create({
      data: { userId, focusMinutes: 25, breakMinutes: 5, startedAt: new Date("2026-12-24T08:00:00Z"), endedAt: new Date("2026-12-24T08:25:00Z"), minutes: 25 },
    });
    const listTool = readTools.find((t) => t.name === "list_tasks")!;
    const everything = async () => ({
      tasks: await listTasks(userId),
      assistant: await listTool.run({ userId, canWrite: false, areas: [], key: { tokenId: "t" } }, {}),
      flow: await getFlowSummary(userId, NOW),
      events: await listEvents(userId, range),
    });

    const before = await everything();
    await createProject(userId, { key: "FERN", name: "Fern", color: "#7a2fc2" });
    const statuses = ["BACKLOG", "NEXT", "DOING"];
    for (let i = 0; i < 40; i++) {
      await createTicket(userId, "FERN", { title: `ticket ${i}`, status: statuses[i % 3], showOnToday: true, dueDate: "2026-12-24" });
    }

    expect(await listTodayTickets(userId, NOW)).toHaveLength(40);
    expect(await everything()).toEqual(before);
  });
});
