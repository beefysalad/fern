/** Runs the home on a canvas: keys and clicks in, frames out. React only starts it, stops it and shows what it reports. */
import { roomAt, ROOMS, type Room } from "./map";
import { cameraFor, findPath, step, type Camera, type Facing, type Point, type Walker, type Way } from "./walk";

const KEYS: Record<string, Way> = { w: "up", arrowup: "up", s: "down", arrowdown: "down", a: "left", arrowleft: "left", d: "right", arrowright: "right" };

export type Frame = { me: Walker; camera: Camera; time: number; calm: boolean; wholeMap: boolean };
/** Where a game was left, so the next one can carry on from there. */
export type Place = { x: number; y: number; facing: Facing; wholeMap: boolean };
export type Game = {
  goTo: (to: Point) => void;
  setWholeMap: (on: boolean) => void;
  /** Stops everything and says where the character was. */
  stop: () => Place;
};

export function startGame({ canvas, draw, calm, from, onRoom, onWalk }: {
  canvas: HTMLCanvasElement;
  draw: (frame: Frame) => void;
  /** Whether the person asked for less motion. Asked every frame, so a change applies at once. */
  calm: () => boolean;
  from?: Place | null;
  /** Called when the character enters a room, not on every step. */
  onRoom: (room: Room) => void;
  onWalk: () => void;
}): Game {
  const [x, y] = from ? [from.x, from.y] : ROOMS[0].spot;
  const me: Walker = { x, y, facing: from?.facing ?? "down", moving: false, path: [] };
  const held = new Set<Way>();
  let room = roomAt(x, y) ?? ROOMS[0], wholeMap = from?.wholeMap ?? false, snap = true, time = 0, last = 0, pending = 0;
  let camera: Camera = { zoom: 1, x: 0, y: 0 };

  const view = () => ({ w: canvas.width, h: canvas.height, density: window.devicePixelRatio || 1 });
  const frame = (now: number) => {
    pending = 0;
    // A long gap, such as after a hidden tab, counts as one short step.
    const dt = last ? Math.max(0, Math.min(0.05, (now - last) / 1000)) : 0;
    last = now;
    time += dt;
    step(me, held, dt);
    const here = roomAt(me.x, me.y);
    if (here && here !== room) onRoom((room = here));
    const aim = cameraFor(view(), me, wholeMap);
    const ease = snap || calm() || wholeMap ? 1 : Math.min(1, dt * 8);
    camera = { zoom: aim.zoom, x: camera.x + (aim.x - camera.x) * ease, y: camera.y + (aim.y - camera.y) * ease };
    snap = false;
    draw({ me, camera, time, calm: calm(), wholeMap });
    // Nothing moves on its own yet, so once everything is still, drawing stops until the next key, click or resize.
    if (held.size || me.path.length || me.moving || Math.abs(aim.x - camera.x) + Math.abs(aim.y - camera.y) > 0.1) wake();
    else last = 0;
  };
  const wake = () => {
    if (!pending && !document.hidden) pending = requestAnimationFrame(frame);
  };
  const sleep = () => {
    cancelAnimationFrame(pending);
    pending = last = 0;
  };

  // The keys are heard on the canvas alone, so typing anywhere else in Fern never moves the character.
  const down = (e: KeyboardEvent) => {
    const way = KEYS[e.key.toLowerCase()];
    if (!way || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    held.add(way);
    onWalk();
    wake();
  };
  const up = (e: KeyboardEvent) => void held.delete(KEYS[e.key.toLowerCase()]);
  const letGo = () => held.clear();
  const seen = () => {
    if (document.hidden) {
      letGo();
      sleep();
    } else wake();
  };
  const goTo = (to: Point) => {
    me.path = findPath([me.x, me.y], to);
    onWalk();
    wake();
  };
  const press = (e: PointerEvent) => {
    if (e.button) return;
    const box = canvas.getBoundingClientRect(), scale = canvas.width / box.width / camera.zoom;
    goTo([(e.clientX - box.left) * scale + camera.x, (e.clientY - box.top) * scale + camera.y]);
  };
  const fit = () => {
    const density = window.devicePixelRatio || 1;
    canvas.width = Math.round(canvas.clientWidth * density);
    canvas.height = Math.round(canvas.clientHeight * density);
    snap = true;
    // Resizing wipes the canvas, so draw again before the browser shows it.
    if (!document.hidden && canvas.width && canvas.height) {
      cancelAnimationFrame(pending);
      frame(performance.now());
    }
  };

  canvas.addEventListener("keydown", down);
  canvas.addEventListener("keyup", up);
  canvas.addEventListener("blur", letGo);
  canvas.addEventListener("pointerdown", press);
  document.addEventListener("visibilitychange", seen);
  const sizes = new ResizeObserver(fit);
  sizes.observe(canvas);

  return {
    goTo,
    setWholeMap(on) {
      wholeMap = on;
      snap = true;
      wake();
    },
    stop() {
      sleep();
      sizes.disconnect();
      canvas.removeEventListener("keydown", down);
      canvas.removeEventListener("keyup", up);
      canvas.removeEventListener("blur", letGo);
      canvas.removeEventListener("pointerdown", press);
      document.removeEventListener("visibilitychange", seen);
      return { x: me.x, y: me.y, facing: me.facing, wholeMap };
    },
  };
}
