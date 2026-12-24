-- CreateEnum
CREATE TYPE "TicketStatus" AS ENUM ('BACKLOG', 'NEXT', 'DOING', 'DONE');

-- CreateEnum
CREATE TYPE "TicketType" AS ENUM ('BUG', 'FEATURE', 'IDEA', 'CHORE');

-- CreateEnum
CREATE TYPE "TicketPriority" AS ENUM ('HIGH', 'MEDIUM', 'LOW');

-- CreateEnum
CREATE TYPE "TicketSize" AS ENUM ('SMALL', 'MEDIUM', 'LARGE');

-- CreateEnum
CREATE TYPE "TicketActor" AS ENUM ('OWNER', 'ASSISTANT');

-- CreateTable
CREATE TABLE "Project" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL,
    "description" TEXT,
    "repoUrl" TEXT,
    "parkedAt" TIMESTAMPTZ(3),
    "nextNumber" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Project_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Ticket" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "status" "TicketStatus" NOT NULL DEFAULT 'BACKLOG',
    "type" "TicketType" NOT NULL DEFAULT 'IDEA',
    "priority" "TicketPriority",
    "leftOff" TEXT NOT NULL DEFAULT '',
    "position" INTEGER NOT NULL,
    "showOnToday" BOOLEAN NOT NULL DEFAULT false,
    "doneAt" TIMESTAMPTZ(3),
    "revision" INTEGER NOT NULL DEFAULT 1,
    "deletedAt" TIMESTAMPTZ(3),
    "prUrl" TEXT,
    "branch" TEXT,
    "dueDate" DATE,
    "size" "TicketSize",
    "labels" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "blockedById" TEXT,
    "shipsIn" TEXT,
    "environment" TEXT,
    "pageId" TEXT,
    "linkUrl" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Ticket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TicketActivity" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "actor" "TicketActor" NOT NULL,
    "actorName" TEXT,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TicketActivity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Project_userId_key_key" ON "Project"("userId", "key");

-- CreateIndex
CREATE INDEX "Ticket_projectId_status_position_idx" ON "Ticket"("projectId", "status", "position");

-- CreateIndex
CREATE INDEX "Ticket_userId_status_dueDate_idx" ON "Ticket"("userId", "status", "dueDate");

-- CreateIndex
CREATE INDEX "Ticket_blockedById_idx" ON "Ticket"("blockedById");

-- CreateIndex
CREATE INDEX "Ticket_pageId_idx" ON "Ticket"("pageId");

-- CreateIndex
CREATE UNIQUE INDEX "Ticket_projectId_number_key" ON "Ticket"("projectId", "number");

-- CreateIndex
CREATE INDEX "TicketActivity_ticketId_createdAt_idx" ON "TicketActivity"("ticketId", "createdAt");

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_blockedById_fkey" FOREIGN KEY ("blockedById") REFERENCES "Ticket"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "Page"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketActivity" ADD CONSTRAINT "TicketActivity_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "Ticket"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Limits a single row can express. Per-label length and same-project rules are checked in server code.
ALTER TABLE "Project" ADD CONSTRAINT "Project_key_check"
  CHECK ("key" ~ '^[A-Z]{2,5}$' AND "key" <> 'NEW');
ALTER TABLE "Project" ADD CONSTRAINT "Project_name_check"
  CHECK (char_length("name") BETWEEN 1 AND 40);
ALTER TABLE "Project" ADD CONSTRAINT "Project_description_check"
  CHECK (char_length("description") <= 500);
ALTER TABLE "Project" ADD CONSTRAINT "Project_nextNumber_check"
  CHECK ("nextNumber" >= 1);
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_title_check"
  CHECK (char_length("title") BETWEEN 1 AND 200);
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_description_check"
  CHECK (char_length("description") <= 20000);
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_leftOff_check"
  CHECK (char_length("leftOff") <= 500);
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_branch_check"
  CHECK (char_length("branch") <= 200);
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_shipsIn_check"
  CHECK (char_length("shipsIn") <= 40);
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_environment_check"
  CHECK (char_length("environment") <= 120);
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_labels_check"
  CHECK (cardinality("labels") <= 10);
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_revision_check"
  CHECK ("revision" >= 1);
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_done_check"
  CHECK (("status" = 'DONE') = ("doneAt" IS NOT NULL));
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_blocked_check"
  CHECK ("blockedById" <> "id");
ALTER TABLE "TicketActivity" ADD CONSTRAINT "TicketActivity_text_check"
  CHECK (char_length("text") <= 1000);
