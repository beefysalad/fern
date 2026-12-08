import "server-only";
import { db } from "@/lib/db";
import { DEFAULT_ORDER, LISTS } from "@/lib/fern/data";

export async function provisionUser(userId: string): Promise<void> {
  await db.$transaction(async (tx) => {
    // Serialize first-time provisioning without recreating lists on later logins.
    const users = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "user" WHERE "id" = ${userId} FOR UPDATE
    `;
    if (!users.length) throw new Error("User not found");

    if (await tx.preference.findUnique({ where: { userId } })) return;

    await tx.preference.create({
      data: {
        userId,
        timeZone: "UTC",
        theme: "SYSTEM",
        widgetOrder: [...DEFAULT_ORDER],
        monthlyBudgetCents: 0,
      },
    });
    await tx.list.createMany({
      data: Object.entries(LISTS).map(([name, color]) => ({ userId, name, color })),
    });
  });
}
