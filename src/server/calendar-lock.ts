import "server-only";
import type { Prisma } from "@/generated/prisma/client";

/**
 * Serializes work on one linked event (one connection, one outside id) until the transaction ends. Deleting the event
 * in Fern and a sync importing it take this same lock, so an import always sees a delete that happened before it.
 */
export async function lockLinkedEvent(tx: Prisma.TransactionClient, connectionId: string, externalId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`calendar-event:${connectionId}:${externalId}`}))`;
}
