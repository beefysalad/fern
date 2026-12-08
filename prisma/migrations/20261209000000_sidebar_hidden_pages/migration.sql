-- AlterTable
ALTER TABLE "Preference" ADD COLUMN     "hiddenPages" TEXT[] DEFAULT ARRAY[]::TEXT[];
