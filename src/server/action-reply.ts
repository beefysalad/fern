import "server-only";
import { z } from "zod";
import { RefusedError } from "@/lib/fern/refused";
import { TICKET_LIMITS } from "@/lib/fern/tickets";
import { ProjectNotFoundError } from "./ticket-order";
import { TicketNotFoundError } from "./tickets";

export type Rejected = { ok: false; rejected: "invalid" | "missing"; message?: string };

/** Anyone signed in can call an action with anything, so keys and numbers are checked before they reach a query. */
export const keySchema = z.string({ error: "That is not a project" }).regex(TICKET_LIMITS.key, "That is not a project");
const NOT_A_TICKET = "That is not a ticket";
export const refSchema = z.object({
  key: z.string({ error: NOT_A_TICKET }).regex(TICKET_LIMITS.key, NOT_A_TICKET),
  number: z.int({ error: NOT_A_TICKET }).positive(NOT_A_TICKET).max(2147483647, NOT_A_TICKET),
}, { error: NOT_A_TICKET });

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
