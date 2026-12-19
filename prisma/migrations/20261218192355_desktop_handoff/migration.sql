-- CreateTable
CREATE TABLE "desktop_auth_code" (
    "id" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "challenge" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "desktop_auth_code_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "desktop_calendar_intent" (
    "id" TEXT NOT NULL,
    "intentHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "desktop_calendar_intent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "desktop_auth_code_codeHash_key" ON "desktop_auth_code"("codeHash");

-- CreateIndex
CREATE INDEX "desktop_auth_code_expiresAt_idx" ON "desktop_auth_code"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "desktop_calendar_intent_intentHash_key" ON "desktop_calendar_intent"("intentHash");

-- CreateIndex
CREATE INDEX "desktop_calendar_intent_expiresAt_idx" ON "desktop_calendar_intent"("expiresAt");

-- AddForeignKey
ALTER TABLE "desktop_auth_code" ADD CONSTRAINT "desktop_auth_code_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "desktop_calendar_intent" ADD CONSTRAINT "desktop_calendar_intent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
