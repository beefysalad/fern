// Makes a picked image small in the browser. Drawing it anew also leaves behind what a photo hides, such as where it was taken.
import { LOGO } from "./logo";

export type SmallImage = { blob: Blob; /** To show it before it is saved. */ url: string };

/** Where an image goes in a square: whole, centered, and as large as fits. */
export function fitInside(width: number, height: number, side: number): { x: number; y: number; w: number; h: number } {
  const scale = side / Math.max(width, height);
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  return { x: Math.round((side - w) / 2), y: Math.round((side - h) / 2), w, h };
}

/** Rejects when the browser cannot read the image. */
export async function shrinkImage(file: File): Promise<SmallImage> {
  // Turns a phone photo upright by itself.
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = LOGO.side;
    const pen = canvas.getContext("2d");
    if (!pen) throw new Error("No canvas");
    pen.imageSmoothingQuality = "high";
    const { x, y, w, h } = fitInside(image.width, image.height, LOGO.side);
    pen.drawImage(image, x, y, w, h);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("No image");
    return { blob, url: canvas.toDataURL("image/png") };
  } finally {
    image.close();
  }
}
