-- One account row per outside identity. Better Auth looks sign-ins up by (providerId, accountId) and fails when
-- two rows match, so a duplicate could only ever lock someone out. If this index cannot be created, duplicates
-- already exist: find them with
--   SELECT "providerId", "accountId", count(*) FROM "account" GROUP BY 1, 2 HAVING count(*) > 1;
-- and resolve them by hand before deploying again (they belong to real people, so nothing is deleted here).

-- CreateIndex
CREATE UNIQUE INDEX "account_providerId_accountId_key" ON "account"("providerId", "accountId");
