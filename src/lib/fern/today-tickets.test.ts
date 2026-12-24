import { describe, expect, it } from "vitest";
import { canUndo, focusView, wrapUpView } from "./today-tickets";

describe("the Focus card", () => {
  it("is the Clear tile only with no tasks and no tickets", () => {
    expect(focusView({ total: 0, open: 0 }, 0)).toEqual({ clear: true, progress: false, allDone: false });
  });
  it("shows waiting tickets instead of Clear, with no task progress", () => {
    expect(focusView({ total: 0, open: 0 }, 2)).toEqual({ clear: false, progress: false, allDone: false });
  });
  it("is as before with tasks and no tickets", () => {
    expect(focusView({ total: 2, open: 1 }, 0)).toEqual({ clear: false, progress: true, allDone: false });
    expect(focusView({ total: 2, open: 0 }, 0)).toEqual({ clear: false, progress: true, allDone: true });
  });
  it("does not say that nothing is left while tickets wait", () => {
    expect(focusView({ total: 2, open: 0 }, 1)).toEqual({ clear: false, progress: true, allDone: false });
  });
});

describe("the evening wrap-up", () => {
  it("is as before without tickets", () => {
    expect(wrapUpView({ tasks: 0, habits: 0 }, 0, { finished: 0, total: 0 })).toMatchObject({ empty: true, note: "Everything is done. Enjoy your evening." });
    expect(wrapUpView({ tasks: 1, habits: 2 }, 0, { finished: 0, total: 0 })).toMatchObject({ empty: false, note: "1 task and 2 habits are still open. Move them, or tick them off now." });
  });
  it("leaves tickets out of the sentence about open tasks and habits", () => {
    expect(wrapUpView({ tasks: 2, habits: 1 }, 3, { finished: 0, total: 0 })).toMatchObject({ empty: false, note: "2 tasks and 1 habit are still open. Move them, or tick them off now." });
  });
  it("does not say that everything is done while only tickets are open", () => {
    expect(wrapUpView({ tasks: 0, habits: 0 }, 1, { finished: 0, total: 0 })).toMatchObject({ empty: false, note: "1 ticket is still open." });
    expect(wrapUpView({ tasks: 0, habits: 0 }, 2, { finished: 0, total: 0 })).toMatchObject({ empty: false, note: "2 tickets are still open." });
  });
});

describe("the evening headline", () => {
  const title = (tickets: number, finished: number, total: number, tasks = 0) => wrapUpView({ tasks, habits: 0 }, tickets, { finished, total }).title;

  it("counts what was finished, tickets apart", () => {
    expect(title(0, 2, 3)).toBe("You finished 2 of 3 things today");
    expect(title(1, 3, 3)).toBe("You finished 3 of 3 things today");
  });
  it("says nothing was planned only when that is so", () => {
    expect(title(0, 0, 0)).toBe("Nothing was planned today");
    expect(title(1, 0, 0)).toBe("No tasks or habits today");
    // Overdue tasks are open without being counted for today.
    expect(title(1, 0, 0, 2)).toBe("Nothing was planned today");
  });
});

describe("undoing a check", () => {
  it("is offered unless the ticket was already Done", () => {
    expect(canUndo({ status: "BACKLOG" })).toBe(true);
    expect(canUndo({ status: "DOING" })).toBe(true);
    expect(canUndo({ status: "DONE" })).toBe(false);
  });
});
