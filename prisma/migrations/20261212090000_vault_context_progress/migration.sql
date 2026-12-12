-- AlterTable
ALTER TABLE "VaultItem" ADD COLUMN     "note" TEXT,
ADD COLUMN     "favorite" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "startedAt" TIMESTAMPTZ(3),
ADD COLUMN     "season" INTEGER,
ADD COLUMN     "episode" INTEGER;
