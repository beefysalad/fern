"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { desksFor, isAtWork, type Helper } from "@/lib/fern/helpers";
import { homeStore, openHome, readHome, writeHome, type Doing } from "@/lib/fern/virtual-home-store";
import { useAccountDay } from "../../hooks/account";
import { useCoarseNow, useFlow } from "../../hooks/flow";
import { sameLook, type HomeLook } from "@/lib/fern/home-look";
import { useHelpers } from "../../hooks/helpers";
import { useDressed, useHomeLook } from "../../hooks/home-look";
import { useSleep } from "../../hooks/sleep";
import { vaultQueryOptions } from "../../hooks/vault";
import { BedCard, PcCard } from "./cards";
import { drawFrame, paintHome } from "./draw";
import { catchUp, done, follow, goOn, walk, type Home } from "./follow";
import { startGame, type Game, type Place } from "./game";
import { HelperCard } from "./helper-card";
import { canStand, roomAt, ROOMS, USES, type UseId } from "./map";
import { LookEditor } from "./look-editor";
import type { Desk, MateState } from "./mates";
import { DeckCard, ShelfCard, TreadmillCard } from "./room-cards";

const HELPERS = "/art/virtual-home/helpers.png";
const serverTime = (offsetMs: number) => Date.now() + offsetMs;
const HALL = ROOMS.find((r) => r.id === "hall")!.name;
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
  const lookButton = useRef<HTMLButtonElement>(null);
  const [saved] = useState(() => readHome(homeStore(), userId));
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
  const latest = useRef({ home, offsetMs, running: false, trying });
  useEffect(() => { latest.current = { home, offsetMs, running: !!flow?.active && !flow.active.pausedAt, trying }; });
  // Fern sends the character somewhere, not the person.
  const sent = useRef(false);
  // What was stored when this page opened, or when another tab went on. Until something newer happens here, the stored position stays.
  const theirs = useRef<number | null>(saved.settled);
  const [adopted, setAdopted] = useState(saved.settled);
  const saveNow = useRef(() => {});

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
    const save = () => {
      if (!game.current) return;
      const { settled, rest, night, doing, pause } = latest.current.home, here = game.current.place(), spot = USES.find((u) => u.id === rest)?.spot;
      const arrived = !!spot && Math.hypot(here.x - spot[0], here.y - spot[1]) < 2;
      const { x, y, facing } = (theirs.current === settled && !arrived && readHome(homeStore(), userId).place) || here;
      writeHome(homeStore(), userId, { settled, rest, night, doing, pause, place: { x, y, facing } });
    };
    saveNow.current = save;
    const others = () => {
      const kept = readHome(homeStore(), userId);
      if (kept.settled <= latest.current.home.settled) return;
      theirs.current = kept.settled;
      setAdopted(kept.settled);
      setHome((h) => catchUp(h, kept));
    };
    const hidden = () => (document.hidden ? save() : others());
    const rooms = paintHome(), from = left.current;
    openHome(homeStore(), userId);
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
        const at = serverTime(latest.current.offsetMs);
        // Only the person's own steps are news. Otherwise a session resumed a moment earlier elsewhere would be missed.
        const bySelf = !sent.current;
        theirs.current = null;
        setHome((h) => (bySelf ? walk(h, at) : { ...h, stand: false }));
        // Going somewhere else closes a card, but a step or two next to the thing does not.
        setOpen((id) => (id === inReach.current ? id : null));
      },
      onNear: (now, before) => {
        inReach.current = now;
        setNear(now);
        setOpen((id) => (id === before ? null : id));
      },
      onUse: (id) => {
        const at = serverTime(latest.current.offsetMs), { running } = latest.current;
        setOpen(id);
        setHome((h) => goOn(h, id, running, at));
      },
    });
    // Fern may have kept this page while another tab went on.
    others();
    // Ready to walk at once, unless the person is already doing something else on the page.
    const at = document.activeElement;
    if (!at || at === document.body || at.closest(".side")) el.focus({ preventScroll: true });
    window.addEventListener("pagehide", save);
    window.addEventListener("storage", others);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("pagehide", save);
      window.removeEventListener("storage", others);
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
    // Back on a page Fern kept, this first runs with what the character did before another tab went on.
    if (readHome(homeStore(), userId).settled > latest.current.home.settled) return;
    if (rest) game.current?.rest(rest);
    else if (stand) {
      sent.current = true;
      game.current?.goTo(OFFICE.spot);
      sent.current = false;
    }
    else game.current?.rise();
  }, [rest, stand, ready, userId, adopted]);

  // Sitting down, getting up and being done reach the other tabs at once.
  useEffect(() => saveNow.current(), [rest, doing]);

  // The assistants sit at their desks when they used Fern in the last 5 minutes.
  const { helpers, now: helpersNow } = useHelpers();
  const mates = JSON.stringify(helpers ? matesOf(helpers, helpersNow) : []);
  useEffect(() => { if (helpersReady) game.current?.setMates(JSON.parse(mates) as MateState[]); }, [mates, helpersReady, ready]);

  const pick = (what: Doing["use"], item: string | null) => {
    const at = serverTime(latest.current.offsetMs);
    setHome((h) => ({ ...h, settled: at, rest: what, stand: false, night: false, doing: { use: what, item, since: at } }));
  };
  const stop = () => {
    const at = serverTime(latest.current.offsetMs);
    setHome((h) => done(h, at));
  };
  const sleepNow = () => {
    const at = serverTime(latest.current.offsetMs);
    setHome((h) => ({ ...h, settled: at, rest: "bed", stand: false, night: false, doing: null }));
  };
  const wakeUp = () => setHome((h) => (h.rest === "bed" ? { ...h, rest: null, night: false } : h));

  const toRoom = () => canvas.current?.focus({ preventScroll: true });
  // After a mouse click the keys walk on at once. Someone on the keyboard stays at the button.
  const walkOn = (e: MouseEvent) => { if (e.detail) toRoom(); };
  const close = () => {
    setOpen(null);
    toRoom();
  };
  // The keyboard goes on from the button that opened the picker. After a mouse click the keys walk again.
  const closeLook = (byMouse: boolean) => {
    const at = document.activeElement, moved = at && at !== document.body && !at.closest(".vh-look");
    setTrying(null);
    // The save can take a moment. Whoever went on to something else stays there.
    if (moved) return;
    if (byMouse) toRoom();
    else lookButton.current?.focus({ preventScroll: true });
  };
  const keepLook = async (byMouse: boolean) => {
    if (!trying || !look) return;
    if (!sameLook(trying, look) && !(await saveLook(trying))) return;
    // Changed again while it was saving: that is still open to save.
    if (latest.current.trying && sameLook(latest.current.trying, trying)) closeLook(byMouse);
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
        />
        {failed && <p className="vh-failed" role="alert">Your Virtual Home could not load. Check your connection and reload the page.</p>}
        {ready && (
          <>
            <div className={room === HALL ? "sr-only" : "vh-room-name"} role="status">{room}</div>
            <p className="sr-only" role="status">{near && `Press E to use the ${USES.find((u) => u.id === near)!.name}`}</p>
            {open === "bed" && <BedCard onClose={close} onStep={toRoom} onSleep={() => { sleepNow(); close(); }} onWake={wakeUp} />}
            {open === "pc" && <PcCard onClose={close} onStep={toRoom} />}
            {(open === "tv" || open === "chair") && <ShelfCard key={open} use={open} doing={doing} onPick={(item) => pick(open, item)} onDone={stop} onClose={close} onStep={toRoom} />}
            {open === "deck" && <DeckCard doing={doing} onPick={() => pick("deck", null)} onDone={stop} onClose={close} onStep={toRoom} />}
            {(open === "left" || open === "right") && <HelperCard key={open} desk={open} onClose={close} onStep={toRoom} />}
            {open === "treadmill" && <TreadmillCard onClose={close} onStep={toRoom} />}
            <p className="vh-tip"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> or arrow keys to walk, or click where to go</p>
          </>
        )}
      </div>
      {trying && <LookEditor look={trying} sheet={you} saving={saving} onChange={(change) => setTrying((t) => t && { ...t, ...change })} onSave={(byMouse) => void keepLook(byMouse)} onCancel={closeLook} />}
      </div>
      <div className="vh-bar">
        <div className="seg" role="group" aria-label="Go to a room">
          {ROOMS.filter((r) => r.id !== "hall").map((r) => (
            <button key={r.id} type="button" className={r.name === room ? "on" : ""} aria-label={`Go to ${r.name}`} aria-current={r.name === room || undefined} disabled={!ready} onClick={(e) => { game.current?.goTo(r.spot); walkOn(e); }}>{r.name}</button>
          ))}
        </div>
        <div className="vh-go" role="group" aria-label="Use something in this room">
          {USES.filter((u) => roomAt(...u.spot)?.name === room).map((u) => (
            <button key={u.id} type="button" className="btn btn-s btn-sm" disabled={!ready} onClick={() => game.current?.visit(u.id)}>Use the {u.name}</button>
          ))}
        </div>
        <div className="vh-go vh-end">
          <button type="button" className="btn btn-s btn-sm" aria-pressed={wholeMap} disabled={!ready} onClick={toggleMap}>Whole map</button>
          <button ref={lookButton} type="button" className="btn btn-s btn-sm" aria-expanded={!!trying} disabled={!ready || !look} onClick={() => setTrying(trying ? null : look)}>Your character</button>
        </div>
      </div>
    </div>
  );
}
