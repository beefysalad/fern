"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { useHomeOnToday } from "../hooks/home-on-today";
import { useWide } from "../hooks/wide";
import { Icon } from "../icon";
import { useFern } from "../store";

const HomeWindow = dynamic(() => import("./virtual-home/window"), { ssr: false });

/** True once the page has loaded and the browser has nothing better to do. */
function useQuiet(): boolean {
  const [quiet, setQuiet] = useState(false);
  useEffect(() => {
    let idle = 0, timer: ReturnType<typeof setTimeout> | undefined;
    const done = () => setQuiet(true);
    // Safari has no requestIdleCallback.
    const wait = () => { if ("requestIdleCallback" in window) idle = requestIdleCallback(done, { timeout: 3000 }); else timer = setTimeout(done, 500); };
    if (document.readyState === "complete") wait();
    else window.addEventListener("load", wait, { once: true });
    return () => {
      window.removeEventListener("load", wait);
      clearTimeout(timer);
      if (idle) cancelIdleCallback(idle);
    };
  }, []);
  return quiet;
}

/** A window into Virtual Home on Today, for computers only. The rooms load after everything else, into a space that is already there. */
export function HomeCard() {
  const wide = useWide(), quiet = useQuiet();
  const { on, off, set } = useHomeOnToday();
  const { toast } = useFern();
  if (!wide || !on || off) return null;
  const hide = () => {
    void set(false);
    toast("Hidden. You can bring it back in Settings, under Workspace.", () => void set(true));
  };
  return (
    <section className="td-card td-home">
      <header className="td-ch">
        <Icon n="home" />
        <h3>Virtual Home</h3>
        <button type="button" className="icon-btn x" aria-label="Hide Virtual Home on Today" title="Hide" onClick={hide}><Icon n="x" /></button>
      </header>
      <div className="td-window">{quiet && <HomeWindow />}</div>
    </section>
  );
}
