-- CreateEnum
CREATE TYPE "HabitSchedule" AS ENUM ('DAILY', 'WEEKDAYS', 'DAYS', 'WEEKLY');

-- CreateEnum
CREATE TYPE "HabitLogStatus" AS ENUM ('DONE', 'SKIPPED');

-- AlterTable
ALTER TABLE "Habit" ADD COLUMN     "color" TEXT NOT NULL DEFAULT '#7a2fc2',
ADD COLUMN     "days" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
ADD COLUMN     "icon" TEXT NOT NULL DEFAULT 'flame',
ADD COLUMN     "schedule" "HabitSchedule" NOT NULL DEFAULT 'DAILY',
ADD COLUMN     "step" INTEGER,
ADD COLUMN     "target" INTEGER,
ADD COLUMN     "timeMinutes" INTEGER,
ADD COLUMN     "unit" TEXT,
ADD COLUMN     "weeklyTarget" INTEGER;

-- AlterTable
ALTER TABLE "HabitLog" ADD COLUMN     "amount" INTEGER,
ADD COLUMN     "status" "HabitLogStatus" NOT NULL DEFAULT 'DONE';

-- Database-level guards, matching prisma/checks.sql
ALTER TABLE "Habit" ADD CONSTRAINT "Habit_weeklyTarget_range_check"
  CHECK ("weeklyTarget" IS NULL OR "weeklyTarget" BETWEEN 1 AND 7);
ALTER TABLE "Habit" ADD CONSTRAINT "Habit_target_positive_check"
  CHECK ("target" IS NULL OR "target" > 0);
ALTER TABLE "Habit" ADD CONSTRAINT "Habit_step_positive_check"
  CHECK ("step" IS NULL OR "step" > 0);
ALTER TABLE "Habit" ADD CONSTRAINT "Habit_timeMinutes_range_check"
  CHECK ("timeMinutes" IS NULL OR "timeMinutes" BETWEEN 0 AND 1439);
ALTER TABLE "Habit" ADD CONSTRAINT "Habit_color_hex_check"
  CHECK ("color" ~ '^#[0-9A-Fa-f]{6}$');
ALTER TABLE "HabitLog" ADD CONSTRAINT "HabitLog_amount_positive_check"
  CHECK ("amount" IS NULL OR "amount" > 0);
