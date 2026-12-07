import type { ReactNode } from "react";

export default function WelcomeLayout({ children }: { children: ReactNode }) {
  return <div id="welcome">{children}</div>;
}
