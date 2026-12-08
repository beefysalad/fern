import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AuthPage } from "@/components/fern/auth/auth-page";
import { getSessionUser } from "@/server/session";
import { safeNext } from "@/lib/fern/safe-next";

export const metadata: Metadata = { title: "Sign in · Fern" };

// Request-time session access sits below Suspense (cacheComponents). The sign-in form itself
// stays static so it never remounts or replays its entrance animation.
async function RedirectIfSignedIn({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  if (await getSessionUser()) {
    const { next } = await searchParams;
    redirect(safeNext(typeof next === "string" ? next : null));
  }
  return null;
}

export default function Auth({ searchParams }: PageProps<"/auth">) {
  return (
    <>
      <AuthPage />
      <Suspense fallback={null}>
        <RedirectIfSignedIn searchParams={searchParams} />
      </Suspense>
    </>
  );
}
