import Link from "next/link";
import { FernLogo } from "../logo";

const COLUMNS: { title: string; links: [string, string][] }[] = [
  { title: "Product", links: [["How it works", "/#story"], ["Features", "/#features"], ["Vault", "/#vault"], ["Integrations", "/#connect"], ["Changelog", "/changelog"]] },
  { title: "Company", links: [["About Fern", "/about"], ["About the developer", "/developer"], ["Reviews", "/review"], ["Privacy Policy", "/privacy"], ["Terms of Service", "/terms"]] },
  { title: "Get started", links: [["Create an account", "/auth"], ["Sign in", "/auth"], ["Open the app", "/today"], ["Download for desktop", "/download"]] },
];

/** The footer shared by the landing, about, privacy and terms pages. */
export function SiteFooter() {
  return (
    <footer className="sf">
      <div className="sf-in">
        <div className="sf-top">
          <div className="sf-brand">
            <Link href="/" aria-label="Fern home">
              <FernLogo size={26} />
            </Link>
            <p>A calm place for your day. Tasks, calendar, habits and money on one page.</p>
          </div>
          {COLUMNS.map((c) => (
            <nav key={c.title} className="sf-col" aria-label={c.title}>
              <h3>{c.title}</h3>
              <ul>
                {c.links.map(([label, href]) => (
                  <li key={label}>
                    <Link href={href}>{label}</Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
        <div className="sf-bot">
          <span>© Fern. Made by Patrick.</span>
          <span>Free to use, with no ads or tracking.</span>
        </div>
      </div>
    </footer>
  );
}
