-- CreateTable
CREATE TABLE "CalendarDeletion" (
    "id" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmedAt" TIMESTAMPTZ(3),

    CONSTRAINT "CalendarDeletion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CalendarDeletion_connectionId_externalId_key" ON "CalendarDeletion"("connectionId", "externalId");

-- AddForeignKey
ALTER TABLE "CalendarDeletion" ADD CONSTRAINT "CalendarDeletion_connectionId_fkey" FOREIGN KEY ("connectionId") REFERENCES "CalendarConnection"("id") ON DELETE CASCADE ON UPDATE CASCADE;
