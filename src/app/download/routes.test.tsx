import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ cacheLife: () => {} }));
vi.mock("next/server", () => ({ connection: async () => {} }));
const lookup = vi.fn();
vi.mock("@/lib/fern/desktop-release", () => ({ fetchDesktopRelease: () => lookup() }));

import { GET as mac } from "./mac/route";
import { GET as windows } from "./windows/route";
import { DownloadContent } from "./download-content";

const ok = { status: "ok", release: { version: "0.2.0", mac: "https://example.test/Fern.dmg", windows: "https://example.test/Fern-setup.exe" } };

describe("download routes", () => {
  beforeEach(() => lookup.mockReset());

  it("send the visitor to the newest installer", async () => {
    lookup.mockResolvedValue(ok);
    const m = await mac();
    expect(m.status).toBe(302);
    expect(m.headers.get("location")).toBe("https://example.test/Fern.dmg");
    const w = await windows();
    expect(w.headers.get("location")).toBe("https://example.test/Fern-setup.exe");
  });

  it("send the visitor to the download page when no release exists yet", async () => {
    lookup.mockResolvedValue({ status: "empty" });
    expect((await mac()).headers.get("location")).toBe("/download");
    expect((await windows()).headers.get("location")).toBe("/download");
  });

  it("send the visitor to the releases page when GitHub cannot be reached", async () => {
    lookup.mockResolvedValue({ status: "error" });
    expect((await mac()).headers.get("location")).toBe("https://github.com/beefysalad/fern/releases");
    expect((await windows()).headers.get("location")).toBe("https://github.com/beefysalad/fern/releases");
  });
});

describe("download content", () => {
  it("shows both buttons, the unsigned note and the first-launch steps", () => {
    const html = renderToStaticMarkup(<DownloadContent status="ok" version="0.2.0" platform="mac" />);
    expect(html).toContain('href="/download/mac"');
    expect(html).toContain('href="/download/windows"');
    expect(html).toContain("not signed");
    expect(html).toContain("Open Anyway");
    expect(html).toContain("Run anyway");
    expect(html).toContain("Smart App Control");
    expect(html).toContain("app.zip");
    expect(html).not.toContain("cannot be turned back on");
    expect(html).toContain("0.2.0");
  });

  it("highlights the visitor's system", () => {
    const mac = renderToStaticMarkup(<DownloadContent status="ok" version="0.2.0" platform="mac" />);
    const win = renderToStaticMarkup(<DownloadContent status="ok" version="0.2.0" platform="windows" />);
    expect(mac).toMatch(/btn-p[^>]*href="\/download\/mac"|href="\/download\/mac"[^>]*btn-p/);
    expect(win).toMatch(/btn-p[^>]*href="\/download\/windows"|href="\/download\/windows"[^>]*btn-p/);
  });

  it("puts each platform's logo on its button and marks only the visitor's own system as recommended", () => {
    const mac = renderToStaticMarkup(<DownloadContent status="ok" version="0.2.0" platform="mac" />);
    const button = (html: string, href: string) => html.match(new RegExp(`<a [^>]*href="${href}"[^>]*>(.*?)</a>`))?.[1] ?? "";
    expect(button(mac, "/download/mac")).toContain("<svg");
    expect(button(mac, "/download/windows")).toContain("<svg");
    expect(mac.match(/Recommended for you/g)).toHaveLength(1);
    const other = renderToStaticMarkup(<DownloadContent status="ok" version="0.2.0" platform="other" />);
    expect(other).not.toContain("Recommended for you");
  });

  it("says the app is coming soon when there is no release, and drops the buttons", () => {
    const html = renderToStaticMarkup(<DownloadContent status="empty" platform="other" />);
    expect(html).toContain("coming soon");
    expect(html).not.toContain('href="/download/mac"');
  });
});
