import Link from "next/link";
import { Icon } from "../icon";
import { AppleLogo, WindowsLogo } from "../platform-icons";

/** A visible way to the desktop download from the hero, so it does not depend on the footer. A plain link: no script, no platform guessing. */
export function HeroDownload() {
  return (
    <Link className="hero-dl" href="/download">
      <span className="hero-dl-logos" aria-hidden="true">
        <AppleLogo size={15} />
        <WindowsLogo size={14} />
      </span>
      Download the desktop app
      <Icon n="arrow" />
    </Link>
  );
}
