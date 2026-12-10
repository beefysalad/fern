import type { Metadata } from "next";
import { DeveloperPage } from "@/components/fern/landing/developer";

export const metadata: Metadata = { title: "About the developer · Fern", description: "Hi, I'm Patrick. Software should be free, and a little delightful." };

export default function Developer() {
  return <DeveloperPage />;
}
