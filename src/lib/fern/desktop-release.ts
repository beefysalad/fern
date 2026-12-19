import { cacheLife } from "next/cache";

const REPO = "beefysalad/fern";
const FIRST_PAGE = `https://api.github.com/repos/${REPO}/releases?per_page=100`;
// No leading zeros: desktop-v09.0.0 is not a valid version and must not win as 9.0.0.
const TAG = /^desktop-v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export type GhAsset = { name: string; browser_download_url: string };
export type GhRelease = { tag_name: string; draft: boolean; prerelease: boolean; assets: GhAsset[] };
export type DesktopRelease = { version: string; mac: string; windows: string };
export type ReleaseLookup = { status: "ok"; release: DesktopRelease } | { status: "empty" } | { status: "error" };

function parts(tag: string): [number, number, number] | null {
  const m = TAG.exec(tag);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

function newer(a: [number, number, number], b: [number, number, number]) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

/** The highest stable desktop version that has both installers and SHA256SUMS. Order and creation date do not matter. */
export function pickLatestDesktopRelease(releases: GhRelease[]): DesktopRelease | null {
  let best: { v: [number, number, number]; release: DesktopRelease } | null = null;
  for (const r of releases) {
    const v = parts(r.tag_name);
    if (!v || r.draft || r.prerelease) continue;
    const url = (re: RegExp) => r.assets.find((a) => re.test(a.name))?.browser_download_url;
    const mac = url(/\.dmg$/) ?? url(/\.app\.zip$/);
    const windows = url(/-setup\.exe$/);
    if (!mac || !windows || !r.assets.some((a) => a.name === "SHA256SUMS")) continue;
    if (!best || newer(v, best.v)) best = { v, release: { version: v.join("."), mac, windows } };
  }
  return best?.release ?? null;
}

function nextLink(header: string | null): string | null {
  const m = header && /<([^>]+)>;\s*rel="next"/.exec(header);
  return m ? m[1] : null;
}

/** Reads every page of releases until GitHub stops offering a next one. Throws on any failure or a repeated page, so a partial or failed read is never cached. */
async function loadReleases(): Promise<GhRelease[]> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 300, expire: 3600 });
  const all: GhRelease[] = [];
  const seen = new Set<string>();
  let url: string | null = FIRST_PAGE;
  while (url) {
    if (seen.has(url)) throw new Error("GitHub release pages loop");
    seen.add(url);
    const res = await fetch(url, { headers: { Accept: "application/vnd.github+json" } });
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    all.push(...((await res.json()) as GhRelease[]));
    url = nextLink(res.headers.get("link"));
  }
  return all;
}

export async function fetchDesktopRelease(): Promise<ReleaseLookup> {
  try {
    const release = pickLatestDesktopRelease(await loadReleases());
    return release ? { status: "ok", release } : { status: "empty" };
  } catch {
    return { status: "error" };
  }
}
