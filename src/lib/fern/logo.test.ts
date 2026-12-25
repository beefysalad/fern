import { describe, expect, it } from "vitest";
import { imageKind, logoUrl } from "./logo";

const start = (...parts: (string | number[])[]) => new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));

describe("imageKind", () => {
  it("knows an image by its first bytes", () => {
    expect(imageKind(start([0x89], "PNG\r\n", [0x1a], "\n", "rest"))).toBe("png");
    expect(imageKind(start([0xff, 0xd8, 0xff, 0xe0], "rest"))).toBe("jpg");
    expect(imageKind(start("RIFF", [1, 2, 3, 4], "WEBPVP8 "))).toBe("webp");
  });
  it.each([["nothing", ""], ["text", "hello there, not a picture"], ["SVG", "<svg xmlns='http://www.w3.org/2000/svg'/>"], ["GIF", "GIF89a........"], ["a sound file", "RIFF1234WAVEfmt "], ["a cut PNG", "PNG"]])("refuses %s", (_name, text) => {
    expect(imageKind(start(text))).toBeNull();
  });
});

it("gives a logo's address", () => {
  expect(logoUrl({ id: "p1", logo: "a.png" })).toBe("/api/projects/p1/logo/a.png");
});
