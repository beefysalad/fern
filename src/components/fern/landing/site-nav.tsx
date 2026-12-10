import Link from "next/link";
import { FernLogo } from "../logo";
import { ThemeToggle } from "../theme";
import { MobileMenu, type MenuPage } from "./mobile-menu";

export function LogoLink() {
  return (
    <Link className="logo" href="/">
      <FernLogo />
    </Link>
  );
}

type NavPage = Extract<MenuPage, "about" | "developer" | "review" | "changelog" | "privacy" | "terms">;

const TABS: [Exclude<NavPage, "changelog">, string, string][] = [["about", "/about", "About"], ["developer", "/developer", "Developer"], ["review", "/review", "Reviews"]];

/** `tabs` adds the About / Developer / Reviews switcher under the bar on narrow screens, where the links are hidden. */
export function AboutNav({ current = "about", tabs = false }: { current?: NavPage; tabs?: boolean }) {
  return (
    <nav className="nav scrolled">
      <div className="nav-in">
        <LogoLink />
        <div className="nav-links">
          <Link href="/">Home</Link>
          {TABS.map(([key, href, label]) => (
            <Link key={key} href={href} className={current === key ? "on" : undefined} aria-current={current === key ? "page" : undefined}>
              {label}
            </Link>
          ))}
          <Link href="/changelog" className={current === "changelog" ? "on" : undefined} aria-current={current === "changelog" ? "page" : undefined}>
            Changelog
          </Link>
        </div>
        <div className="nav-r">
          <ThemeToggle />
          <Link className="btn btn-p btn-sm nav-app" href="/today">
            Open app
          </Link>
          <MobileMenu current={current} />
        </div>
      </div>
      {tabs && (
        <div className="ab-tabs" role="navigation" aria-label="About pages">
          {TABS.map(([key, href, label]) => (
            <Link key={key} href={href} className={current === key ? "on" : undefined} aria-current={current === key ? "page" : undefined}>
              {label}
            </Link>
          ))}
        </div>
      )}
    </nav>
  );
}
