/** Puts the character together from its parts, in the colors the person chose. */
import { CLOTHES_COLORS, HAIR_COLORS, sameLook, USUAL_LOOK, type HomeLook, type Tint } from "@/lib/fern/home-look";

/** The parts in parts.png, seven to a row, each a full sheet of poses. */
const PARTS = [
  "flat-light", "flat-fair", "flat-tan", "flat-dark", "bust-light", "bust-fair", "bust-tan", "bust-dark", "under-flat", "under-bust", "eyes", "closed",
  "jeans", "shorts", "skirt", "long_skirt", "tshirt", "long_sleeved_shirt", "turtleneck", "tank_top", "open_shirt", "blazer", "bomber", "vest", "long_coat", "sneakers",
  "mop", "short", "spiky", "parted", "side_swept", "slicked_back", "bowl_cut", "bob", "shoulder_length", "long", "long_bangs", "long_waves", "high_ponytail", "low_ponytail",
  "glasses", "shades", "paper",
] as const;
type Part = (typeof PARTS)[number];
type Layer = { part: Part; tint?: Tint };
const W = 128, H = 96, ACROSS = 7;

/** What to draw, from the skin out. Asleep, the eyes are closed and the jacket and glasses are off. */
export function layersOf(look: HomeLook, asleep = false): Layer[] {
  const hair: Layer[] = look.hair === "none" ? [] : [{ part: look.hair, tint: HAIR_COLORS[look.hairColor] }];
  const top: Layer = { part: look.top, tint: CLOTHES_COLORS[look.topColor] };
  const skin: Layer = { part: `${look.body}-${look.skin}` };
  if (asleep) return [skin, { part: "closed" }, top, ...hair];
  return [
    skin, { part: `under-${look.body}` }, { part: "eyes" }, { part: look.pants, tint: CLOTHES_COLORS[look.pantsColor] }, top,
    ...(look.jacket === "none" ? [] : [{ part: look.jacket, tint: CLOTHES_COLORS[look.jacketColor] }]),
    { part: "sneakers" }, ...hair, ...(look.glasses === "none" ? [] : [{ part: look.glasses }]), { part: "paper" },
  ];
}

/** Colors a drawing in place, keeping its light and shadow. */
export function tintPixels(px: Uint8ClampedArray, { h, s, b }: Tint): void {
  for (let i = 0; i < px.length; i += 4) {
    if (!px[i + 3]) continue;
    const l = Math.max(0, Math.min(1, (0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]) / 255 + b / 200));
    const reach = (s / 100) * Math.min(l, 1 - l);
    for (const [n, at] of [[0, 0], [8, 1], [4, 2]]) {
      const k = (n + h / 30) % 12;
      px[i + at] = 255 * (l - reach * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
    }
  }
}

const load = (src: string) => new Promise<HTMLImageElement>((done, fail) => {
  const image = new Image();
  image.onload = () => done(image);
  image.onerror = () => fail(new Error(`Could not load ${src}`));
  image.src = src;
});
let parts: Promise<HTMLImageElement> | null = null;
const sheetOfParts = () => (parts ??= load("/art/virtual-home/parts.png").catch((e) => { parts = null; throw e; }));

/** The character's sheet of poses. The usual look has its own small file, so the parts load only for someone who changed it. */
export async function dress(look: HomeLook): Promise<HTMLImageElement | HTMLCanvasElement> {
  if (sameLook(look, USUAL_LOOK)) return load("/art/virtual-home/you.png");
  const from = await sheetOfParts();
  const canvas = (w: number) => { const c = document.createElement("canvas"); [c.width, c.height] = [w, H]; return c; };
  const paint = (layers: Layer[]) => {
    const whole = canvas(W), c = whole.getContext("2d")!;
    for (const { part, tint } of layers) {
      const one = canvas(W), p = one.getContext("2d", { willReadFrequently: true })!, at = PARTS.indexOf(part);
      p.drawImage(from, (at % ACROSS) * W, Math.floor(at / ACROSS) * H, W, H, 0, 0, W, H);
      if (tint) {
        const image = p.getImageData(0, 0, W, H);
        tintPixels(image.data, tint);
        p.putImageData(image, 0, 0);
      }
      c.drawImage(one, 0, 0);
    }
    return whole;
  };
  // One more column than the parts have: the head on the pillow.
  const sheet = canvas(W + 16), c = sheet.getContext("2d")!;
  c.drawImage(paint(layersOf(look)), 0, 0);
  c.drawImage(paint(layersOf(look, true)), 0, 0, 16, 20, W, 0, 16, 20);
  return sheet;
}
