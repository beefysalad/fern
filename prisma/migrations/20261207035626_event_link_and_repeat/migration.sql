-- CreateEnum
CREATE TYPE "Recurrence" AS ENUM ('NONE', 'DAILY', 'WEEKDAYS', 'WEEKLY', 'MONTHLY');

-- AlterTable
ALTER TABLE "Event" ADD COLUMN     "repeat" "Recurrence" NOT NULL DEFAULT 'NONE',
ADD COLUMN     "repeatUntil" DATE,
ADD COLUMN     "url" TEXT;
