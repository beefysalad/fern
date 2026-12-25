"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAccountDay } from "../../hooks/account";
import { useFlow } from "../../hooks/flow";
import { vaultQueryOptions } from "../../hooks/vault";
import { BedCard, PcCard } from "./cards";
import { isOver, isTooLong, type Doing, type DoingUse } from "./doing";
import { drawFrame, paintHome } from "./draw";
import { startGame, type Game, type Place } from "./game";
import { ROOMS, USES, type UseId } from "./map";
import { DeckCard, ShelfCard, TreadmillCard } from "./room-cards";

const SHEET = "/art/virtual-home/you.png";

/** The rooms you walk through, with the same places as plain buttons under them. */
export default function Scene() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const game = useRef<Game | null>(null);
  // Fern keeps a page you leave and starts its effects again when you come back, so remember where the character stood.
  const left = useRef<Place | null>(null);
  const [room, setRoom] = useState(ROOMS[0].name);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [focused, setFocused] = useState(false);
  const [walked, setWalked] = useState(false);
  const [wholeMap, setWholeMap] = useState(false);
  const [near, setNear] = useState<UseId | null>(null);
  const [open, setOpen] = useState<UseId | null>(null);
  const inReach = useRef<UseId | null>(null);
  // Counts the games started, so what the character does is told again to a new one.
  const [started, setStarted] = useState(0);
  const [doing, setDoing] = useState<Doing | null>(null);

  useEffect(() => {
    const el = canvas.current!, pen = el.getContext("2d")!;
    const sheet = new Image();
    const lessMotion = matchMedia("(prefers-reduced-motion: reduce)");
    sheet.onload = () => {
      const home = paintHome();
      game.current = startGame({
        canvas: el,
        draw: (frame) => drawFrame(pen, home, sheet, frame),
        calm: () => lessMotion.matches,
        from: left.current,
        onRoom: (r) => setRoom(r.name),
        onWalk: () => {
          setWalked(true);
          // Going somewhere else closes a card, but a step or two next to the thing does not.
          setOpen((id) => (id === inReach.current ? id : null));
        },
        onNear: (now, before) => {
          inReach.current = now;
          setNear(now);
          setOpen((id) => (id === before ? null : id));
        },
        onUse: setOpen,
      });
      setState("ready");
      setStarted((n) => n + 1);
      // Ready to walk at once, unless the person is already doing something else on the page.
      const at = document.activeElement;
      if (!at || at === document.body || at.closest(".side")) el.focus({ preventScroll: true });
    };
    sheet.onerror = () => setState("failed");
    sheet.src = SHEET;
    return () => {
      sheet.onload = sheet.onerror = null;
      if (game.current) left.current = game.current.stop();
      game.current = null;
    };
  }, []);

  // At the PC, the character works while a session runs. Walking off changes nothing about the session.
  const active = useFlow().summary?.active;
  const running = !!active && !active.pausedAt;
  useEffect(() => {
    if (!running) game.current?.rise("pc");
    else if (open === "pc") game.current?.rest("pc");
  }, [running, open, started]);

  // Watching, reading and listening, until you are done or do something else.
  const flow = running ? active.id : null;
  const { userId } = useAccountDay();
  const vault = useQuery({ ...vaultQueryOptions(userId), enabled: !!userId && !!doing?.item });
  if (doing && isOver(doing, flow, vault.data)) setDoing(null);
  const pick = (use: DoingUse, item: string | null) => setDoing({ use, item, since: Date.now(), flow });
  const done = () => setDoing(null);
  useEffect(() => {
    for (const use of ["tv", "chair", "deck"] as const) if (use !== doing?.use) game.current?.rise(use);
    if (doing && open === doing.use) game.current?.rest(doing.use);
  }, [doing, open, started]);
  useEffect(() => {
    if (!doing) return;
    // Looks at the clock now and then: one long timer would lose the hours a laptop sleeps.
    const check = () => { if (isTooLong(doing, Date.now())) setDoing(null); };
    check();
    const timer = setInterval(check, 60_000);
    return () => clearInterval(timer);
  }, [doing]);

  const toRoom = () => canvas.current?.focus({ preventScroll: true });
  const close = () => {
    setOpen(null);
    toRoom();
  };
  const toggleMap = () => {
    game.current?.setWholeMap(!wholeMap);
    setWholeMap(!wholeMap);
  };
  const ready = state === "ready";

  return (
    <div className="vh-scene">
      <div className="vh-stage" aria-busy={state === "loading"}>
        <canvas
          ref={canvas}
          className="vh-canvas"
          tabIndex={0}
          role="application"
          aria-label="Your Virtual Home. Walk with W, A, S and D or the arrow keys. Press E next to something to use it. The buttons below do the same."
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
        />
        {state === "failed" && <p className="vh-failed" role="alert">Your Virtual Home could not load. Check your connection and reload the page.</p>}
        {ready && (
          <>
            <div className="vh-room-name" role="status">{room}</div>
            <p className="sr-only" role="status">{near && `Press E to use the ${USES.find((u) => u.id === near)!.name}`}</p>
            {open === "bed" && <BedCard onClose={close} onStep={toRoom} onSleep={() => { done(); game.current?.rest("bed"); close(); }} onWake={() => game.current?.rise("bed")} />}
            {open === "pc" && <PcCard onClose={close} onStep={toRoom} />}
            {(open === "tv" || open === "chair") && <ShelfCard key={open} use={open} doing={doing} onPick={(item) => pick(open, item)} onDone={done} onClose={close} onStep={toRoom} />}
            {open === "deck" && <DeckCard doing={doing} onPick={() => pick("deck", null)} onDone={done} onClose={close} onStep={toRoom} />}
            {open === "treadmill" && <TreadmillCard onClose={close} onStep={toRoom} />}
            {!(walked && focused) && (
              <p className="vh-tip">
                {focused ? <><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> or arrow keys to walk, or click where to go</> : "Click the room to walk with your keys"}
              </p>
            )}
          </>
        )}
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
        <p className="vh-credit">
          Character by <a href="https://github.com/pixel-agents-hq/pixel-agents" target="_blank" rel="noopener noreferrer">Pixel Agents</a> (MIT), based on <a href="https://jik-a-4.itch.io/metrocity-free-topdown-character-pack" target="_blank" rel="noopener noreferrer">MetroCity</a>
        </p>
      </div>
    </div>
  );
}
