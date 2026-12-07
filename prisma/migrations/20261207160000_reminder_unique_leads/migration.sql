
-- DropIndex
DROP INDEX "Reminder_billId_idx";

-- DropIndex
DROP INDEX "Reminder_eventId_idx";

-- DropIndex
DROP INDEX "Reminder_habitId_idx";

-- DropIndex
DROP INDEX "Reminder_subscriptionId_idx";

-- DropIndex
DROP INDEX "Reminder_taskId_idx";

-- CreateIndex
CREATE UNIQUE INDEX "Reminder_taskId_leadMinutes_key" ON "Reminder"("taskId", "leadMinutes");

-- CreateIndex
CREATE UNIQUE INDEX "Reminder_eventId_leadMinutes_key" ON "Reminder"("eventId", "leadMinutes");

-- CreateIndex
CREATE UNIQUE INDEX "Reminder_billId_leadMinutes_key" ON "Reminder"("billId", "leadMinutes");

-- CreateIndex
CREATE UNIQUE INDEX "Reminder_subscriptionId_leadMinutes_key" ON "Reminder"("subscriptionId", "leadMinutes");

-- CreateIndex
CREATE UNIQUE INDEX "Reminder_habitId_leadMinutes_key" ON "Reminder"("habitId", "leadMinutes");

