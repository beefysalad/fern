/* eslint-disable @typescript-eslint/no-explicit-any -- A stand-in for the page, as there is no DOM library here. */
import { beforeEach, expect, it, vi } from "vitest";
import { drawn } from "./fake-dom";

vi.mock("next/link", () => ({ default: () => null }));
// These two load server code.
vi.mock("./card-menu", () => ({ LaneMark: () => null }));
vi.mock("./ticket-bits", () => ({ TicketId: () => null }));
vi.mock("./field-menu", () => ({ FIELD_LABELS: {}, FieldMenu: () => null, useFieldMenu: () => ({ asked: null, ask: vi.fn(), close: vi.fn() }) }));

import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { TicketList } from "./ticket-list";

const ticket = (number: number): any => ({
  id: `t${number}`, key: "FERN", number, title: `Old ${number}`, status: "NEXT", type: "BUG", priority: null, size: null, labels: [], blockedBy: [], relatesTo: [], waitsOn: [], parent: null,
  dueDate: null, startDate: null, wontDo: false, color: null, doneAt: null, createdAt: "2026-12-24T00:00:00.000Z", updatedAt: "2026-12-24T00:00:00.000Z", noteCount: 0, steps: null, showOnToday: false,
});
const onTitle = vi.fn();
let box: any;
let draw: (shown?: any[]) => void;
const boxOf = (number: number) => drawn(box).find(({ props }) => props["aria-label"] === `Title of FERN-${number}`)?.props;
const rename = (number: number) => flushSync(() => drawn(box).find(({ props }) => props["aria-label"] === `Rename FERN-${number}`)!.props.onClick());
const type = (number: number, value: string) => flushSync(() => boxOf(number).onChange({ target: { value } }));
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

beforeEach(() => {
  vi.resetAllMocks();
  box = document.createElement("div");
  const tickets = [ticket(1), ticket(2)];
  draw = (shown = tickets) => flushSync(() => root.render(createElement(TicketList, { tickets: shown, all: tickets, setup, narrowed: false, today: "2026-12-25", onChange: vi.fn(), onEdit: vi.fn(), onDelete: vi.fn(), onTitle })));
  const root = createRoot(box);
  const setup: any = { view: "list", listGroup: "", sort: null, shut: [], hidden: [], filters: { types: [], priorities: [], labels: [], epics: [] } };
  draw();
});

it.each([["could not be saved", { ok: false }], ["was changed elsewhere", { ok: false, latest: "Theirs" }]])("keeps a new title that %s while another is typed", async (_, reply) => {
  onTitle.mockResolvedValue(reply);
  rename(1);
  type(1, "Mine");
  boxOf(1).onBlur();
  rename(2);
  type(2, "Other");
  await settle();
  expect([boxOf(1)?.value, boxOf(2)?.value]).toEqual(["Mine", "Other"]);
});

it("closes only the one that was saved", async () => {
  onTitle.mockResolvedValue({ ok: true });
  rename(1);
  type(1, "Mine");
  boxOf(1).onBlur();
  rename(2);
  type(2, "Other");
  await settle();
  expect([boxOf(1)?.value, boxOf(2)?.value]).toEqual([undefined, "Other"]);
});

it("still has a title that could not be saved after its row was out of sight", async () => {
  onTitle.mockResolvedValueOnce({ ok: false, latest: "Theirs" }).mockResolvedValue({ ok: true });
  rename(1);
  type(1, "Mine");
  boxOf(1).onBlur();
  await settle();
  draw([ticket(2)]);
  expect(boxOf(1)).toBeUndefined();
  draw();
  expect(boxOf(1).value).toBe("Mine");
  boxOf(1).onKeyDown({ key: "Enter", nativeEvent: {}, preventDefault() {} });
  await settle();
  expect(onTitle).toHaveBeenLastCalledWith(expect.objectContaining({ id: "t1" }), "Mine", "Theirs");
  expect(boxOf(1)).toBeUndefined();
});
