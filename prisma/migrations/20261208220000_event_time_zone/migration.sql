-- AlterTable
ALTER TABLE "Event" ADD COLUMN     "timeZone" TEXT;

-- Bring existing Google connections up to date on their next sync, as a reconnect would:
-- a full import fills in the zone of repeating events imported before this column existed, and picks up events
-- that the first import left out because they were then more than a year ahead.
-- Clearing the etag of imported series makes that import rewrite them even though Google did not change them.
UPDATE "CalendarConnection" SET "syncToken" = NULL;
UPDATE "Event" SET "externalEtag" = NULL WHERE "connectionId" IS NOT NULL AND "repeat" <> 'NONE' AND "readOnly" = false;
