import "server-only";
import { z } from "zod";
import { RefusedError } from "@/lib/fern/refused";
import { TICKET_LIMITS } from "@/lib/fern/tickets";
import { ProjectNotFoundError } from "./ticket-order";
import { TicketNotFoundError } from "./tickets";

export type Rejected = { ok: false; rejected: "invalid" | "missing"; message?: string };

/** Anyone signed in can call an action with anything, so keys and numbers are checked before they reach a query. */
const NOT_A_PROJECT = "That is not a project";
export const keySchema = z.string({ error: NOT_A_PROJECT }).regex(TICKET_LIMITS.key, NOT_A_PROJECT);
const NOT_A_TICKET = "That is not a ticket";
export const refSchema = z.object({
  key: z.string({ error: NOT_A_TICKET }).regex(TICKET_LIMITS.key, NOT_A_TICKET),
  number: z.int({ error: NOT_A_TICKET }).positive(NOT_A_TICKET).max(2147483647, NOT_A_TICKET),
}, { error: NOT_A_TICKET });

/** What a write names. The code alone is not enough: a deleted project's code can be used again. */
const idSchema = (error: string) => z.string({ error }).regex(/^[\w-]{1,100}$/, error);
export const exactTicketSchema = refSchema.extend({ id: idSchema(NOT_A_TICKET) });
export const exactProjectSchema = z.object({ key: keySchema, id: idSchema(NOT_A_PROJECT) }, { error: NOT_A_PROJECT });

/** Runs an action's work. What the person can act on comes back as a result; anything unexpected is rethrown, and Next hides its text. */
export async function answer<T>(work: () => Promise<T>): Promise<T | Rejected> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof ProjectNotFoundError || error instanceof TicketNotFoundError) return { ok: false, rejected: "missing" };
    if (error instanceof z.ZodError) return { ok: false, rejected: "invalid", message: error.issues[0].message };
    if (error instanceof RefusedError) return { ok: false, rejected: "invalid", message: error.message };
    throw error;
  }
}
