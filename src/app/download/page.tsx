import type { Metadata } from "next";
import { headers } from "next/headers";
import { Suspense } from "react";
import { AboutNav } from "@/components/fern/landing/site-nav";
import { SiteFooter } from "@/components/fern/landing/site-footer";
import { fetchDesktopRelease } from "@/lib/fern/desktop-release";
import { DownloadContent, type DownloadPlatform } from "./download-content";

export const metadata: Metadata = { title: "Download Fern for desktop · Fern", description: "Fern in its own window on Mac and Windows." };

function platformOf(userAgent: string): DownloadPlatform {
  if (/windows/i.test(userAgent)) return "windows";
  if (/macintosh|mac os x/i.test(userAgent) && !/mobile/i.test(userAgent)) return "mac";
  return "other";
}

async function Content() {
  const [result, h] = await Promise.all([fetchDesktopRelease(), headers()]);
  return <DownloadContent status={result.status} version={result.status === "ok" ? result.release.version : undefined} platform={platformOf(h.get("user-agent") ?? "")} />;
}

export default function DownloadPage() {
  return (
    <div id="aboutPage">
      <AboutNav />
      <article className="sec about-top legal">
        <Suspense fallback={null}>
          <Content />
        </Suspense>
      </article>
      <SiteFooter />
    </div>
  );
}
