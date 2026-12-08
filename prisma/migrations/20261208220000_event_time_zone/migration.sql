-- AlterTable
ALTER TABLE "Event" ADD COLUMN     "timeZone" TEXT;

-- Bring existing Google connections up to date on their next sync, as a reconnect would:
-- a full import fills in the zone of repeating events imported before this column existed, re-reads events the old
-- import could not represent (a series whose weekday differed between its zone and the viewer's was stored read-only),
-- and picks up events that the first import left out because they were then more than a year ahead.
-- Clearing the etag of every imported event makes that import rewrite them even though Google did not change them;
-- an event edited in Fern since its last sync is still left alone (the later edit wins and is pushed).
UPDATE "CalendarConnection" SET "syncToken" = NULL;
UPDATE "Event" SET "externalEtag" = NULL WHERE "connectionId" IS NOT NULL AND "externalId" IS NOT NULL;
