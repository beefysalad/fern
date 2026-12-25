import { afterEach, expect, it, vi } from "vitest";
import { pickProblem } from "./logo";
import { fitInside, shrinkImage } from "./shrink-image";

afterEach(() => vi.unstubAllGlobals());

it.each([
  [512, 256, { x: 0, y: 64, w: 256, h: 128 }],
  [256, 512, { x: 64, y: 0, w: 128, h: 256 }],
  [64, 64, { x: 0, y: 0, w: 256, h: 256 }],
  [4000, 1, { x: 0, y: 128, w: 256, h: 1 }],
])("fits %i by %i whole and centered", (width, height, expected) => {
  expect(fitInside(width, height, 256)).toEqual(expected);
});

it("refuses other files and images over 10 MB before reading them", () => {
  expect(pickProblem({ type: "image/webp", size: 10 * 1024 * 1024 })).toBeNull();
  for (const type of ["image/svg+xml", "image/heic", "text/plain", ""]) expect(pickProblem({ type, size: 10 })).toBe("Choose a PNG, JPG or WebP image.");
  expect(pickProblem({ type: "image/png", size: 10 * 1024 * 1024 + 1 })).toBe("That image is over 10 MB. Choose a smaller one.");
});

it("draws the image into a 256 pixel PNG and lets go of the original", async () => {
  const image = { width: 512, height: 256, close: vi.fn() };
  const drawImage = vi.fn();
  const canvas = { width: 0, height: 0, getContext: () => ({ drawImage }), toBlob: vi.fn((done: (blob: Blob) => void) => done(new Blob(["png"], { type: "image/png" }))), toDataURL: () => "data:image/png;base64,x" };
  vi.stubGlobal("createImageBitmap", vi.fn(async () => image));
  vi.stubGlobal("document", { createElement: () => canvas });
  const made = await shrinkImage(new File(["x"], "x.jpg", { type: "image/jpeg" }));
  expect(made).toMatchObject({ url: "data:image/png;base64,x" });
  expect(made.blob.type).toBe("image/png");
  expect([canvas.width, canvas.height]).toEqual([256, 256]);
  expect(drawImage).toHaveBeenCalledWith(image, 0, 64, 256, 128);
  expect(canvas.toBlob).toHaveBeenCalledWith(expect.any(Function), "image/png");
  expect(image.close).toHaveBeenCalled();
});

it("fails when the image cannot be read", async () => {
  vi.stubGlobal("createImageBitmap", vi.fn(async () => { throw new Error("broken"); }));
  await expect(shrinkImage(new File(["x"], "x.png"))).rejects.toThrow();
});
