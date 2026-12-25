-- On its own, because Postgres cannot use a new enum value in the transaction that adds it.
ALTER TYPE "TicketType" ADD VALUE 'EPIC';
ALTER TYPE "TicketPriority" ADD VALUE 'URGENT' BEFORE 'HIGH';

-- CreateEnum
CREATE TYPE "TicketLinkKind" AS ENUM ('BLOCKS', 'RELATES');

-- CreateEnum
CREATE TYPE "TicketActivityKind" AS ENUM ('HISTORY', 'NOTE');
