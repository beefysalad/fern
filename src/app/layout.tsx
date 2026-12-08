import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import "./fern.css";
import { Providers } from "@/components/providers";
import { FernProvider } from "@/components/fern/store";
import { Overlays } from "@/components/fern/overlays";
import { ServiceWorker } from "@/components/fern/service-worker";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Fern Life OS",
  description: "Your whole life, on one calm page.",
  applicationName: "Fern",
  // Launches full screen from the iOS home screen instead of inside Safari.
  appleWebApp: { capable: true, title: "Fern", statusBarStyle: "default" },
  formatDetection: { telephone: false },
};

// The browser bar and status bar match the page background in each theme.
export const viewport: Viewport = {
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#18161c" },
  ],
};

// Applies the saved theme before first paint so there is no light/dark flash, and keeps the
// theme-color tags in step with it: they follow the system setting, which a chosen theme overrides.
const themeScript = `try{var t=localStorage.getItem('db-theme');if(t)document.documentElement.dataset.theme=t}catch(e){}
(function(){var C={light:'#ffffff',dark:'#18161c'},r=document.documentElement;function s(){var t=r.dataset.theme;document.querySelectorAll('meta[name="theme-color"]').forEach(function(m){if(!m.dataset.c)m.dataset.c=m.content;m.content=C[t]||m.dataset.c})}new MutationObserver(s).observe(r,{attributes:true,attributeFilter:['data-theme']});document.addEventListener('DOMContentLoaded',s)})()`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <Providers>
          <FernProvider>
            {children}
            <Overlays />
          </FernProvider>
          <ServiceWorker />
        </Providers>
      </body>
    </html>
  );
}
