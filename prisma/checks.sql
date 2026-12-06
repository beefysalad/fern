ALTER TABLE "Task" ADD CONSTRAINT "Task_dueTime_range_check"
  CHECK ("dueTime" IS NULL OR "dueTime" BETWEEN 0 AND 1439);
ALTER TABLE "Task" ADD CONSTRAINT "Task_dueTime_requires_dueDate_check"
  CHECK ("dueTime" IS NULL OR "dueDate" IS NOT NULL);
ALTER TABLE "Event" ADD CONSTRAINT "Event_startsAt_before_endsAt_check"
  CHECK ("startsAt" < "endsAt");
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_amountCents_positive_check"
  CHECK ("amountCents" > 0);
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_amountCents_positive_check"
  CHECK ("amountCents" > 0);
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_amountCents_positive_check"
  CHECK ("amountCents" > 0);
ALTER TABLE "Preference" ADD CONSTRAINT "Preference_monthlyBudgetCents_nonnegative_check"
  CHECK ("monthlyBudgetCents" >= 0);
ALTER TABLE "List" ADD CONSTRAINT "List_color_hex_check"
  CHECK ("color" ~ '^#[0-9A-Fa-f]{6}$');
ALTER TABLE "Task" ADD CONSTRAINT "Task_status_matches_doneAt_check"
  CHECK (("status" = 'DONE') = ("doneAt" IS NOT NULL));
