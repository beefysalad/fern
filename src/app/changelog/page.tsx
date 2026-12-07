import type { Metadata } from "next";
import { ChangelogPage } from "@/components/fern/landing/changelog";

export const metadata: Metadata = { title: "Changelog · Fern" };

export default function Changelog() {
  return <ChangelogPage />;
}
