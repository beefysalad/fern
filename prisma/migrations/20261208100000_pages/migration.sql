-- CreateTable
CREATE TABLE "Page" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "parentId" TEXT,
    "title" TEXT NOT NULL DEFAULT '',
    "doc" JSONB NOT NULL DEFAULT '[]',
    "plainText" TEXT NOT NULL DEFAULT '',
    "position" INTEGER NOT NULL DEFAULT 0,
    "pinnedToday" BOOLEAN NOT NULL DEFAULT false,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "lastSaveId" TEXT,
    "deletedAt" TIMESTAMPTZ(3),
    "trashRootId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Page_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Page_userId_parentId_position_idx" ON "Page"("userId", "parentId", "position");

-- CreateIndex
CREATE INDEX "Page_userId_deletedAt_idx" ON "Page"("userId", "deletedAt");

-- CreateIndex
CREATE INDEX "Page_userId_pinnedToday_idx" ON "Page"("userId", "pinnedToday");

-- AddForeignKey
ALTER TABLE "Page" ADD CONSTRAINT "Page_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Page" ADD CONSTRAINT "Page_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Page"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Page" ADD CONSTRAINT "Page_title_length_check"
  CHECK (char_length("title") <= 200);
ALTER TABLE "Page" ADD CONSTRAINT "Page_position_nonnegative_check"
  CHECK ("position" >= 0);
ALTER TABLE "Page" ADD CONSTRAINT "Page_revision_positive_check"
  CHECK ("revision" >= 1);
ALTER TABLE "Page" ADD CONSTRAINT "Page_trash_fields_together_check"
  CHECK (("deletedAt" IS NULL) = ("trashRootId" IS NULL));
