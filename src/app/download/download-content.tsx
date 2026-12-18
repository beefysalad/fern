import Link from "next/link";

export type DownloadPlatform = "mac" | "windows" | "other";
type Props = { status: "ok" | "empty" | "error"; version?: string; platform: DownloadPlatform };

const RELEASES = "https://github.com/beefysalad/fern/releases";

export function DownloadContent({ status, version, platform }: Props) {
  return (
    <>
      <h1>Fern for desktop</h1>
      <p className="legal-date">The same Fern, in its own window on your Mac or Windows PC. It opens the website, so it is always up to date.</p>

      {status === "ok" && (
        <p>
          <Link className={platform === "mac" ? "btn btn-p" : "btn"} href="/download/mac">Download for Mac</Link>{" "}
          <Link className={platform === "windows" ? "btn btn-p" : "btn"} href="/download/windows">Download for Windows</Link>
          <br />
          <span className="legal-date">Version {version}. macOS 12 or later (Apple silicon and Intel), or Windows 10/11 (64-bit).</span>
        </p>
      )}
      {status === "empty" && <p>The desktop app is coming soon. For now, Fern works in any browser.</p>}
      {status === "error" && (
        <p>
          Could not reach the download server. You can try the <a href={RELEASES}>releases page on GitHub</a>.
        </p>
      )}

      <h2>The app is not signed yet</h2>
      <p>Fern is a side project, and the app is not signed with a paid Apple or Microsoft certificate. Your computer will warn you the first time you open it. That is expected. The file&apos;s checksum is published as SHA256SUMS next to each download.</p>

      <h2>First launch on a Mac</h2>
      <ol>
        <li>Open the downloaded .dmg and drag Fern into Applications.</li>
        <li>Open Fern. macOS says it cannot verify the app. Click Done.</li>
        <li>Open System Settings, then Privacy &amp; Security. Scroll to the message about Fern and click Open Anyway.</li>
        <li>Confirm, and Fern opens. You only do this once.</li>
      </ol>

      <h2>First launch on Windows</h2>
      <ol>
        <li>Run the downloaded setup file. SmartScreen says Windows protected your PC. Click More info, then Run anyway.</li>
        <li>If Smart App Control is on, Windows may block the installer outright with no Run anyway button. Smart App Control cannot be turned back on once it is off, so if you would rather not, use Fern in your browser instead.</li>
      </ol>
    </>
  );
}
