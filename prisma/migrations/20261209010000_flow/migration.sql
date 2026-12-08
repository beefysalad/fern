-- CreateEnum
CREATE TYPE "FlowSource" AS ENUM ('TIMER', 'MANUAL');

-- AlterTable
ALTER TABLE "Preference" ADD COLUMN     "flowBreakMinutes" INTEGER NOT NULL DEFAULT 5,
ADD COLUMN     "flowDailyGoal" INTEGER NOT NULL DEFAULT 4,
ADD COLUMN     "flowFocusMinutes" INTEGER NOT NULL DEFAULT 25;

-- CreateTable
CREATE TABLE "FlowSession" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "label" TEXT,
    "taskId" TEXT,
    "listId" TEXT,
    "eventId" TEXT,
    "focusMinutes" INTEGER NOT NULL,
    "breakMinutes" INTEGER NOT NULL,
    "startedAt" TIMESTAMPTZ(3) NOT NULL,
    "pausedAt" TIMESTAMPTZ(3),
    "pausedMs" INTEGER NOT NULL DEFAULT 0,
    "endedAt" TIMESTAMPTZ(3),
    "minutes" INTEGER,
    "breakEndsAt" TIMESTAMPTZ(3),
    "source" "FlowSource" NOT NULL DEFAULT 'TIMER',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FlowSession_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FlowSession_userId_startedAt_idx" ON "FlowSession"("userId", "startedAt");

-- CreateIndex
CREATE INDEX "FlowSession_taskId_idx" ON "FlowSession"("taskId");

-- CreateIndex
CREATE INDEX "FlowSession_listId_idx" ON "FlowSession"("listId");

-- CreateIndex
CREATE INDEX "FlowSession_eventId_idx" ON "FlowSession"("eventId");

-- AddForeignKey
ALTER TABLE "FlowSession" ADD CONSTRAINT "FlowSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FlowSession" ADD CONSTRAINT "FlowSession_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FlowSession" ADD CONSTRAINT "FlowSession_listId_fkey" FOREIGN KEY ("listId") REFERENCES "List"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FlowSession" ADD CONSTRAINT "FlowSession_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Raw CHECK constraints and the one-open-session index (not expressible in Prisma schema)
ALTER TABLE "FlowSession" ADD CONSTRAINT "FlowSession_focus" CHECK ("focusMinutes" BETWEEN 1 AND 180);
ALTER TABLE "FlowSession" ADD CONSTRAINT "FlowSession_break" CHECK ("breakMinutes" BETWEEN 0 AND 60);
ALTER TABLE "FlowSession" ADD CONSTRAINT "FlowSession_paused" CHECK ("pausedMs" >= 0);
ALTER TABLE "FlowSession" ADD CONSTRAINT "FlowSession_order" CHECK ("endedAt" IS NULL OR "endedAt" >= "startedAt");
ALTER TABLE "FlowSession" ADD CONSTRAINT "FlowSession_minutes" CHECK ("minutes" IS NULL OR "minutes" BETWEEN 1 AND 180);
CREATE UNIQUE INDEX "FlowSession_one_open" ON "FlowSession"("userId") WHERE "endedAt" IS NULL;
ALTER TABLE "Preference" ADD CONSTRAINT "Preference_flowFocus" CHECK ("flowFocusMinutes" BETWEEN 1 AND 180);
ALTER TABLE "Preference" ADD CONSTRAINT "Preference_flowBreak" CHECK ("flowBreakMinutes" BETWEEN 0 AND 60);
ALTER TABLE "Preference" ADD CONSTRAINT "Preference_flowGoal" CHECK ("flowDailyGoal" BETWEEN 1 AND 12);
