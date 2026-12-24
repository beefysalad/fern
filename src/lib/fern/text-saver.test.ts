import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pagesNeedingPerson, saveOpenPages, trackOpenPage, untrackOpenPage } from "./open-pages";
import { openText, TextSaver, type TextSaveReply, type TextStatus } from "./text-saver";
import { mergeTicks } from "./ticket-markdown";

type Reply = TextSaveReply<number>;
type Save = (text: string, base: number) => Promise<Reply>;

const accept: Save = async (_text, base) => ({ ok: true, base: base + 1 });
const newer = (text: string, base: number): Reply => ({ ok: false, latest: { text, base } });

function setup(save: Save, options: { text?: string; merge?: typeof mergeTicks } = {}) {
  const statuses: TextStatus[] = [];
  const texts: string[] = [];
  const send = vi.fn(save);
  const saver = new TextSaver<number>({ base: 1, text: "start", ...options, save: send, onStatus: (s) => statuses.push(s), onText: (t) => texts.push(t) });
  return { saver, statuses, texts, send };
}

/** A save that waits until the test answers it. */
function held() {
  const answers: { reply: (r: Reply) => void; fail: () => void }[] = [];
  const save: Save = () => new Promise((resolve, reject) => { answers.push({ reply: resolve, fail: () => reject(new Error("offline")) }); });
  return { save, answers };
}

const after = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("TextSaver", () => {
  it("saves once, 800 ms after the last of five keystrokes", async () => {
    const { saver, send, statuses } = setup(accept);
    for (const text of ["h", "he", "hel", "hell", "hello"]) { saver.edit(text); await after(500); }
    expect(send).not.toHaveBeenCalled();
    expect(saver.hasUnsaved).toBe(true);
    await after(300);
    expect(send.mock.calls).toEqual([["hello", 1]]);
    expect(statuses).toEqual(["saving", "saved"]);
    expect(saver).toMatchObject({ hasUnsaved: false, needsPerson: false, latest: null });
  });

  it("runs one save at a time, and sends what was typed meanwhile on top of the new base", async () => {
    const { save, answers } = held();
    const { saver, send, statuses } = setup(save);
    saver.edit("one");
    await after(800);
    saver.edit("two");
    await after(800);
    saver.edit("three");
    expect(send).toHaveBeenCalledTimes(1);
    answers[0].reply({ ok: true, base: 7 });
    await after(0);
    expect(send.mock.calls).toEqual([["one", 1], ["three", 7]]);
    expect(statuses).not.toContain("saved"); // never reported while something newer waits
    answers[1].reply({ ok: true, base: 8 });
    await after(5000);
    expect(send).toHaveBeenCalledTimes(2);
    expect(statuses.at(-1)).toBe("saved");
  });

  it("retries the same text after 2, 5, 15 and then every 30 seconds, and counts from 2 again after a success", async () => {
    let online = false;
    const { saver, send, statuses } = setup(async (_t, base) => { if (!online) throw new Error("offline"); return { ok: true, base: base + 1 }; });
    saver.edit("mine");
    await after(800);
    expect(statuses).toEqual(["saving", "retrying"]);
    let calls = 1;
    for (const wait of [2000, 5000, 15_000, 30_000, 30_000]) {
      await after(wait - 1);
      expect(send).toHaveBeenCalledTimes(calls);
      await after(1);
      expect(send).toHaveBeenCalledTimes(++calls);
      expect(send).toHaveBeenLastCalledWith("mine", 1);
    }
    expect(saver).toMatchObject({ hasUnsaved: true, needsPerson: false });
    online = true;
    await after(30_000);
    expect(statuses.at(-1)).toBe("saved");
    online = false;
    saver.edit("again");
    await after(800);
    online = true;
    await after(2000);
    expect(send).toHaveBeenLastCalledWith("again", 2);
    expect(saver.hasUnsaved).toBe(false);
  });

  it("sends the text whose save failed first, then what was typed while offline", async () => {
    const { save, answers } = held();
    const { saver, send } = setup(save);
    saver.edit("first");
    await after(800);
    answers[0].fail();
    await after(0);
    saver.edit("second");
    await after(800);
    answers[1].reply({ ok: true, base: 2 });
    await after(0);
    expect(send.mock.calls).toEqual([["first", 1], ["first", 1], ["second", 2]]);
  });

  it("merges ticks made elsewhere into what is being typed, and never reports a conflict", async () => {
    const { save, answers } = held();
    const { saver, send, statuses, texts } = setup(save, { text: "- [ ] a\n", merge: mergeTicks });
    saver.edit("- [ ] a\nmore");
    await after(800);
    saver.edit("- [ ] a\nmore text"); // typed while the save was out: the merge must keep it
    answers[0].reply(newer("- [x] a\n", 5));
    await after(0);
    expect(texts).toEqual(["- [x] a\nmore text"]);
    expect(send).toHaveBeenLastCalledWith("- [x] a\nmore text", 5);
    // The next tick is judged against the text of the first merge, not the one the page opened with.
    answers[1].reply(newer("- [ ] a\n", 6));
    await after(0);
    expect(send).toHaveBeenLastCalledWith("- [ ] a\nmore text", 6);
    answers[2].reply({ ok: true, base: 7 });
    await after(0);
    expect(statuses).not.toContain("conflict");
    expect(statuses.at(-1)).toBe("saved");
    expect(saver.hasUnsaved).toBe(false);
  });

  it("merges against the text it last saved", async () => {
    const { save, answers } = held();
    const { saver, send, statuses } = setup(save, { text: "", merge: mergeTicks });
    saver.edit("- [ ] a\n");
    await after(800);
    answers[0].reply({ ok: true, base: 2 });
    await after(0);
    saver.edit("- [ ] a\nb");
    await after(800);
    answers[1].reply(newer("- [x] a\n", 3));
    await after(0);
    expect(send).toHaveBeenLastCalledWith("- [x] a\nb", 3);
    expect(statuses).not.toContain("conflict");
  });

  it("does not ask about a newer text that is the same as mine", async () => {
    const { save, answers } = held();
    const { saver, statuses, texts } = setup(save);
    saver.edit("on");
    await after(800);
    saver.edit("one");
    answers[0].reply(newer("one", 4));
    await after(0);
    answers[1]?.reply({ ok: true, base: 4 });
    await after(0);
    expect(statuses).not.toContain("conflict");
    expect(texts).toEqual([]);
    expect(saver.hasUnsaved).toBe(false);
  });

  it("stops at a real conflict, keeps what is typed after it, and saves mine over the newest base", async () => {
    let reply: Save = async () => newer("theirs", 5);
    const { saver, send, statuses, texts } = setup((t, b) => reply(t, b), { merge: () => null });
    saver.edit("mine");
    await after(800);
    expect(statuses.at(-1)).toBe("conflict");
    expect(saver).toMatchObject({ hasUnsaved: true, needsPerson: true, latest: "theirs" });
    saver.edit("mine and more");
    await saver.flush();
    await after(60_000);
    expect(send).toHaveBeenCalledTimes(1);
    expect(statuses.at(-1)).toBe("conflict");
    expect(texts).toEqual([]);

    reply = accept;
    saver.resolve("mine");
    await after(0);
    expect(send).toHaveBeenLastCalledWith("mine and more", 5);
    expect(statuses.at(-1)).toBe("saved");
    expect(saver).toMatchObject({ hasUnsaved: false, needsPerson: false, latest: null });
  });

  it("asks again when the text changed once more before mine was saved", async () => {
    let n = 5;
    const { saver, statuses } = setup(async () => newer(`theirs ${n}`, n++));
    saver.edit("mine");
    await after(800);
    saver.resolve("mine");
    await after(0);
    expect(statuses.at(-1)).toBe("conflict");
    expect(saver.latest).toBe("theirs 6");
  });

  it("can be resolved from inside the status callback", async () => {
    const saves: [string, number][] = [];
    const saver: TextSaver<number> = new TextSaver<number>({
      base: 1, text: "", onStatus: (s) => { if (s === "conflict") saver.resolve("mine"); },
      save: async (text, base) => { saves.push([text, base]); return base === 1 ? newer("theirs", 2) : { ok: true, base: 3 }; },
    });
    saver.edit("mine");
    await after(800);
    expect(saves).toEqual([["mine", 1], ["mine", 2]]);
    expect(saver.hasUnsaved).toBe(false);
  });

  it("taking the newer text drops mine, shows it, and later edits build on it", async () => {
    let reply: Save = async () => newer("theirs", 5);
    const { saver, send, statuses, texts } = setup((t, b) => reply(t, b));
    saver.edit("mine");
    await after(800);
    saver.resolve("latest");
    expect(texts).toEqual(["theirs"]);
    expect(statuses.at(-1)).toBe("saved");
    expect(saver).toMatchObject({ hasUnsaved: false, needsPerson: false, latest: null });
    reply = accept;
    saver.edit("theirs too");
    await after(800);
    expect(send.mock.calls.slice(1)).toEqual([["theirs too", 5]]);
  });

  it.each(["invalid", "missing"] as const)("keeps %s text unsaved without retrying it, and the next edit replaces it", async (rejected) => {
    const { saver, send, statuses } = setup(async (text, base) => (text === "bad" ? { ok: false, rejected } : { ok: true, base: base + 1 }));
    saver.edit("bad");
    await after(800);
    await saver.flush(); // a blur must not turn "not saved" into "saved"
    await after(60_000);
    expect(send).toHaveBeenCalledTimes(1);
    expect(statuses.at(-1)).toBe(rejected);
    expect(saver).toMatchObject({ hasUnsaved: true, needsPerson: true });
    saver.edit("good");
    expect(saver.needsPerson).toBe(false);
    await after(800);
    expect(send).toHaveBeenLastCalledWith("good", 1);
    expect(statuses.at(-1)).toBe("saved");
    expect(saver.hasUnsaved).toBe(false);
  });

  it("sends a correction typed while the refused text was still out", async () => {
    const { save, answers } = held();
    const { saver, send, statuses } = setup(save);
    saver.edit("");
    await after(800);
    saver.edit("title");
    answers[0].reply({ ok: false, rejected: "invalid" });
    await after(0);
    expect(send).toHaveBeenLastCalledWith("title", 1);
    expect(statuses).not.toContain("invalid");
  });

  it("flush saves at once, and waits for a save already running and what was typed since", async () => {
    const { save, answers } = held();
    const { saver, send } = setup(save);
    saver.edit("a");
    void saver.flush();
    expect(send).toHaveBeenCalledTimes(1);
    saver.edit("b");
    let finished = false;
    void saver.flush().then(() => { finished = true; });
    answers[0].reply({ ok: true, base: 2 });
    await after(0);
    expect(finished).toBe(false);
    answers[1].reply({ ok: true, base: 3 });
    await after(0);
    expect(finished).toBe(true);
    await after(5000);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("dispose stops the timers and says nothing more", async () => {
    const { save, answers } = held();
    const { saver, send, statuses } = setup(save);
    saver.edit("a");
    await after(800);
    saver.edit("b");
    saver.dispose();
    answers[0].reply({ ok: true, base: 2 });
    await after(60_000);
    expect(send).toHaveBeenCalledTimes(1);
    expect(statuses).toEqual(["saving"]);
  });
});

describe("handing text over to a new editor", () => {
  it.each([
    ["waiting", async () => ({ ok: true, base: 2 }) as Reply, false, null],
    ["failed", async () => { throw new Error("offline"); }, true, "mine"],
    ["refused", async () => ({ ok: false, rejected: "invalid" }) as Reply, true, null],
    ["in conflict", async () => newer("theirs", 5), true, null],
  ])("gives up %s text with the base it was typed over", async (_name, save, flush, sent) => {
    const { saver, send } = setup(save);
    saver.edit("mine");
    if (flush) await saver.flush();
    const calls = send.mock.calls.length;
    expect(saver.handOver()).toEqual({ text: "mine", base: 1, stored: "start", sent });
    expect(saver).toMatchObject({ hasUnsaved: false, needsPerson: false, unsaved: null, latest: null });
    await after(60_000);
    expect(send).toHaveBeenCalledTimes(calls);
  });

  it("has nothing to give once saved", async () => {
    const { saver } = setup(accept);
    saver.edit("mine");
    await saver.flush();
    expect(saver.base).toBe(2);
    expect(saver.handOver()).toBeNull();
  });

  it("the new editor saves that text by itself, and knows its own earlier save when the server has it", async () => {
    const send = vi.fn(async (_t: string, base: number): Promise<Reply> => (base === 1 ? newer("one", 2) : { ok: true, base: 3 }));
    const statuses: TextStatus[] = [];
    const saver = new TextSaver<number>({ base: 1, text: "start", unsaved: { text: "one two", sent: " one " }, save: send, onStatus: (s) => statuses.push(s) });
    expect(saver.hasUnsaved).toBe(true);
    await after(800);
    expect(send.mock.calls).toEqual([["one two", 1], ["one two", 2]]);
    expect(statuses.at(-1)).toBe("saved");
    expect(statuses).not.toContain("conflict");
  });
});

describe("openText", () => {
  it("lets sign-out save the text, and tells it which text only the person can settle", async () => {
    const fine = setup(accept).saver;
    const stuck = setup(async () => newer("theirs", 2)).saver;
    const failing = setup(async () => { throw new Error("offline"); }).saver;
    const pages = [openText(() => "Fine", fine), openText(() => "Stuck", stuck), openText(() => "Failing", failing)];
    pages.forEach((page) => trackOpenPage("ticket:1", page));
    [fine, stuck, failing].forEach((saver) => saver.edit("typed"));
    expect(await saveOpenPages()).toEqual(["Failing"]);
    expect(pagesNeedingPerson()).toEqual(["Stuck"]);
    expect(fine.hasUnsaved).toBe(false);
    pages.forEach((page) => untrackOpenPage("ticket:1", page));
    [fine, stuck, failing].forEach((saver) => saver.dispose());
  });
});
