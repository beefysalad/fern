import Link from "next/link";
import { Icon } from "../icon";
import { ThemeToggle } from "../theme";

export function LogoLink() {
  return (
    <Link className="logo" href="/">
      <span className="logo-mark">
        <Icon n="check" style={{ strokeWidth: 2.6 }} />
      </span>
      Fern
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
