-- AlterTable
ALTER TABLE "Ticket" ADD COLUMN "color" TEXT,
ADD COLUMN "issueUrl" TEXT,
ADD COLUMN "parentId" TEXT,
ADD COLUMN "startDate" DATE,
ADD COLUMN "wontDo" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "TicketActivity" ADD COLUMN "editedAt" TIMESTAMPTZ(3),
ADD COLUMN "kind" "TicketActivityKind" NOT NULL DEFAULT 'HISTORY';

-- CreateTable
CREATE TABLE "TicketLink" (
    "id" TEXT NOT NULL,
    "fromId" TEXT NOT NULL,
    "toId" TEXT NOT NULL,
    "kind" "TicketLinkKind" NOT NULL,

    CONSTRAINT "TicketLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TicketLink_fromId_toId_kind_key" ON "TicketLink"("fromId", "toId", "kind");

-- CreateIndex
CREATE INDEX "TicketLink_toId_idx" ON "TicketLink"("toId");

-- CreateIndex
CREATE INDEX "Ticket_parentId_idx" ON "Ticket"("parentId");

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Ticket"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketLink" ADD CONSTRAINT "TicketLink_fromId_fkey" FOREIGN KEY ("fromId") REFERENCES "Ticket"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TicketLink" ADD CONSTRAINT "TicketLink_toId_fkey" FOREIGN KEY ("toId") REFERENCES "Ticket"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Limits a single row can express. Levels, loops and same-project rules are checked in server code.
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_wontDo_check"
  CHECK (NOT "wontDo" OR "status" = 'DONE');
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_color_check"
  CHECK ("color" IS NULL OR "type" = 'EPIC');
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_dates_check"
  CHECK ("startDate" <= "dueDate");
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_parent_check"
  CHECK ("parentId" <> "id");
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_issueUrl_check"
  CHECK (char_length("issueUrl") <= 2000);
ALTER TABLE "TicketLink" ADD CONSTRAINT "TicketLink_self_check"
  CHECK ("fromId" <> "toId");
ALTER TABLE "TicketActivity" DROP CONSTRAINT "TicketActivity_text_check";
ALTER TABLE "TicketActivity" ADD CONSTRAINT "TicketActivity_text_check"
  CHECK (char_length("text") <= 10000);

-- What tickets already hold, moved to the new fields. A link to one comment stays where it is, so nothing is cut off.
-- data:start
INSERT INTO "TicketLink" ("id", "fromId", "toId", "kind")
  SELECT gen_random_uuid()::text, "blockedById", "id", 'BLOCKS' FROM "Ticket" WHERE "blockedById" IS NOT NULL;
UPDATE "Ticket" SET "issueUrl" = rtrim("linkUrl", '/'), "linkUrl" = NULL
  WHERE "linkUrl" ~ '^https://github\.com/[^/?#]+/[^/?#]+/issues/[1-9][0-9]*/?$';
UPDATE "TicketActivity" SET "kind" = 'NOTE'
  WHERE "text" NOT IN ('Created', 'Moved to Backlog', 'Moved to Next', 'Moved to Doing', 'Moved to Done');
-- data:end
