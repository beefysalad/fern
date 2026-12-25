import { connection } from "next/server";

/** GitHub sends the person here once they have chosen repositories. Nothing in the address is read or trusted. */
export async function GET(): Promise<Response> {
  await connection();
  return new Response(null, { status: 302, headers: { Location: new URL("/projects/import", process.env.BETTER_AUTH_URL).toString(), "Cache-Control": "no-store" } });
}
