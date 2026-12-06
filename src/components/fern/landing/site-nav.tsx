import Link from "next/link";
import { FernLogo } from "../logo";
import { ThemeToggle } from "../theme";

export function LogoLink() {
  return (
    <Link className="logo" href="/">
      <FernLogo />
    </Link>
  );
}

export function AboutNav() {
  return (
    <nav className="nav scrolled">
      <div className="nav-in">
        <LogoLink />
        <div className="nav-links">
          <Link href="/">Home</Link>
          <Link href="/about" className="on">
            About
          </Link>
        </div>
        <div className="nav-r">
          <ThemeToggle />
          <Link className="btn btn-p btn-sm" href="/today">
            Open app
          </Link>
        </div>
      </div>
    </nav>
  );
}
