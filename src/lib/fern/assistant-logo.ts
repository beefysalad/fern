export type AssistantLogo = { src: string; /** True when the image has its own background and fills the whole tile. */ full: boolean };

/**
 * A logo for the two assistants Fern knows. App names are self-declared by whoever registers the app, so a logo is only a
 * display hint: never identity and never permission. Whole-name match, trimmed and case-insensitive; the real Claude Code
 * registers as "Claude Code (fern)", where the bracket is the server name.
 */
export function assistantLogo(name: string): AssistantLogo | null {
  const n = name.trim().toLowerCase();
  if (n === "claude" || /^claude code(?: \([^()]+\))?$/.test(n)) return { src: "/brand/claude.svg", full: false };
  if (n === "codex") return { src: "/brand/codex.png", full: true };
  return null;
}
