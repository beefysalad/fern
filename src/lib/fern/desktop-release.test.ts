import { afterEach, describe, expect, it, vi } from "vitest";

// `cacheLife` only works inside a Next cache scope; the lookup itself is plain code.
vi.mock("next/cache", () => ({ cacheLife: () => {} }));

import { fetchDesktopRelease, pickLatestDesktopRelease, type GhRelease } from "./desktop-release";

const asset = (name: string) => ({ name, browser_download_url: `https://example.test/dl/${name}` });
const complete = (version: string, mac = `Fern_${version}_universal.dmg`): GhRelease => ({
  tag_name: `desktop-v${version}`,
  draft: false,
  prerelease: false,
  assets: [asset(mac), asset(`Fern_${version}_x64-setup.exe`), asset("SHA256SUMS")],
});
const web = (version: string): GhRelease => ({ tag_name: `v${version}`, draft: false, prerelease: false, assets: [] });

describe("pickLatestDesktopRelease", () => {
  it("picks the highest version even when an older tag was created later", () => {
    const picked = pickLatestDesktopRelease([complete("0.1.0"), complete("0.3.0"), complete("0.2.0")]);
    expect(picked?.version).toBe("0.3.0");
    expect(picked?.mac).toBe("https://example.test/dl/Fern_0.3.0_universal.dmg");
    expect(picked?.windows).toBe("https://example.test/dl/Fern_0.3.0_x64-setup.exe");
  });

  it("compares versions as numbers, not text", () => {
    expect(pickLatestDesktopRelease([complete("0.9.0"), complete("0.10.0")])?.version).toBe("0.10.0");
  });

  it("ignores the website's v* releases, drafts and prereleases", () => {
    const draft = { ...complete("9.0.0"), draft: true };
    const pre = { ...complete("8.0.0"), prerelease: true };
    const beta = { ...complete("7.0.0"), tag_name: "desktop-v7.0.0-beta.1" };
    expect(pickLatestDesktopRelease([web("1.0.0"), draft, pre, beta, complete("0.1.0")])?.version).toBe("0.1.0");
  });

  it("ignores a desktop release missing an installer or SHA256SUMS", () => {
    const noMac: GhRelease = { ...complete("0.5.0"), assets: [asset("Fern_0.5.0_x64-setup.exe"), asset("SHA256SUMS")] };
    const noWin: GhRelease = { ...complete("0.6.0"), assets: [asset("Fern_0.6.0_universal.dmg"), asset("SHA256SUMS")] };
    const noSums: GhRelease = { ...complete("0.7.0"), assets: [asset("Fern_0.7.0_universal.dmg"), asset("Fern_0.7.0_x64-setup.exe")] };
    expect(pickLatestDesktopRelease([noMac, noWin, noSums, complete("0.1.0")])?.version).toBe("0.1.0");
  });

  it("accepts a zipped app for macOS", () => {
    const zipped = complete("0.2.0", "Fern_0.2.0_universal.app.zip");
    expect(pickLatestDesktopRelease([zipped])?.mac).toBe("https://example.test/dl/Fern_0.2.0_universal.app.zip");
  });

  it("returns null for an empty list and for only website releases", () => {
    expect(pickLatestDesktopRelease([])).toBeNull();
    expect(pickLatestDesktopRelease([web("0.2.0"), web("0.1.0")])).toBeNull();
  });
});

describe("fetchDesktopRelease", () => {
  afterEach(() => vi.unstubAllGlobals());

  const page = (releases: GhRelease[], next: boolean) =>
    new Response(JSON.stringify(releases), {
      headers: next ? { link: '<https://api.github.com/repositories/1/releases?page=2>; rel="next"' } : {},
    });

  it("reads every page, so a higher version on page 2 wins", async () => {
    const fetchMock = vi.fn(async (url: string) => (String(url).includes("page=2") ? page([complete("0.4.0")], false) : page([complete("0.1.0"), web("1.0.0")], true)));
    vi.stubGlobal("fetch", fetchMock);
    const result = await fetchDesktopRelease();
    expect(result).toMatchObject({ status: "ok", release: { version: "0.4.0" } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("reports empty when GitHub answers but no desktop release exists", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => page([web("0.2.0")], false)));
    expect(await fetchDesktopRelease()).toEqual({ status: "empty" });
  });

  it("reports an error, not empty, when GitHub fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 503 })));
    expect(await fetchDesktopRelease()).toEqual({ status: "error" });
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    expect(await fetchDesktopRelease()).toEqual({ status: "error" });
  });
});
