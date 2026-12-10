import type { Metadata } from "next";
import { AboutPage } from "@/components/fern/landing/about";

export const metadata: Metadata = { title: "About Fern · Fern", description: "One calm page for your whole day: tasks, calendar, habits and money in a single Today view." };

export default function About() {
  return <AboutPage />;
}
