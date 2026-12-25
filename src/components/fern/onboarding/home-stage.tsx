"use client";

/** The real Virtual Home beside the onboarding steps. It shows and saves nothing of its own: where the character stands here is forgotten. */
import { useEffect, useRef } from "react";
import type { HomeLook } from "@/lib/fern/home-look";
import { drawFrame, paintHome } from "../app/virtual-home/draw";
import { startGame, type Frame, type Game } from "../app/virtual-home/game";
import type { Sheet } from "../app/virtual-home/look-controls";
import type { RoomId } from "../app/virtual-home/map";
import type { Camera } from "../app/virtual-home/walk";
import { useDressed } from "../hooks/dressed";
import { TOUR, type Scene } from "./home-scene";

export type StageProps = {
  scene: Scene;
  look: HomeLook;
  /** The room picked on the tour. */
  room: RoomId | null;
  /** Whether you can walk around: only on the tour. */
  open: boolean;
  /** The drawn character, for the step that shows it large. "failed" when it could not load. */
  onSheet: (sheet: Sheet | "failed") => void;
  /** The character came into a room by itself. */
  onRoom: (room: RoomId) => void;
  /** You sent the character somewhere from the home itself. */
  onWalk: () => void;
};
/** How long the view takes between the whole home and one room, in milliseconds. */
const GLIDE = 1100;

export default function HomeStage({ scene, look, room, open, onSheet, onRoom, onWalk }: StageProps) {
  const canvas = useRef<HTMLCanvasElement>(null), game = useRef<Game | null>(null);
  /** Moves the view to the whole home, or to the room you are in. */
  const view = useRef<(whole: boolean) => void>(() => {});
  const { sheet, failed } = useDressed(look), drawn = useRef(sheet);
  const told = useRef({ onRoom, onWalk, onSheet });
  /** Set while the steps send the character somewhere, which is not the person walking. */
  const sending = useRef(false), bySelf = useRef(false);
  useEffect(() => { told.current = { onRoom, onWalk, onSheet }; });

  useEffect(() => {
    const el = canvas.current!, pen = el.getContext("2d")!, rooms = paintHome();
    const lessMotion = matchMedia("(prefers-reduced-motion: reduce)");
    let last: Frame | null = null, shown: Camera | null = null, from: Camera | null = null, since = 0, next = 0;
    let assistants: HTMLImageElement | null = null;
    const paint = () => {
      if (!last || !el.width || !el.height) return;
      const to = last.camera, part = from ? Math.min(1, (performance.now() - since) / GLIDE) : 1;
      if (from && part < 1) {
        const ease = 1 - (1 - part) ** 3, start = from, zoom = start.zoom * (to.zoom / start.zoom) ** ease;
        const slide = (axis: "x" | "y", size: number) => {
          const a = start[axis] + size / start.zoom / 2, b = to[axis] + size / to.zoom / 2;
          return a + (b - a) * ease - size / zoom / 2;
        };
        shown = { zoom, x: slide("x", el.width), y: slide("y", el.height) };
        cancelAnimationFrame(next);
        next = requestAnimationFrame(paint);
      } else {
        from = null;
        shown = to;
      }
      drawFrame(pen, rooms, drawn.current, assistants, { ...last, camera: shown, wholeMap: last.wholeMap && !from, near: null });
    };
    const helpers = new Image();
    // Without them the desk stays empty, and everything else works.
    helpers.onload = () => {
      assistants = helpers;
      game.current?.redraw();
    };
    helpers.src = "/art/virtual-home/helpers.png";
    game.current = startGame({
      canvas: el,
      calm: () => lessMotion.matches,
      shown: () => shown,
      draw: (frame) => {
        last = frame;
        paint();
      },
      onRoom: (r) => { if (bySelf.current) told.current.onRoom(r.id); },
      onWalk: () => {
        bySelf.current = !sending.current;
        if (bySelf.current) told.current.onWalk();
      },
      // Nothing here opens a card. Those are about your own day, which has not started yet.
      onNear: () => {}, onUse: () => {}, onYou: () => {},
    });
    view.current = (whole) => {
      if (last?.wholeMap === whole) return;
      if (shown && !lessMotion.matches) [from, since] = [shown, performance.now()];
      game.current?.setWholeMap(whole);
      cancelAnimationFrame(next);
      next = requestAnimationFrame(paint);
    };
    return () => {
      cancelAnimationFrame(next);
      helpers.onload = null;
      game.current?.stop();
      game.current = null;
    };
  }, []);

  useEffect(() => {
    drawn.current = sheet;
    game.current?.redraw();
    if (sheet || failed) told.current.onSheet(sheet ?? "failed");
  }, [sheet, failed]);
  const day = JSON.stringify(scene.day), mates = JSON.stringify(scene.mates);
  useEffect(() => { game.current?.setDay(JSON.parse(day) as Scene["day"]); }, [day]);
  useEffect(() => { game.current?.setMates(JSON.parse(mates) as Scene["mates"]); }, [mates]);
  useEffect(() => { game.current?.setPet(look.pet === "none" ? null : look.pet); }, [look.pet]);

  const { whole, inBed, spot } = scene;
  useEffect(() => {
    const go = game.current;
    if (!go) return;
    sending.current = true;
    view.current(whole);
    if (inBed) go.rest("bed");
    else {
      go.rise();
      if (spot) go.goTo(spot);
    }
    sending.current = false;
    bySelf.current = false;
  }, [whole, inBed, spot]);
  useEffect(() => {
    const to = TOUR.find((r) => r.id === room);
    if (!to) return;
    sending.current = true;
    view.current(false);
    game.current?.goTo(to.spot);
    sending.current = false;
  }, [room]);

  return (
    <canvas
      ref={canvas}
      className={"ob-room" + (open ? " open" : "")}
      tabIndex={open ? 0 : -1}
      role={open ? "application" : "img"}
      aria-label={open ? "Your Virtual Home. Walk with W, A, S and D or the arrow keys. The list of rooms does the same." : "Your Virtual Home"}
    />
  );
}
