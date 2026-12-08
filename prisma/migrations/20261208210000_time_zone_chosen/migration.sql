-- AlterTable
ALTER TABLE "Preference" ADD COLUMN     "timeZoneChosen" BOOLEAN NOT NULL DEFAULT false;

-- Existing accounts still on UTC: the browser's zone was already offered on every visit, so UTC by now is a choice
-- (or the browser's own zone). Keep it; only accounts created from here on start out unchosen.
UPDATE "Preference" SET "timeZoneChosen" = true WHERE "timeZone" = 'UTC';
