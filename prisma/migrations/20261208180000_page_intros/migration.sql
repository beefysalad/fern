-- AlterTable
ALTER TABLE "Preference" ADD COLUMN     "introsSeen" TEXT[] DEFAULT ARRAY[]::TEXT[];
