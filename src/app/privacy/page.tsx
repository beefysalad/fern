import type { Metadata } from "next";
import { PrivacyPage } from "@/components/fern/landing/legal";

export const metadata: Metadata = { title: "Privacy Policy · Fern" };

export default function Privacy() {
  return <PrivacyPage />;
}
