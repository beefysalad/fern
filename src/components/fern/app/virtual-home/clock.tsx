"use client";

import { useEffect, useState } from "react";
import { utcToZoned } from "@/lib/fern/dates";
import { fmt } from "@/lib/fern/utils";
import { useAccountDay } from "../../hooks/account";

const MINUTE = 60_000;

/** The time, in the person's own time zone. It turns over with the minute, not some seconds later. */
export function Clock() {
  const { preferences } = useAccountDay(), zone = preferences.data?.timeZone;
  const [at, setAt] = useState(() => Date.now());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      setAt(Date.now());
      timer = setTimeout(tick, MINUTE - (Date.now() % MINUTE));
    };
    const seen = () => {
      if (document.hidden) return;
      clearTimeout(timer);
      tick();
    };
    timer = setTimeout(tick, MINUTE - (Date.now() % MINUTE));
    // A computer that slept wakes up with an old time.
    document.addEventListener("visibilitychange", seen);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", seen);
    };
  }, []);
  return zone ? <time className="vh-time">{fmt(utcToZoned(new Date(at), zone).minutes)}</time> : null;
}
