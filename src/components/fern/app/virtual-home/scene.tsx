"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { desksFor, isAtWork, type Helper } from "@/lib/fern/helpers";
import { openHome, readHome, writeHome, type Doing } from "@/lib/fern/virtual-home-store";
import { useAccountDay } from "../../hooks/account";
import { useCoarseNow, useFlow } from "../../hooks/flow";
import { sameLook, type HomeLook } from "@/lib/fern/home-look";
import { useHelpers } from "../../hooks/helpers";
import { useDressed, useHomeLook } from "../../hooks/home-look";
import { useSleep } from "../../hooks/sleep";
import { vaultQueryOptions } from "../../hooks/vault";
import { BedCard, PcCard } from "./cards";
import { drawFrame, paintHome } from "./draw";
import { finish, follow, goOn, walk, type Home } from "./follow";
import { startGame, type Game, type Place } from "./game";
import { HelperCard } from "./helper-card";
import { canStand, roomAt, ROOMS, USES, type UseId } from "./map";
import { LookEditor } from "./look-editor";
import type { Desk, MateState } from "./mates";
import { DeckCard, ShelfCard, TreadmillCard } from "./room-cards";

const HELPERS = "/art/virtual-home/helpers.png";
const OFFICE = ROOMS.find((r) => r.id === "office")!;

const matesOf = (helpers: Helper[], now: number): MateState[] => {
  const desks = desksFor(helpers);
  return (["left", "right"] as Desk[]).flatMap((desk) => { const h = desks[desk]; return h ? [{ desk, look: h.kind, busy: isAtWork(h, now) }] : []; });
};

/** Waits until it is known whose home it is, because this browser keeps one for each person. */
export default function Scene() {
  const { userId } = useAccountDay();
  return userId ? <Rooms key={userId} userId={userId} /> : <div className="vh-stage" aria-busy="true" aria-label="Loading your Virtual Home" />;
}

/** The rooms you walk through, with the same places as plain buttons under them. */
function Rooms({ userId }: { userId: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const game = useRef<Game | null>(null);
  const [saved] = useState(() => readHome(localStorage, userId));
  const [home, setHome] = useState<Home>({ ...saved, stand: false });
  const { doing } = home;
  // How you look, or what you are trying on.
  const { look, saving, save: saveLook } = useHomeLook();
  const [trying, setTrying] = useState<HomeLook | null>(null);
  const { sheet: you, failed } = useDressed(trying ?? look), drawnYou = useRef(you);
  // Once you are drawn, the game starts. The effects after that one tell it what is going on, also when Fern starts them all again.
  const ready = !!you;
  useEffect(() => {
    drawnYou.current = you;
    game.current?.redraw();
  }, [you]);
  // Fern keeps a page you leave and starts its effects again when you come back, so remember where the character stood.
  const left = useRef<Place | null>(saved.place && canStand(saved.place.x, saved.place.y) ? { ...saved.place, wholeMap: false, rest: null } : null);
  const [room, setRoom] = useState(() => ((saved.place && roomAt(saved.place.x, saved.place.y)) ?? ROOMS[0]).name);
  const [focused, setFocused] = useState(false);
  const [walked, setWalked] = useState(false);
  const [wholeMap, setWholeMap] = useState(false);
  const [near, setNear] = useState<UseId | null>(null);
  const [open, setOpen] = useState<UseId | null>(null);
  const inReach = useRef<UseId | null>(null);
  const [helpersReady, setHelpersReady] = useState(false);

  // What the person did in Fern, here or anywhere else. Times are on the server's clock.
  const { summary: flow, offsetMs } = useFlow();
  const { summary: sleep } = useSleep();
  const now = useCoarseNow(offsetMs);
  const vault = useQuery({ ...vaultQueryOptions(userId), enabled: !!doing?.item });
  const next = follow(home, { now, flow, inBed: sleep ? sleep.inBedSince : undefined, items: vault.data });
  if (next !== home) setHome(next);

  // For what happens outside a render: keys, clicks and leaving the page.
  const latest = useRef({ home, offsetMs, running: false });
  useEffect(() => { latest.current = { home, offsetMs, running: !!flow?.active && !flow.active.pausedAt }; });
  const clock = () => Date.now() + latest.current.offsetMs;

  useEffect(() => {
    if (!ready) return;
    const el = canvas.current!, pen = el.getContext("2d")!;
    const helpers = new Image();
    let drawn: HTMLImageElement | null = null;
    // Without them the rooms still work, so nothing waits for this one.
    helpers.onload = () => {
      drawn = helpers;
      setHelpersReady(true);
    };
    helpers.src = HELPERS;
    const lessMotion = matchMedia("(prefers-reduced-motion: reduce)");
    const time = () => Date.now() + latest.current.offsetMs;
    const save = () => {
      if (!game.current) return;
      const { settled, rest, night, doing, pause } = latest.current.home, { x, y, facing } = game.current.place();
      writeHome(localStorage, userId, { settled, rest, night, doing, pause, place: { x, y, facing } });
    };
    const hidden = () => { if (document.hidden) save(); };
    const rooms = paintHome(), from = left.current;
    openHome(localStorage, userId);
    game.current = startGame({
      canvas: el,
      draw: (frame) => drawFrame(pen, rooms, drawnYou.current, drawn, frame),
      calm: () => lessMotion.matches,
      // Whatever it was doing is told again below, so someone saved halfway there walks the rest.
      from: from && { ...from, rest: null },
      onRoom: (r) => {
        setRoom(r.name);
        save();
      },
      onWalk: () => {
        setWalked(true);
        const at = time();
        setHome((h) => walk(h, at));
        // Going somewhere else closes a card, but a step or two next to the thing does not.
        setOpen((id) => (id === inReach.current ? id : null));
      },
      onNear: (now, before) => {
        inReach.current = now;
        setNear(now);
        setOpen((id) => (id === before ? null : id));
      },
      onUse: (id) => {
        const at = time(), { running } = latest.current;
        setOpen(id);
        setHome((h) => goOn(h, id, running, at));
      },
    });
    // Ready to walk at once, unless the person is already doing something else on the page.
    const at = document.activeElement;
    if (!at || at === document.body || at.closest(".side")) el.focus({ preventScroll: true });
    window.addEventListener("pagehide", save);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("pagehide", save);
      document.removeEventListener("visibilitychange", hidden);
      helpers.onload = null;
      save();
      if (game.current) left.current = game.current.stop();
      game.current = null;
    };
  }, [userId, ready]);

  // The game does what the rules say. Walking to the office counts as a walk, which ends `stand`.
  const { rest, stand } = home;
  useEffect(() => {
    if (rest) game.current?.rest(rest);
    else if (stand) game.current?.goTo(OFFICE.spot);
    else game.current?.rise();
  }, [rest, stand, ready]);

  // The assistants sit at their desks when they used Fern in the last 5 minutes.
  const { helpers, now: helpersNow } = useHelpers();
  const mates = JSON.stringify(helpers ? matesOf(helpers, helpersNow) : []);
  useEffect(() => { if (helpersReady) game.current?.setMates(JSON.parse(mates) as MateState[]); }, [mates, helpersReady, ready]);

  const pick = (what: Doing["use"], item: string | null) => {
    const at = clock();
    setHome((h) => ({ ...h, settled: at, rest: what, stand: false, night: false, doing: { use: what, item, since: at } }));
  };
  const done = () => setHome(finish);
  const sleepNow = () => {
    const at = clock();
    setHome((h) => ({ ...h, settled: at, rest: "bed", stand: false, night: false, doing: null }));
  };
  const wakeUp = () => setHome((h) => (h.rest === "bed" ? { ...h, rest: null, night: false } : h));

  const keepLook = async () => {
    if (!trying || !look || sameLook(trying, look) || (await saveLook(trying))) setTrying(null);
  };
  const toRoom = () => canvas.current?.focus({ preventScroll: true });
  const close = () => {
    setOpen(null);
    toRoom();
  };
  const toggleMap = () => {
    game.current?.setWholeMap(!wholeMap);
    setWholeMap(!wholeMap);
  };

  return (
    <div className="vh-scene">
      <div className="vh-row">
      <div className="vh-stage" aria-busy={!ready && !failed}>
        <canvas
          ref={canvas}
          className="vh-canvas"
          tabIndex={0}
          role="application"
          aria-label="Your Virtual Home. Walk with W, A, S and D or the arrow keys. Press E next to something to use it. The buttons below do the same."
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
        />
        {failed && <p className="vh-failed" role="alert">Your Virtual Home could not load. Check your connection and reload the page.</p>}
        {ready && (
          <>
            <div className="vh-room-name" role="status">{room}</div>
            <p className="sr-only" role="status">{near && `Press E to use the ${USES.find((u) => u.id === near)!.name}`}</p>
            {open === "bed" && <BedCard onClose={close} onStep={toRoom} onSleep={() => { sleepNow(); close(); }} onWake={wakeUp} />}
            {open === "pc" && <PcCard onClose={close} onStep={toRoom} />}
            {(open === "tv" || open === "chair") && <ShelfCard key={open} use={open} doing={doing} onPick={(item) => pick(open, item)} onDone={done} onClose={close} onStep={toRoom} />}
            {open === "deck" && <DeckCard doing={doing} onPick={() => pick("deck", null)} onDone={done} onClose={close} onStep={toRoom} />}
            {(open === "left" || open === "right") && <HelperCard key={open} desk={open} onClose={close} onStep={toRoom} />}
            {open === "treadmill" && <TreadmillCard onClose={close} onStep={toRoom} />}
            {!(walked && focused) && (
              <p className="vh-tip">
                {focused ? <><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> or arrow keys to walk, or click where to go</> : "Click the room to walk with your keys"}
              </p>
            )}
          </>
        )}
      </div>
      {trying && <LookEditor look={trying} sheet={you} saving={saving} onChange={(change) => setTrying((t) => t && { ...t, ...change })} onSave={() => void keepLook()} onCancel={() => setTrying(null)} />}
      </div>
      <div className="vh-bar">
        <div className="vh-go" role="group" aria-label="Go to a room">
          <span>Go to</span>
          {ROOMS.map((r) => (
            <button key={r.id} type="button" className="btn btn-s btn-sm" aria-label={`Go to ${r.name}`} disabled={!ready} onClick={() => game.current?.goTo(r.spot)}>{r.name}</button>
          ))}
        </div>
        <div className="vh-go" role="group" aria-label="Use something">
          <span>Use the</span>
          {USES.map((u) => (
            <button key={u.id} type="button" className="btn btn-s btn-sm" aria-label={`Use the ${u.name}`} disabled={!ready} onClick={() => game.current?.visit(u.id)}>{u.name}</button>
          ))}
        </div>
        <button type="button" className="btn btn-s btn-sm" aria-pressed={wholeMap} disabled={!ready} onClick={toggleMap}>Whole map</button>
        <button type="button" className="btn btn-s btn-sm" aria-expanded={!!trying} disabled={!ready || !look} onClick={() => setTrying(trying ? null : look)}>Your character</button>
        <p className="vh-credit">
          Characters by <a href="https://github.com/pixel-agents-hq/pixel-agents" target="_blank" rel="noopener noreferrer">Pixel Agents</a> (MIT), based on <a href="https://jik-a-4.itch.io/metrocity-free-topdown-character-pack" target="_blank" rel="noopener noreferrer">MetroCity</a>
        </p>
      </div>
    </div>
  );
}
