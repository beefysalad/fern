import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { makeUser, resetDb, testDb } from "@/test/db";

vi.mock("@/lib/db", () => ({ db: testDb }));

import { provisionUser } from "./provision";
import { createTask, deleteTask, listLists, listTasks, setTaskDone, setTaskStatus, updateTask, updateTaskDue } from "./tasks";

async function person() {
  const { id } = await makeUser();
  await provisionUser(id);
  const lists = await listLists(id);
  return { id, lists, work: lists.find((l) => l.name === "Work")! };
}

describe("tasks", () => {
  beforeEach(resetDb);
  afterAll(() => testDb.$disconnect());

  it("lists the four default lists with their colors", async () => {
    const { lists } = await person();
    expect(lists.map((l) => l.name).sort()).toEqual(["Health", "Home", "Personal", "Work"]);
    expect(lists.find((l) => l.name === "Work")!.color).toBe("#2383e2");
  });

  it("creates a task in one of the user's lists and returns it", async () => {
    const a = await person();
    const t = await createTask(a.id, { title: "  Send invoice  ", listId: a.work.id, dueDate: "2026-12-10", dueTime: 570 });
    expect(t).toMatchObject({ title: "Send invoice", listId: a.work.id, listName: "Work", dueDate: "2026-12-10", dueTime: 570, done: false });
    expect(await listTasks(a.id)).toHaveLength(1);
  });

  it("saves a trimmed description, treats a blank one as none, and rejects a huge one", async () => {
    const { id } = await person();
    expect((await createTask(id, { title: "Plan trip", description: "  Book flights\nand a hotel  " })).description).toBe("Book flights\nand a hotel");
    expect((await createTask(id, { title: "No notes", description: "   " })).description).toBeNull();
    expect((await createTask(id, { title: "Bare" })).description).toBeNull();
    await expect(createTask(id, { title: "Long", description: "x".repeat(5001) })).rejects.toThrow(/too long/i);
    expect((await listTasks(id)).find((t) => t.title === "Plan trip")?.description).toBe("Book flights\nand a hotel");
  });

  it("creates a task with no list and no date", async () => {
    const a = await person();
    expect(await createTask(a.id, { title: "Someday" })).toMatchObject({ listId: null, listName: null, dueDate: null, dueTime: null });
  });

  it("refuses a list owned by another user, and creates nothing", async () => {
    const a = await person();
    const b = await person();
    await expect(createTask(a.id, { title: "Sneaky", listId: b.work.id })).rejects.toThrow(/list/i);
    expect(await testDb.task.count()).toBe(0);
  });

  it("refuses a time without a date, a bad time, a bad date and an empty or huge title", async () => {
    const a = await person();
    await expect(createTask(a.id, { title: "x", dueTime: 600 })).rejects.toThrow(/date/i);
    await expect(createTask(a.id, { title: "x", dueDate: "2026-12-10", dueTime: 1440 })).rejects.toThrow(/time/i);
    await expect(createTask(a.id, { title: "x", dueDate: "2026-12-10", dueTime: -1 })).rejects.toThrow(/time/i);
    await expect(createTask(a.id, { title: "x", dueDate: "2026-02-30" })).rejects.toThrow();
    await expect(createTask(a.id, { title: "   " })).rejects.toThrow(/title/i);
    await expect(createTask(a.id, { title: "x".repeat(201) })).rejects.toThrow(/title/i);
    expect(await testDb.task.count()).toBe(0);
  });

  it("marks a task done and undone", async () => {
    const a = await person();
    const t = await createTask(a.id, { title: "Do it" });
    await setTaskDone(a.id, t.id, true);
    expect((await listTasks(a.id))[0].done).toBe(true);
    expect((await testDb.task.findUniqueOrThrow({ where: { id: t.id } })).doneAt).not.toBeNull();
    await setTaskDone(a.id, t.id, false);
    expect((await listTasks(a.id))[0].done).toBe(false);
    expect((await testDb.task.findUniqueOrThrow({ where: { id: t.id } })).doneAt).toBeNull();
  });

  it("changes a due date and time, and refuses a time without a date", async () => {
    const a = await person();
    const t = await createTask(a.id, { title: "Move me", dueDate: "2026-12-10", dueTime: 540 });
    expect(await updateTaskDue(a.id, t.id, { dueDate: "2026-12-11", dueTime: 600 })).toMatchObject({ dueDate: "2026-12-11", dueTime: 600 });
    await expect(updateTaskDue(a.id, t.id, { dueDate: null, dueTime: 600 })).rejects.toThrow(/date/i);
    expect(await updateTaskDue(a.id, t.id, { dueDate: null, dueTime: null })).toMatchObject({ dueDate: null, dueTime: null });
  });

  it("deletes a task", async () => {
    const a = await person();
    const t = await createTask(a.id, { title: "Gone" });
    await deleteTask(a.id, t.id);
    expect(await listTasks(a.id)).toEqual([]);
  });

  it("user A can neither see, complete, change nor delete user B's task", async () => {
    const a = await person();
    const b = await person();
    const t = await createTask(b.id, { title: "B's private task", dueDate: "2026-12-10" });
    expect(await listTasks(a.id)).toEqual([]);
    await expect(setTaskDone(a.id, t.id, true)).rejects.toThrow(/not found/i);
    await expect(updateTaskDue(a.id, t.id, { dueDate: "2026-12-12", dueTime: null })).rejects.toThrow(/not found/i);
    await expect(deleteTask(a.id, t.id)).rejects.toThrow(/not found/i);
    expect(await listTasks(b.id)).toMatchObject([{ title: "B's private task", done: false, dueDate: "2026-12-10" }]);
  });

  it("deleting a list keeps its tasks (list becomes none)", async () => {
    const a = await person();
    const t = await createTask(a.id, { title: "Orphan", listId: a.work.id });
    await testDb.list.delete({ where: { id: a.work.id } });
    expect((await listTasks(a.id)).find((x) => x.id === t.id)).toMatchObject({ listId: null, listName: null });
  });

  it("edits a task's title, description, date, time and list, and can clear them", async () => {
    const { id, lists } = await person();
    const home = lists.find((l) => l.name === "Home")!;
    const t = await createTask(id, { title: "Old", description: "note", dueDate: "2026-12-25", dueTime: 600 });
    const edited = await updateTask(id, t.id, { title: " New title ", description: "  new note ", dueDate: "2026-12-26", dueTime: 90, listId: home.id });
    expect(edited).toMatchObject({ title: "New title", description: "new note", dueDate: "2026-12-26", dueTime: 90, listName: "Home" });
    const cleared = await updateTask(id, t.id, { title: "New title", description: " ", dueDate: null, dueTime: null, listId: null });
    expect(cleared).toMatchObject({ description: null, dueDate: null, dueTime: null, listId: null });
  });

  it("refuses bad edits and changes nothing", async () => {
    const { id, work } = await person();
    const other = await person();
    const t = await createTask(id, { title: "Keep", listId: work.id });
    await expect(updateTask(id, t.id, { title: "", description: null, dueDate: null, dueTime: null, listId: null })).rejects.toThrow(/title/i);
    await expect(updateTask(id, t.id, { title: "x", description: null, dueDate: null, dueTime: 60, listId: null })).rejects.toThrow(/date/i);
    await expect(updateTask(id, t.id, { title: "x", description: "y".repeat(5001), dueDate: null, dueTime: null, listId: null })).rejects.toThrow(/long/i);
    await expect(updateTask(id, t.id, { title: "x", description: null, dueDate: null, dueTime: null, listId: other.work.id })).rejects.toThrow(/list not found/i);
    expect((await listTasks(id))[0]).toMatchObject({ title: "Keep", listName: "Work" });
  });

  it("user A cannot edit user B's task", async () => {
    const a = await person();
    const b = await person();
    const t = await createTask(b.id, { title: "B's task" });
    await expect(updateTask(a.id, t.id, { title: "Hijacked", description: null, dueDate: null, dueTime: null, listId: null })).rejects.toThrow(/not found/i);
    expect((await listTasks(b.id))[0].title).toBe("B's task");
  });

  it("new tasks start as Not started, and a status moves a task between columns", async () => {
    const { id } = await person();
    const t = await createTask(id, { title: "Board me" });
    expect(t.status).toBe("NOT_STARTED");
    await setTaskStatus(id, t.id, "IN_PROGRESS");
    expect((await listTasks(id))[0]).toMatchObject({ status: "IN_PROGRESS", done: false });
    await setTaskStatus(id, t.id, "DONE");
    expect((await listTasks(id))[0]).toMatchObject({ status: "DONE", done: true });
    await setTaskStatus(id, t.id, "NOT_STARTED");
    expect((await listTasks(id))[0]).toMatchObject({ status: "NOT_STARTED", done: false });
  });

  it("the checkbox and the status stay in step, and Done keeps its first completion time", async () => {
    const { id } = await person();
    const t = await createTask(id, { title: "Tick me" });
    await setTaskDone(id, t.id, true);
    const first = await testDb.task.findUniqueOrThrow({ where: { id: t.id } });
    expect(first).toMatchObject({ status: "DONE" });
    expect(first.doneAt).not.toBeNull();
    await setTaskStatus(id, t.id, "DONE"); // already done: nothing changes, no error
    expect((await testDb.task.findUniqueOrThrow({ where: { id: t.id } })).doneAt).toEqual(first.doneAt);
    await setTaskDone(id, t.id, false);
    expect(await testDb.task.findUniqueOrThrow({ where: { id: t.id } })).toMatchObject({ status: "NOT_STARTED", doneAt: null });
  });

  it("an In progress task is not done, and editing can set the status", async () => {
    const { id } = await person();
    const t = await createTask(id, { title: "Edit status", status: "IN_PROGRESS" });
    expect(t).toMatchObject({ status: "IN_PROGRESS", done: false });
    const edited = await updateTask(id, t.id, { title: "Edit status", description: null, dueDate: null, dueTime: null, listId: null, status: "DONE" });
    expect(edited).toMatchObject({ status: "DONE", done: true });
  });

  it("the database refuses a Done task with no completion time, and the reverse", async () => {
    const { id } = await person();
    const t = await createTask(id, { title: "Constraint" });
    await expect(testDb.task.update({ where: { id: t.id }, data: { status: "DONE" } })).rejects.toThrow();
    await expect(testDb.task.update({ where: { id: t.id }, data: { doneAt: new Date() } })).rejects.toThrow();
  });

  it("rejects an unknown status and another user's task", async () => {
    const a = await person();
    const b = await person();
    const t = await createTask(b.id, { title: "B's card" });
    await expect(setTaskStatus(a.id, t.id, "IN_PROGRESS")).rejects.toThrow(/not found/i);
    await expect(setTaskStatus(b.id, t.id, "ARCHIVED" as never)).rejects.toThrow(/invalid status/i);
    expect((await listTasks(b.id))[0].status).toBe("NOT_STARTED");
  });
});
