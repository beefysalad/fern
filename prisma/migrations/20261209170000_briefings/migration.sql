-- CreateTable
CREATE TABLE "Briefing" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "slot" TEXT NOT NULL,
    "forDate" DATE NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "sections" JSONB NOT NULL,
    "sources" TEXT[],
    "dismissedAt" TIMESTAMPTZ(3),
    "taskedItems" TEXT[],
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Briefing_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Briefing_userId_forDate_idx" ON "Briefing"("userId", "forDate");

-- CreateIndex
CREATE UNIQUE INDEX "Briefing_userId_slot_key" ON "Briefing"("userId", "slot");

-- AddForeignKey
ALTER TABLE "Briefing" ADD CONSTRAINT "Briefing_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Briefing" ADD CONSTRAINT "Briefing_kind_check"
  CHECK ("kind" IN ('DAILY', 'WEEKLY', 'CUSTOM'));
ALTER TABLE "Briefing" ADD CONSTRAINT "Briefing_title_length_check"
  CHECK (char_length("title") BETWEEN 1 AND 120);
