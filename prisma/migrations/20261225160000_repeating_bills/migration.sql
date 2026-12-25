-- CreateEnum
CREATE TYPE "BillRepeat" AS ENUM ('NONE', 'MONTHLY', 'YEARLY');

-- AlterTable
ALTER TABLE "Bill" ADD COLUMN     "amountVaries" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "anchorDay" INTEGER,
ADD COLUMN     "previousId" TEXT,
ADD COLUMN     "removedAt" TIMESTAMPTZ(3),
ADD COLUMN     "repeat" "BillRepeat" NOT NULL DEFAULT 'NONE';

-- AlterTable
ALTER TABLE "Subscription" ADD COLUMN     "removedAt" TIMESTAMPTZ(3);

-- CreateIndex
CREATE UNIQUE INDEX "Bill_previousId_key" ON "Bill"("previousId");

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_previousId_fkey" FOREIGN KEY ("previousId") REFERENCES "Bill"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Database-level guards, matching prisma/checks.sql
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_anchorDay_range_check"
  CHECK ("anchorDay" IS NULL OR "anchorDay" BETWEEN 1 AND 31);
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_repeat_needs_anchorDay_check"
  CHECK ("repeat" = 'NONE' OR "anchorDay" IS NOT NULL);
