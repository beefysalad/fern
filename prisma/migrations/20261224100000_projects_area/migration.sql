-- The Projects permission. The two updates only let Fern's resource and apps that already had every scope ask for it;
-- no grant or token is changed, so nothing can reach projects until the owner approves it.
ALTER TABLE "ApiToken" DROP CONSTRAINT "ApiToken_areas";
ALTER TABLE "ApiToken" ADD CONSTRAINT "ApiToken_areas" CHECK ("areas" <@ ARRAY['sleep','money','vault','pages','projects']::text[]);
UPDATE "oauthResource" SET "allowedScopes" = array_append("allowedScopes", 'area:projects')
  WHERE 'area:pages' = ANY("allowedScopes") AND NOT ('area:projects' = ANY("allowedScopes"));
UPDATE "oauthClient" SET "scopes" = array_append("scopes", 'area:projects')
  WHERE "scopes" @> ARRAY['mcp:read','mcp:write','area:sleep','area:money','area:vault','area:pages']::text[] AND NOT ('area:projects' = ANY("scopes"));
