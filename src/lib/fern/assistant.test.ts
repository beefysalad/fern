import { describe, expect, it } from "vitest";
import { ASSISTANTS, parseAssistant } from "./assistant";

describe("assistant", () => {
  it("lists Claude Code then Codex", () => {
    expect(ASSISTANTS).toEqual([{ id: "claude", label: "Claude Code" }, { id: "codex", label: "Codex" }]);
  });
  it("parses known ids and falls back to claude", () => {
    expect(parseAssistant("codex")).toBe("codex");
    expect(parseAssistant("claude")).toBe("claude");
    for (const v of [null, undefined, "", "Codex", 3, {}]) expect(parseAssistant(v)).toBe("claude");
  });
});
