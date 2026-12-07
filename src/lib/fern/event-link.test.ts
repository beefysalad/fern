import { describe, expect, it } from "vitest";
import { parseEventUrl } from "./event-link";

describe("parseEventUrl", () => {
  it.each([null, undefined, "", "   "])("treats %j as no link", (v) => {
    expect(parseEventUrl(v)).toBeNull();
  });

  it("trims and keeps an https link", () => {
    expect(parseEventUrl("  https://meet.google.com/abc-defg-hij ")).toBe("https://meet.google.com/abc-defg-hij");
    expect(parseEventUrl("http://zoom.us/j/123?pwd=x")).toBe("http://zoom.us/j/123?pwd=x");
  });

  it("adds https:// when the scheme was left off", () => {
    expect(parseEventUrl("meet.google.com/abc")).toBe("https://meet.google.com/abc");
  });

  it.each(["javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,<b>x</b>", "ftp://files.example.com/x", "file:///etc/passwd", "https://", "http://exa mple.com"])("rejects %s", (v) => {
    expect(() => parseEventUrl(v)).toThrow();
  });

  it("rejects a link over 2000 characters and allows exactly 2000", () => {
    expect(() => parseEventUrl("https://a.co/" + "x".repeat(2000))).toThrow();
    expect(parseEventUrl("https://a.co/" + "x".repeat(1987))).toHaveLength(2000);
  });
});
