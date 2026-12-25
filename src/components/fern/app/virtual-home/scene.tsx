"use client";

import { useEffect, useRef, useState } from "react";
import { drawFrame, paintHome } from "./draw";
import { startGame, type Game, type Place } from "./game";
import { ROOMS } from "./map";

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
        onWalk: () => setWalked(true),
      });
      setState("ready");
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
          aria-label="Your Virtual Home. Walk with W, A, S and D or the arrow keys. The buttons below go to each room."
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
        />
        {state === "failed" && <p className="vh-failed" role="alert">Your Virtual Home could not load. Check your connection and reload the page.</p>}
        {ready && (
          <>
            <div className="vh-room-name" role="status">{room}</div>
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
          {ROOMS.map((r) => (
            <button key={r.id} type="button" className="btn btn-s btn-sm" disabled={!ready} onClick={() => game.current?.goTo(r.spot)}>Go to {r.name}</button>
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
