import Link from "next/link";
import type { ReactNode } from "react";
import { AppleLogo, WindowsLogo } from "@/components/fern/platform-icons";

export type DownloadPlatform = "mac" | "windows" | "other";
type Props = { status: "ok" | "empty" | "error"; version?: string; platform: DownloadPlatform };

const RELEASES = "https://github.com/beefysalad/fern/releases";

function PlatformCard({ name, href, logo, facts, recommended, label }: { name: string; href: string; logo: ReactNode; facts: string[]; recommended: boolean; label: string }) {
  return (
    <div className={recommended ? "dl-card is-rec" : "dl-card"}>
      <div className="dl-card-top">
        <span className="dl-logo">{logo}</span>
        {recommended && <span className="dl-rec">Recommended for you</span>}
      </div>
      <h2>{name}</h2>
      <ul className="dl-facts">
        {facts.map((fact) => (
          <li key={fact}>{fact}</li>
        ))}
      </ul>
      <Link className={recommended ? "btn btn-p dl-btn" : "btn btn-s dl-btn"} href={href}>
        {logo}
        {label}
      </Link>
    </div>
  );
}

/** A decorative stand-in for the app window. It carries no text, so it adds nothing for a screen reader. */
function WindowPreview() {
  return (
    <div className="dl-window" aria-hidden="true">
      <div className="dl-bar">
        <i />
        <i />
        <i />
        <span>Fern</span>
      </div>
      <div className="dl-body">
        <div className="dl-side">
          <b />
          <u />
          <u />
          <u className="on" />
          <u />
          <u />
        </div>
        <div className="dl-main">
          <div className="dl-h" />
          <div className="dl-row">
            <div className="dl-tile" />
            <div className="dl-tile" />
            <div className="dl-tile" />
          </div>
          <div className="dl-list">
            {[0, 1, 2, 3].map((n) => (
              <div key={n} className={n === 0 ? "dl-item done" : "dl-item"}>
                <i />
                <span style={{ width: `${72 - n * 11}%` }} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function DownloadContent({ status, version, platform }: Props) {
  return (
    <>
      <section className="dl-hero">
        <div className="dl-glow" aria-hidden="true" />
        <div className="dl-grid" aria-hidden="true" />
        <div className="dl-copy">
          <span className="pill dl-in">
            <b>Desktop</b>
            {status === "ok" ? `Version ${version}` : "Coming soon"}
          </span>
          <h1 className="dl-in">
            Fern, in its <em>own window.</em>
          </h1>
          <p className="lead dl-in">The same Fern, on your Mac or Windows PC, away from your browser tabs. It opens the website, so it is always up to date.</p>
        </div>

        {status === "ok" && (
          <div className="dl-cards dl-in">
            <PlatformCard
              name="Mac"
              href="/download/mac"
              logo={<AppleLogo />}
              facts={["Apple silicon and Intel", "macOS 14 or later"]}
              recommended={platform === "mac"}
              label="Download for Mac"
            />
            <PlatformCard
              name="Windows"
              href="/download/windows"
              logo={<WindowsLogo />}
              facts={["64-bit (x64)", "Installer (.exe)"]}
              recommended={platform === "windows"}
              label="Download for Windows"
            />
          </div>
        )}
        {status === "empty" && (
          <div className="dl-state dl-in">
            <p>The desktop app is coming soon. For now, Fern works in any browser.</p>
            <Link className="btn btn-p" href="/today">
              Open Fern in your browser
            </Link>
          </div>
        )}
        {status === "error" && (
          <div className="dl-state dl-in">
            <p>
              Could not reach the download server. You can try the <a href={RELEASES}>releases page on GitHub</a>.
            </p>
          </div>
        )}

        <WindowPreview />
      </section>

      <section className="dl-how">
        <div className="dl-note">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
            <path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6l7-3z" />
            <path d="M9.5 12l2 2 3.5-4" />
          </svg>
          <div>
            <h2>The app is not signed yet</h2>
            <p>Fern is a side project, and the app is not signed with a paid Apple or Microsoft certificate. Your computer will warn you the first time you open it. That is expected. The file&apos;s checksum is published as SHA256SUMS next to each download.</p>
          </div>
        </div>

        <div className="dl-steps">
          <div className="dl-steps-card">
            <h3>
              <AppleLogo size={18} />
              First launch on a Mac
            </h3>
            <ol>
              <li>Open the downloaded .dmg and drag Fern into Applications. If you got a .app.zip instead, unzip it and move Fern into Applications.</li>
              <li>Open Fern. If macOS says it cannot verify the app, click Done.</li>
              <li>Open System Settings, then Privacy &amp; Security. Scroll to the message about Fern and click Open Anyway, then confirm. You only do this once.</li>
            </ol>
          </div>
          <div className="dl-steps-card">
            <h3>
              <WindowsLogo size={18} />
              First launch on Windows
            </h3>
            <ol>
              <li>Run the downloaded setup file. If SmartScreen says Windows protected your PC, click More info, then Run anyway.</li>
              <li>If Smart App Control is on, Windows may block the installer with no Run anyway button. In that case, use Fern in your browser instead.</li>
            </ol>
          </div>
        </div>

        <p className="dl-foot">
          Prefer the browser? <Link href="/today">Open Fern</Link> works everywhere.
        </p>
      </section>
    </>
  );
}
