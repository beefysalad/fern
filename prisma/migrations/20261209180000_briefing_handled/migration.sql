-- AlterTable
ALTER TABLE "Briefing" ADD COLUMN "handledItems" TEXT[] DEFAULT ARRAY[]::TEXT[];
