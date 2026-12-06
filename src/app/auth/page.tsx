import type { Metadata } from "next";
import { AuthPage } from "@/components/fern/auth/auth-page";

export const metadata: Metadata = { title: "Sign in · Fern" };

export default function Auth() {
  return <AuthPage />;
}
