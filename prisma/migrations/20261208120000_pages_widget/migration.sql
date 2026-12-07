-- The Today layout widget "inbox" became "pages". Rewrite saved layouts and the default.
UPDATE "Preference" SET "widgetOrder" = array_replace("widgetOrder", 'inbox', 'pages');
ALTER TABLE "Preference" ALTER COLUMN "widgetOrder" SET DEFAULT ARRAY['focus', 'schedule', 'pages', 'reminders', 'habits', 'money']::TEXT[];
