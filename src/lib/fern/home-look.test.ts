import { expect, it } from "vitest";
import { cleanLook, sameLook, USUAL_LOOK } from "./home-look";

it("is the usual look for anyone who never chose one, or when what is stored makes no sense", () => {
  for (const bad of [{}, null, undefined, "x", 3, [], { hair: 4 }]) expect(cleanLook(bad)).toEqual(USUAL_LOOK);
});
it("keeps the choices that are offered and drops the rest", () => {
  expect(cleanLook({ hair: "bob", topColor: "neon", extra: 1 })).toEqual({ ...USUAL_LOOK, hair: "bob" });
});
it("compares looks by what was chosen", () => {
  expect(sameLook(USUAL_LOOK, cleanLook({}))).toBe(true);
  expect(sameLook(USUAL_LOOK, { ...USUAL_LOOK, skin: "tan" })).toBe(false);
});
