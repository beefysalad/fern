import "server-only";
import { db } from "@/lib/db";

export type LikeState = { count: number; liked: boolean };

/** Total likes, and whether this address has one. A missing address (null) can read but never like. */
export async function getLikes(ipHash: string | null): Promise<LikeState> {
  const [count, mine] = await Promise.all([
    db.siteLike.count(),
    ipHash ? db.siteLike.findUnique({ where: { ipHash }, select: { id: true } }) : null,
  ]);
  return { count, liked: !!mine };
}

/** Sets this address's like on or off. Repeating the same call changes nothing, so a double tap cannot count twice. */
export async function setLike(ipHash: string | null, liked: boolean): Promise<LikeState> {
  if (ipHash) {
    if (liked) await db.siteLike.upsert({ where: { ipHash }, create: { ipHash }, update: {} });
    else await db.siteLike.deleteMany({ where: { ipHash } });
  }
  return getLikes(ipHash);
}
