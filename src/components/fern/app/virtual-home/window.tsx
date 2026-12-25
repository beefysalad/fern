"use client";

import Link from "next/link";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { homeStore, readHome, type SavedHome } from "@/lib/fern/virtual-home-store";
import { useAccountDay } from "../../hooks/account";
import { useCoarseNow, useFlow } from "../../hooks/flow";
import { useDressed } from "../../hooks/dressed";
import { useHomeLook } from "../../hooks/home-look";
import { useSleep } from "../../hooks/sleep";
import { vaultQueryOptions } from "../../hooks/vault";
import { lightAt, PLAIN_DAY } from "./day";
import { drawFrame, paintHome } from "./draw";
import { settle, statusOf, whereIs } from "./follow";
import { BEAT } from "./game";
import { USES } from "./map";
import { cameraFor } from "./walk";

const onChange = (changed: () => void) => {
  window.addEventListener("storage", changed);
  return () => window.removeEventListener("storage", changed);
};

/** The room you are in and what you are doing, in general words only, in case the screen is shared. It never moves or saves anything. */
export default function HomeWindow() {
  const { userId, now: clock } = useAccountDay();
  // The light outside is all it shows of the day. Tasks, tickets and bills stay in Virtual Home itself.
  const light = clock ? lightAt(clock.minutes) : PLAIN_DAY.light;
  const canvas = useRef<HTMLCanvasElement>(null);
  const saved = JSON.parse(useSyncExternalStore(onChange, () => JSON.stringify(readHome(homeStore(), userId)))) as SavedHome;
  const { summary: flow, offsetMs } = useFlow();
  const { summary: sleep } = useSleep();
  const now = useCoarseNow(offsetMs);
  const vault = useQuery({ ...vaultQueryOptions(userId), enabled: !!userId && !!saved.doing?.item });
  const facts = { now, flow, inBed: sleep ? sleep.inBedSince : undefined, items: vault.data };
  const home = settle({ ...saved, stand: false }, facts);
  const { x, y, facing, room } = whereIs(home, saved.place), status = statusOf(home, facts), { rest } = home;
  const { sheet } = useDressed(useHomeLook().look);
  // Nothing is claimed before it is known.
  const ready = !!userId && !!now && !!flow && !!sleep && !!sheet;

  useEffect(() => {
    if (!ready) return;
    const el = canvas.current!, pen = el.getContext("2d")!, rooms = paintHome();
    const lessMotion = matchMedia("(prefers-reduced-motion: reduce)");
    const [lookX, lookY] = USES.find((u) => u.id === rest)?.view ?? [x, y];
    let beat = 0;
    const draw = () => {
      const density = window.devicePixelRatio || 1, w = Math.round(el.clientWidth * density), h = Math.round(el.clientHeight * density);
      if (!w || !h) return;
      if (el.width !== w || el.height !== h) [el.width, el.height] = [w, h];
      drawFrame(pen, rooms, sheet, null, {
        me: { x, y, facing, moving: false, path: [] }, camera: cameraFor({ w, h, density }, { x: lookX, y: lookY }, false),
        time: 0, calm: lessMotion.matches, wholeMap: false, near: null, resting: rest, beat, mates: [], pet: null, day: { ...PLAIN_DAY, light }, playing: false,
      });
    };
    const sizes = new ResizeObserver(draw);
    sizes.observe(el);
    const timer = rest ? setInterval(() => {
      if (document.hidden || lessMotion.matches) return;
      beat++;
      draw();
    }, BEAT) : undefined;
    return () => {
      sizes.disconnect();
      clearInterval(timer);
    };
  }, [ready, sheet, x, y, facing, rest, light]);

  if (!ready) return null;
  return (
    <Link href="/virtual-home" aria-label={`Open Virtual Home. You are in the ${room.toLowerCase()}${status ? `: ${status}` : ""}`}>
      <canvas ref={canvas} />
      {(room !== "Hallway" || status) && <span>{room !== "Hallway" && room}{status && <b>{status}</b>}</span>}
    </Link>
  );
}
