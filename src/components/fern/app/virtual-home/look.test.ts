import { expect, it } from "vitest";
import { USUAL_LOOK } from "@/lib/fern/home-look";
import { layersOf, tintPixels } from "./look";

const parts = (...of: Parameters<typeof layersOf>) => layersOf(...of).map((l) => l.part);

it("dresses from the skin out", () => {
  expect(parts(USUAL_LOOK)).toEqual(["flat-light", "under-flat", "eyes", "jeans", "tshirt", "open_shirt", "sneakers", "mop", "paper"]);
  expect(parts({ ...USUAL_LOOK, body: "bust", skin: "dark", jacket: "none", hair: "none", glasses: "shades" })).toEqual(["bust-dark", "under-bust", "eyes", "jeans", "tshirt", "sneakers", "shades", "paper"]);
});
it("sleeps with closed eyes, without a jacket or glasses", () => {
  expect(parts({ ...USUAL_LOOK, glasses: "glasses" }, true)).toEqual(["flat-light", "closed", "tshirt", "mop"]);
});
it("colors a drawing by its light, and leaves what is empty", () => {
  const px = new Uint8ClampedArray([128, 128, 128, 255, 0, 0, 0, 0, 255, 255, 255, 255]);
  tintPixels(px, { h: 0, s: 100, b: 0 });
  expect([...px]).toEqual([255, 1, 1, 255, 0, 0, 0, 0, 255, 255, 255, 255]);
  tintPixels(px, { h: 120, s: 0, b: -200 });
  expect([...px.slice(8)]).toEqual([0, 0, 0, 255]);
});
