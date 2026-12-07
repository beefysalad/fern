import type { Metadata } from "next";
import { TermsPage } from "@/components/fern/landing/legal";

export const metadata: Metadata = { title: "Terms of Service · Fern" };

export default function Terms() {
  return <TermsPage />;
}
