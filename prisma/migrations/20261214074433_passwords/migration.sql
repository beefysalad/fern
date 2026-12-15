-- CreateTable
CREATE TABLE "PasswordVault" (
    "userId" TEXT NOT NULL,
    "vaultId" TEXT NOT NULL,
    "formatVersion" INTEGER NOT NULL,
    "keyEpoch" INTEGER NOT NULL,
    "revision" INTEGER NOT NULL,
    "iterations" INTEGER NOT NULL,
    "masterSalt" TEXT NOT NULL,
    "recoverySalt" TEXT NOT NULL,
    "masterIv" TEXT NOT NULL,
    "masterData" TEXT NOT NULL,
    "recoveryIv" TEXT NOT NULL,
    "recoveryData" TEXT NOT NULL,
    "proofHash" TEXT NOT NULL,
    "lastRekeyId" TEXT,
    "resetGrantHash" TEXT,
    "resetGrantRevision" INTEGER,
    "resetGrantExpiresAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PasswordVault_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "PasswordItem" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "keyEpoch" INTEGER NOT NULL,
    "revision" INTEGER NOT NULL,
    "iv" TEXT NOT NULL,
    "ciphertext" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PasswordItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PasswordItem_userId_idx" ON "PasswordItem"("userId");

-- AddForeignKey
ALTER TABLE "PasswordVault" ADD CONSTRAINT "PasswordVault_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PasswordItem" ADD CONSTRAINT "PasswordItem_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PasswordItem" ADD CONSTRAINT "PasswordItem_ciphertext_length_check"
  CHECK (char_length("ciphertext") <= 1400);
