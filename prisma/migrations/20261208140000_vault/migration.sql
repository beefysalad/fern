-- CreateEnum
CREATE TYPE "VaultKind" AS ENUM ('MOVIE', 'SERIES', 'VIDEO', 'ARTICLE');

-- CreateTable
CREATE TABLE "VaultItem" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "VaultKind" NOT NULL,
    "title" TEXT NOT NULL,
    "url" TEXT,
    "urlKey" TEXT,
    "sourceHost" TEXT,
    "tmdbId" INTEGER,
    "year" INTEGER,
    "lengthMins" INTEGER,
    "posterPath" TEXT,
    "imageUrl" TEXT,
    "doneAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "VaultItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VaultUsage" (
    "userId" TEXT NOT NULL,
    "bucket" TEXT NOT NULL,
    "windowStart" TIMESTAMPTZ(3) NOT NULL,
    "count" INTEGER NOT NULL,

    CONSTRAINT "VaultUsage_pkey" PRIMARY KEY ("userId","bucket","windowStart")
);

-- CreateIndex
CREATE INDEX "VaultItem_userId_doneAt_createdAt_idx" ON "VaultItem"("userId", "doneAt", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "VaultItem_userId_kind_tmdbId_key" ON "VaultItem"("userId", "kind", "tmdbId");

-- CreateIndex
CREATE UNIQUE INDEX "VaultItem_userId_urlKey_key" ON "VaultItem"("userId", "urlKey");

-- AddForeignKey
ALTER TABLE "VaultItem" ADD CONSTRAINT "VaultItem_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VaultUsage" ADD CONSTRAINT "VaultUsage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "VaultItem" ADD CONSTRAINT "VaultItem_lengthMins_range_check"
  CHECK ("lengthMins" IS NULL OR "lengthMins" BETWEEN 1 AND 1440);
ALTER TABLE "VaultItem" ADD CONSTRAINT "VaultItem_title_length_check"
  CHECK (char_length("title") BETWEEN 1 AND 200);
