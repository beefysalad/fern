"use server";

import { headers } from "next/headers";
import { hashAddress } from "@/server/feedback";
import { getLikes, setLike } from "@/server/site-likes";

const who = async () => {
  const h = await headers();
  const address = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip")?.trim() || (process.env.NODE_ENV === "production" ? "" : "local-dev");
  return address ? hashAddress(address) : null;
};

export async function fetchLikes() {
  return getLikes(await who());
}
export async function setSiteLike(liked: boolean) {
  return setLike(await who(), liked === true);
}
