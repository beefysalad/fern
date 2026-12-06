import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AuthPage } from "@/components/fern/auth/auth-page";
import { getSessionUser } from "@/server/session";

export const metadata: Metadata = { title: "Sign in · Fern" };

// Request-time session access sits below Suspense (cacheComponents). The sign-in form itself
// stays static so it never remounts or replays its entrance animation.
async function RedirectIfSignedIn() {
  if (await getSessionUser()) redirect("/today");
  return null;
}

export default function Auth() {
  return (
    <>
      <AuthPage />
      <Suspense fallback={null}>
        <RedirectIfSignedIn />
      </Suspense>
    </>
  );
}
