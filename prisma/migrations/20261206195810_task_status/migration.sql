-- CreateEnum
CREATE TYPE "TaskStatus" AS ENUM ('NOT_STARTED', 'IN_PROGRESS', 'DONE');

-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "status" "TaskStatus" NOT NULL DEFAULT 'NOT_STARTED';

-- Existing finished tasks become Done.
UPDATE "Task" SET "status" = 'DONE' WHERE "doneAt" IS NOT NULL;

-- A task is Done exactly when it has a completion time.
ALTER TABLE "Task" ADD CONSTRAINT "Task_status_matches_doneAt_check"
  CHECK (("status" = 'DONE') = ("doneAt" IS NOT NULL));

CREATE INDEX "Task_userId_status_idx" ON "Task"("userId", "status");
