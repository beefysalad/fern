import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { db } from "@/lib/db";

export const CODE_TTL_MS = 60_000;
export const INTENT_TTL_MS = 600_000;

export function s256(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

export async function issueDesktopCode(i: { userId: string; challenge: string; state: string }): Promise<string> {
  const now = new Date();
  const code = randomBytes(32).toString("base64url");
  await db.desktopAuthCode.deleteMany({ where: { expiresAt: { lte: now } } });
  await db.desktopAuthCode.create({
    data: {
      userId: i.userId,
      challenge: i.challenge,
      state: i.state,
      codeHash: s256(code),
      expiresAt: new Date(now.getTime() + CODE_TTL_MS),
    },
  });
  return code;
}

export async function redeemDesktopCode(i: { code: string; state: string; verifier: string }): Promise<{ userId: string } | null> {
  const codeHash = s256(i.code);
  return db.$transaction(async (tx) => {
    const now = new Date();
    // The conditional update makes redemption single-use, even across concurrent requests.
    const { count } = await tx.desktopAuthCode.updateMany({
      where: {
        codeHash,
        consumedAt: null,
        expiresAt: { gt: now },
        state: i.state,
        challenge: s256(i.verifier),
      },
      data: { consumedAt: now },
    });
    if (count !== 1) return null;
    return tx.desktopAuthCode.findUnique({ where: { codeHash }, select: { userId: true } });
  });
}

export async function issueCalendarIntent(userId: string): Promise<string> {
  const now = new Date();
  const intent = randomBytes(32).toString("base64url");
  await db.desktopCalendarIntent.deleteMany({ where: { expiresAt: { lte: now } } });
  await db.desktopCalendarIntent.create({
    data: {
      userId,
      intentHash: s256(intent),
      expiresAt: new Date(now.getTime() + INTENT_TTL_MS),
    },
  });
  return intent;
}

export async function peekCalendarIntent(intent: string): Promise<{ userId: string } | null> {
  return db.desktopCalendarIntent.findUnique({
    where: { intentHash: s256(intent), consumedAt: null, expiresAt: { gt: new Date() } },
    select: { userId: true },
  });
}

export async function consumeCalendarIntent(intent: string, userId: string): Promise<boolean> {
  const now = new Date();
  const { count } = await db.desktopCalendarIntent.updateMany({
    where: { intentHash: s256(intent), userId, consumedAt: null, expiresAt: { gt: now } },
    data: { consumedAt: now },
  });
  return count === 1;
}
