-- AlterTable
ALTER TABLE "Preference" ADD COLUMN     "accent" TEXT NOT NULL DEFAULT 'violet',
ADD COLUMN     "avatar" TEXT NOT NULL DEFAULT 'leaf',
ADD COLUMN     "comingFrom" TEXT,
ADD COLUMN     "onboardedAt" TIMESTAMPTZ(3),
ADD COLUMN     "useFor" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- Existing users already know their way around: skip first-run onboarding for them.
UPDATE "Preference" SET "onboardedAt" = now() WHERE "onboardedAt" IS NULL;
