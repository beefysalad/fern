-- Database-level guard, matching prisma/checks.sql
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
