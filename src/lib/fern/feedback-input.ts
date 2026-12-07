import { z } from "zod";

export const RATING_LABELS = ["Not useful", "Barely useful", "Okay", "Pretty useful", "Love it"] as const;
export const MESSAGE_MAX = 2000;

const optional = (max: number) => z.string().trim().max(max).transform((v) => v || undefined).optional();

export const feedbackSchema = z.object({
  rating: z.number().int().min(1).max(5),
  message: optional(MESSAGE_MAX),
  name: optional(60),
  email: z.string().trim().max(254).transform((v) => v || undefined).pipe(z.email().optional()).optional(),
  showPublic: z.boolean().default(false),
  /** A hidden field real people never fill in. Bots do. */
  website: z.string().max(200).optional(),
}).strict();
export type FeedbackInput = z.input<typeof feedbackSchema>;

/** "Maya Santos" becomes "Maya". Nothing becomes "Someone". */
export function firstName(name: string | null | undefined): string {
  return name?.trim().split(/\s+/)[0]?.slice(0, 30) || "Someone";
}
