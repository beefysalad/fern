import type { Metadata } from "next";
import { AboutPage } from "@/components/fern/landing/about";

export const metadata: Metadata = { title: "About the developer · Fern" };

export default function About() {
  return <AboutPage />;
}
