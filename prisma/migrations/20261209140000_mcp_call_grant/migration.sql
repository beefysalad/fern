-- An MCP call is made either with a fern_ API token or through an OAuth grant (the provider's consent row for one
-- user and one client). Exactly one of the two is set.
ALTER TABLE "McpCall" ALTER COLUMN "tokenId" DROP NOT NULL;

-- No foreign key to "oauthConsent": revoking a grant deletes its consent row, while the call history is kept until the
-- 30 day prune like every other row. (ON DELETE SET NULL would break the CHECK below; CASCADE would drop the history.)
ALTER TABLE "McpCall" ADD COLUMN "oauthGrantId" TEXT;

ALTER TABLE "McpCall" ADD CONSTRAINT "McpCall_one_owner" CHECK (("tokenId" IS NULL) <> ("oauthGrantId" IS NULL));

CREATE INDEX "McpCall_oauthGrantId_at_idx" ON "McpCall"("oauthGrantId", "at");
