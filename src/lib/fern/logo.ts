// Project logos: the limits and checks the browser and the server share.
export const LOGO = { side: 256, pickBytes: 10 * 1024 * 1024, sendBytes: 512 * 1024, types: ["image/png", "image/jpeg", "image/webp"] };
export const NOT_AN_IMAGE = "Choose a PNG, JPG or WebP image.";

export type ImageKind = "png" | "jpg" | "webp";
export const IMAGE_TYPE: Record<ImageKind, string> = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" };

/** What a file really is, by its first bytes. Its name and the type it came with can say anything. */
export function imageKind(bytes: Uint8Array): ImageKind | null {
  const has = (at: number, ...expected: number[]) => expected.every((byte, i) => bytes[at + i] === byte);
  if (has(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "png";
  if (has(0, 0xff, 0xd8, 0xff)) return "jpg";
  if (has(0, 0x52, 0x49, 0x46, 0x46) && has(8, 0x57, 0x45, 0x42, 0x50)) return "webp";
  return null;
}

export const logoUrl = (project: { id: string; logo: string }) => `/api/projects/${project.id}/logo/${project.logo}`;

/** What is wrong with a file someone picked, before anything reads it; null when nothing is. */
export function pickProblem({ type, size }: { type: string; size: number }): string | null {
  if (!LOGO.types.includes(type)) return NOT_AN_IMAGE;
  return size > LOGO.pickBytes ? "That image is over 10 MB. Choose a smaller one." : null;
}
