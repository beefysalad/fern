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
ALTER TABLE "Habit" ADD CONSTRAINT "Habit_weeklyTarget_range_check"
  CHECK ("weeklyTarget" IS NULL OR "weeklyTarget" BETWEEN 1 AND 7);
ALTER TABLE "Habit" ADD CONSTRAINT "Habit_target_positive_check"
  CHECK ("target" IS NULL OR "target" > 0);
ALTER TABLE "Habit" ADD CONSTRAINT "Habit_step_positive_check"
  CHECK ("step" IS NULL OR "step" > 0);
ALTER TABLE "Habit" ADD CONSTRAINT "Habit_timeMinutes_range_check"
  CHECK ("timeMinutes" IS NULL OR "timeMinutes" BETWEEN 0 AND 1439);
ALTER TABLE "Habit" ADD CONSTRAINT "Habit_color_hex_check"
  CHECK ("color" ~ '^#[0-9A-Fa-f]{6}$');
ALTER TABLE "HabitLog" ADD CONSTRAINT "HabitLog_amount_positive_check"
  CHECK ("amount" IS NULL OR "amount" > 0);
ALTER TABLE "Reminder" ADD CONSTRAINT "Reminder_one_target_check"
  CHECK (num_nonnulls("taskId", "eventId", "billId", "subscriptionId", "habitId") = 1);
ALTER TABLE "Reminder" ADD CONSTRAINT "Reminder_leadMinutes_range_check"
  CHECK ("leadMinutes" BETWEEN 0 AND 20160);
ALTER TABLE "Reminder" ADD CONSTRAINT "Reminder_atMinutes_range_check"
  CHECK ("atMinutes" IS NULL OR "atMinutes" BETWEEN 0 AND 1439);
ALTER TABLE "Feedback" ADD CONSTRAINT "Feedback_rating_range_check"
  CHECK ("rating" BETWEEN 1 AND 5);
ALTER TABLE "Page" ADD CONSTRAINT "Page_title_length_check"
  CHECK (char_length("title") <= 200);
ALTER TABLE "Page" ADD CONSTRAINT "Page_position_nonnegative_check"
  CHECK ("position" >= 0);
ALTER TABLE "Page" ADD CONSTRAINT "Page_revision_positive_check"
  CHECK ("revision" >= 1);
ALTER TABLE "Page" ADD CONSTRAINT "Page_trash_fields_together_check"
  CHECK (("deletedAt" IS NULL) = ("trashRootId" IS NULL));

ALTER TABLE "VaultItem" ADD CONSTRAINT "VaultItem_lengthMins_range_check"
  CHECK ("lengthMins" IS NULL OR "lengthMins" BETWEEN 1 AND 1440);
ALTER TABLE "VaultItem" ADD CONSTRAINT "VaultItem_title_length_check"
  CHECK (char_length("title") BETWEEN 1 AND 200);
ALTER TABLE "PasswordItem" ADD CONSTRAINT "PasswordItem_ciphertext_length_check"
  CHECK (char_length("ciphertext") <= 1400);
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_anchorDay_range_check"
  CHECK ("anchorDay" IS NULL OR "anchorDay" BETWEEN 1 AND 31);
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_repeat_needs_anchorDay_check"
  CHECK ("repeat" = 'NONE' OR "anchorDay" IS NOT NULL);
-- Paying a repeating bill must create its next one in the same transaction. A server still running the code from before
-- repeating bills (during a deploy, or for a tab pinned to it) does not know that: its payment is refused, not half done.
-- Checked at commit, so the order inside the transaction does not matter. Only paying is checked: a next bill may be removed later.
CREATE FUNCTION "Bill_paid_repeating_has_next"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Bill" WHERE "previousId" = NEW."id") THEN
    RAISE EXCEPTION 'A paid repeating bill needs its next bill' USING ERRCODE = 'check_violation', CONSTRAINT = 'Bill_paid_repeating_has_next';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER "Bill_paid_repeating_has_next"
  AFTER UPDATE OF "paidAt" ON "Bill" DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (OLD."paidAt" IS NULL AND NEW."paidAt" IS NOT NULL AND NEW."repeat" <> 'NONE')
  EXECUTE FUNCTION "Bill_paid_repeating_has_next"();
