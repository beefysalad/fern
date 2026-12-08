-- CreateEnum
CREATE TYPE "SleepSource" AS ENUM ('GUESS_CONFIRMED', 'EDITED', 'MANUAL');

-- CreateEnum
CREATE TYPE "SleepSignalKind" AS ENUM ('BED_TAP', 'ACTIVE');

-- AlterTable
ALTER TABLE "Preference" ADD COLUMN     "sleepNeedMinutes" INTEGER NOT NULL DEFAULT 480,
ADD COLUMN     "sleepReminder" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "wakeMinutes" INTEGER NOT NULL DEFAULT 420;

-- CreateTable
CREATE TABLE "SleepNight" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "wakeOn" DATE NOT NULL,
    "asleepAt" TIMESTAMPTZ(3) NOT NULL,
    "awakeAt" TIMESTAMPTZ(3) NOT NULL,
    "source" "SleepSource" NOT NULL DEFAULT 'GUESS_CONFIRMED',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "SleepNight_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SleepSignal" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "SleepSignalKind" NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "SleepSignal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SleepNight_userId_wakeOn_key" ON "SleepNight"("userId", "wakeOn");

-- CreateIndex
CREATE INDEX "SleepSignal_userId_kind_at_idx" ON "SleepSignal"("userId", "kind", "at");

-- AddForeignKey
ALTER TABLE "SleepNight" ADD CONSTRAINT "SleepNight_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SleepSignal" ADD CONSTRAINT "SleepSignal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Raw CHECK constraints (not expressible in Prisma schema)
ALTER TABLE "SleepNight" ADD CONSTRAINT "SleepNight_order" CHECK ("awakeAt" > "asleepAt");
ALTER TABLE "SleepNight" ADD CONSTRAINT "SleepNight_length" CHECK ("awakeAt" - "asleepAt" <= interval '16 hours');
ALTER TABLE "Preference" ADD CONSTRAINT "Preference_sleepNeed" CHECK ("sleepNeedMinutes" BETWEEN 240 AND 720);
ALTER TABLE "Preference" ADD CONSTRAINT "Preference_wake" CHECK ("wakeMinutes" BETWEEN 0 AND 1439);
