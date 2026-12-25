/** How your character looks in Virtual Home: what there is to choose, and cleaning what is stored. */
import { z } from "zod";

/** A hue, a strength, and how much lighter or darker than the drawing. */
export type Tint = { h: number; s: number; b: number };
const tints = <K extends string>(all: Record<K, [name: string, h: number, s: number, b: number]>) =>
  Object.fromEntries(Object.entries<[string, number, number, number]>(all).map(([k, [name, h, s, b]]) => [k, { name, h, s, b }])) as Record<K, Tint & { name: string }>;

export const HAIR_COLORS = tints({
  black: ["Black", 250, 8, -85], brown: ["Brown", 24, 35, -45], chestnut: ["Chestnut", 16, 50, -30], ginger: ["Ginger", 16, 65, -8], blonde: ["Blonde", 42, 62, 18],
  gray: ["Gray", 30, 8, -20], white: ["White", 40, 12, 55], blue: ["Blue", 230, 60, 5], pink: ["Pink", 332, 55, 20],
});
export const CLOTHES_COLORS = tints({
  black: ["Black", 250, 8, -80], gray: ["Gray", 230, 8, -10], white: ["White", 40, 15, 65], red: ["Red", 2, 58, -12], orange: ["Orange", 25, 68, 4], yellow: ["Yellow", 45, 68, 14],
  green: ["Green", 150, 40, -10], teal: ["Teal", 182, 45, -10], blue: ["Blue", 215, 40, -25], violet: ["Violet", 270, 42, -15], pink: ["Pink", 335, 50, 15], brown: ["Brown", 28, 35, -45],
});
export const SKINS = { fair: ["Fair", "#fcd9c8"], light: ["Light", "#f3b48d"], tan: ["Tan", "#d08058"], dark: ["Dark", "#6b4837"] } as const;

/** The styles, in the order the arrows go through them. */
export const STYLES = {
  body: { flat: "One", bust: "Two" },
  hair: {
    mop: "Mop", short: "Short", spiky: "Spiky", parted: "Parted", side_swept: "Side-swept", slicked_back: "Slicked back", bowl_cut: "Bowl cut", bob: "Bob", shoulder_length: "Shoulder length",
    long: "Long", long_bangs: "Long with bangs", long_waves: "Long waves", high_ponytail: "High ponytail", low_ponytail: "Low ponytail", none: "None",
  },
  top: { tshirt: "T-shirt", long_sleeved_shirt: "Long sleeves", turtleneck: "Turtleneck", tank_top: "Tank top" },
  jacket: { open_shirt: "Open shirt", blazer: "Blazer", bomber: "Bomber", vest: "Vest", long_coat: "Long coat", none: "None" },
  pants: { jeans: "Jeans", shorts: "Shorts", skirt: "Skirt", long_skirt: "Long skirt" },
  glasses: { none: "None", glasses: "Glasses", shades: "Sunglasses" },
  /** Not worn, but chosen and saved in the same place. */
  pet: { cat: "Cat", dog: "Dog", none: "None" },
} as const;

const one = <T extends string>(options: Record<T, unknown>, usual: NoInfer<T>) => z.enum(Object.keys(options) as [T, ...T[]]).catch(usual);
const lookSchema = z.object({
  body: one(STYLES.body, "flat"),
  skin: one(SKINS, "light"),
  hair: one(STYLES.hair, "mop"),
  hairColor: one(HAIR_COLORS, "brown"),
  top: one(STYLES.top, "tshirt"),
  topColor: one(CLOTHES_COLORS, "green"),
  jacket: one(STYLES.jacket, "open_shirt"),
  jacketColor: one(CLOTHES_COLORS, "violet"),
  pants: one(STYLES.pants, "jeans"),
  pantsColor: one(CLOTHES_COLORS, "blue"),
  glasses: one(STYLES.glasses, "none"),
  pet: one(STYLES.pet, "cat"),
});
export type HomeLook = z.infer<typeof lookSchema>;
export type PetKind = Exclude<HomeLook["pet"], "none">;

/** Any stored value as a look: whatever is missing or no longer offered becomes the usual choice. */
export const cleanLook = (value: unknown): HomeLook => lookSchema.parse(value && typeof value === "object" && !Array.isArray(value) ? value : {});
export const USUAL_LOOK = cleanLook({});
/** A look drawn by chance. The pet stays. */
export function anyLook(pet: HomeLook["pet"], random: () => number = Math.random): HomeLook {
  const any = (options: object) => { const all = Object.keys(options); return all[Math.floor(random() * all.length)]; };
  return cleanLook({
    body: any(STYLES.body), skin: any(SKINS), hair: any(STYLES.hair), hairColor: any(HAIR_COLORS), top: any(STYLES.top), topColor: any(CLOTHES_COLORS),
    jacket: any(STYLES.jacket), jacketColor: any(CLOTHES_COLORS), pants: any(STYLES.pants), pantsColor: any(CLOTHES_COLORS), glasses: any(STYLES.glasses), pet,
  });
}
export const sameLook = (a: HomeLook, b: HomeLook): boolean => (Object.keys(USUAL_LOOK) as (keyof HomeLook)[]).every((k) => a[k] === b[k]);
