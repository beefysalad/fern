import type { MetadataRoute } from "next";

/** The web app manifest: lets phones and desktops install Fern as an app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/today",
    name: "Fern",
    short_name: "Fern",
    description: "Your whole life, on one calm page.",
    start_url: "/today",
    scope: "/",
    display: "standalone",
    background_color: "#7a2fc2",
    theme_color: "#7a2fc2",
    categories: ["productivity", "lifestyle"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Today", url: "/today" },
      { name: "Tasks", url: "/tasks" },
      { name: "Calendar", url: "/calendar" },
    ],
  };
}
