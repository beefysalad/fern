"use server";

import { z } from "zod";
import { getEarned, type Earned } from "@/server/earned";
import { requireUser } from "@/server/session";

const daySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export async function fetchEarned(today: string): Promise<Earned> {
  const user = await requireUser();
  return getEarned(user.id, daySchema.parse(today));
}
