import type { Metadata } from "next";
import { ResetPassword } from "@/components/fern/auth/reset-password";

export const metadata: Metadata = { title: "Reset password · Fern" };

export default function Reset() {
  return <ResetPassword />;
}
