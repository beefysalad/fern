import { describe, expect, it } from "vitest";
import { isSaveShortcut } from "./save-shortcut";

const key = (over: Partial<Parameters<typeof isSaveShortcut>[0]>) => ({ key: "s", ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...over });

describe("isSaveShortcut", () => {
  it("matches Ctrl+S and Cmd+S, in either case", () => {
    expect(isSaveShortcut(key({ ctrlKey: true }))).toBe(true);
    expect(isSaveShortcut(key({ metaKey: true }))).toBe(true);
    expect(isSaveShortcut(key({ metaKey: true, key: "S" }))).toBe(true);
  });
  it("ignores a bare S, other keys, and shortcuts with Shift or Alt", () => {
    expect(isSaveShortcut(key({}))).toBe(false);
    expect(isSaveShortcut(key({ ctrlKey: true, key: "a" }))).toBe(false);
    expect(isSaveShortcut(key({ ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(isSaveShortcut(key({ metaKey: true, altKey: true }))).toBe(false);
  });
});
