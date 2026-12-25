"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useWide } from "../../hooks/wide";
import { Icon } from "../../icon";
import { PageIntro } from "../../intro/page-intro";
import "./virtual-home.css";

// The game and its art stay out of every other page: the sidebar prefetches this page, but not what it imports here.
const Scene = dynamic(() => import("./scene"), { ssr: false, loading: () => <div className="vh-stage" aria-busy="true" aria-label="Loading your Virtual Home" /> });

/** Virtual Home, for computers only for now. In the phone layout it says so and never loads the game. */
export function VirtualHomeView() {
  const wide = useWide();
  if (!wide) {
    return (
      <section className="vh-small">
        <Icon n="home" />
        <h1>Virtual Home is for computers</h1>
        <p>Open Fern on a computer to walk around. Already on one? Make this window wider.</p>
        <Link className="btn btn-a btn-sm" href="/today">Go to Today</Link>
      </section>
    );
  }
  return (
    <div className="vh">
      <PageIntro page="virtual-home" />
      <h1 className="sr-only">Virtual Home</h1>
      <div className="vh-room" data-tour="virtual-home"><Scene /></div>
    </div>
  );
}
