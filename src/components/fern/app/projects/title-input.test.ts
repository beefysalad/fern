/* eslint-disable @typescript-eslint/no-explicit-any -- A stand-in for the page, as there is no DOM library here. */
import { beforeEach, expect, it, vi } from "vitest";
import { drawn } from "./fake-dom";
import { createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import type { TicketCard } from "@/lib/fern/tickets";
import { TitleInput, type TitleDraft } from "./title-input";

const onSave = vi.fn();
const onClose = vi.fn();
/** Holds the draft, as the list does. */
function Holder({ now }: { now: TicketCard }) {
  const [draft, setDraft] = useState<TitleDraft>({ text: now.title, previous: now.title });
  return createElement(TitleInput, { ticket: now, draft, onDraft: (next) => (next ? setDraft(next) : onClose()), onSave });
}
let box: any;
let root: Root;
const ticket = (title: string) => ({ id: "t1", key: "FERN", number: 1, title }) as TicketCard;
const draw = (title: string) => flushSync(() => root.render(createElement(Holder, { now: ticket(title) })));
const input = () => drawn(box).find(({ tag }) => tag === "INPUT")!.props;
const type = (value: string) => flushSync(() => input().onChange({ target: { value } }));
const press = (key: string, repeat = false) => input().onKeyDown({ key, repeat, nativeEvent: {}, preventDefault() {} });
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

beforeEach(() => {
  vi.resetAllMocks();
  box = document.createElement("div");
  root = createRoot(box);
  draw("Old");
});

it("saves over the title that was there when typing began, not one read meanwhile", async () => {
  onSave.mockResolvedValue({ ok: true });
  type("Mine");
  draw("Theirs");
  press("Enter");
  await settle();
  expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ id: "t1" }), "Mine", "Old");
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("replaces someone else's title only when Enter is pressed again", async () => {
  onSave.mockResolvedValueOnce({ ok: false, latest: "Theirs" }).mockResolvedValueOnce({ ok: true });
  type("Mine");
  press("Enter");
  await settle();
  input().onBlur();
  press("Enter", true); // still held down
  await settle();
  expect([onSave.mock.calls.length, onClose.mock.calls.length, input().value]).toEqual([1, 0, "Mine"]);
  press("Enter");
  await settle();
  expect(onSave).toHaveBeenLastCalledWith(expect.anything(), "Mine", "Theirs");
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("takes no typing while it is saving, and does again when that failed", async () => {
  let answer!: (reply: { ok: false }) => void;
  onSave.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
  type("Mine");
  press("Enter");
  await settle();
  expect(input().readOnly).toBe(true);
  press("Escape");
  expect(onClose).not.toHaveBeenCalled();
  answer({ ok: false });
  await settle();
  expect([input().readOnly, input().value, onClose.mock.calls.length]).toEqual([false, "Mine", 0]);
});
