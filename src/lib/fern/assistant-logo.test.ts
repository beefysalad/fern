import { describe, expect, it } from "vitest";
import { assistantLogo } from "./assistant-logo";

describe("assistantLogo", () => {
  it("matches Claude names", () => {
    for (const n of ["Claude", "claude", "  Claude Code  ", "Claude Code (fern)", "CLAUDE CODE (Fern)"]) {
      expect(assistantLogo(n)).toEqual({ src: "/brand/claude.svg", full: false });
    }
  });
  it("matches Codex only as a whole name", () => {
    expect(assistantLogo(" Codex ")).toEqual({ src: "/brand/codex.png", full: true });
  });
  it("gives nothing for anything else", () => {
    for (const n of ["Claude Code Helper", "My Codex", "Not Claude", "Claude Code (x) evil", "Claude Code ()", "Codex CLI", ""]) {
      expect(assistantLogo(n)).toBeNull();
    }
  });
});
