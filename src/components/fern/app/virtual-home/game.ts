/** How often a resting character moves, in milliseconds. Slow, so a long session costs next to nothing. */
export const BEAT = 450;
/** How often an assistant with nothing to do goes for a stroll, in milliseconds. */
const STROLL = 9000;

/** Runs the home on a canvas: keys and clicks in, frames out. React only starts it, stops it and shows what it reports. */
import type { PetKind } from "@/lib/fern/home-look";
import { PLAIN_DAY, type Day } from "./day";
import { plantAt, roomAt, ROOMS, thingAt, nearestThing, USES, type Room, type UseId } from "./map";
import { bodyOf } from "./draw";
import { isTyping, mateAt, matesNow, stepMates, stroll, type Mate, type MateState } from "./mates";
import { atBedside, cuddle, newPet, nextWhim, petAt, stepPet, toBedside, type Pet } from "./pet";
import { cameraFor, findPath, step, type Camera, type Facing, type Point, type Walker, type Way } from "./walk";

const KEYS: Record<string, Way> = { w: "up", arrowup: "up", s: "down", arrowdown: "down", a: "left", arrowleft: "left", d: "right", arrowright: "right" };

export type Frame = { me: Walker; camera: Camera; time: number; calm: boolean; wholeMap: boolean; near: UseId | null; resting: UseId | null; beat: number; mates: readonly Mate[]; pet: Pet | null; day: Day; /** Music plays: a note floats over the character. */ playing: boolean };
/** Where a game was left, so the next one can carry on from there. */
export type Place = { x: number; y: number; facing: Facing; wholeMap: boolean; rest: UseId | null };
export type Game = {
  goTo: (to: Point) => void;
  /** Walks to something and opens it. */
  visit: (id: UseId) => void;
  /** Walks to something and stays on it, asleep in bed or at work on the PC, until the next step. */
  rest: (id: UseId) => void;
  /** Gets up, and stays there. */
  rise: () => void;
  /** Draws once more, after something it draws with changed. */
  redraw: () => void;
  /** Which assistants are there, and which of them are at work. */
  setMates: (states: readonly MateState[]) => void;
  /** Which pet there is, if any. */
  setPet: (kind: PetKind | null) => void;
  /** What the home shows about your day. */
  setDay: (day: Day) => void;
  /** Whether music plays. The character stays where it is. */
  setPlaying: (on: boolean) => void;
  /** Where the character is now. */
  place: () => Place;
  /** What it is resting on, once it is there. */
  resting: () => UseId | null;
  setWholeMap: (on: boolean) => void;
  /** Stops everything and says where the character was. */
  stop: () => Place;
};

export function startGame({ canvas, draw, calm, from, shown, onRoom, onWalk, onNear, onUse, onYou }: {
  canvas: HTMLCanvasElement;
  draw: (frame: Frame) => void;
  /** Whether the person asked for less motion. Asked every frame, so a change applies at once. */
  calm: () => boolean;
  from?: Place | null;
  /** The view on screen, when whoever draws is still moving it to the game's own. Clicks follow what you see. */
  shown?: () => Camera | null;
  /** Called when the character enters a room, not on every step. */
  onRoom: (room: Room) => void;
  /** Called when the person sends the character somewhere, by key, click or button. */
  onWalk: () => void;
  /** Called when what is in reach changes, with what was in reach before. */
  onNear: (now: UseId | null, before: UseId | null) => void;
  /** Called when the person asks to use something. Nothing is saved by it. */
  onUse: (id: UseId) => void;
  /** Called when the person presses their own character. */
  onYou: () => void;
}): Game {
  const [x, y] = from ? [from.x, from.y] : ROOMS[0].spot;
  const me: Walker = { x, y, facing: from?.facing ?? "down", moving: false, path: [] };
  const held = new Set<Way>();
  let room = roomAt(x, y) ?? ROOMS[0], wholeMap = from?.wholeMap ?? false, snap = true, time = 0, last = 0, pending = 0;
  // What the person asked for, while on the way there.
  let asked: UseId | null = null;
  let near: UseId | null = null, rest = from?.rest ?? null, beat = 0, nextBeat: ReturnType<typeof setTimeout> | undefined;
  let day = PLAIN_DAY, playing = false, mates: Mate[] = [], nextStroll: ReturnType<typeof setTimeout> | undefined;
  let pet: Pet | null = null, nextPet: ReturnType<typeof setTimeout> | undefined, whim = 6;
  let camera: Camera = { zoom: 1, x: 0, y: 0 };

  const restingOn = () => (me.path.length ? null : rest);
  const view = () => ({ w: canvas.width, h: canvas.height, density: window.devicePixelRatio || 1 });
  const frame = (now: number) => {
    pending = 0;
    clearTimeout(nextBeat);
    // Fern hides a page you leave, and then the canvas has no size. There is no camera for that. `fit` draws once it is back.
    if (!canvas.width || !canvas.height) {
      last = 0;
      return;
    }
    // A long gap, such as after a hidden tab, counts as one short step.
    const dt = last ? Math.max(0, Math.min(0.05, (now - last) / 1000)) : 0;
    last = now;
    time += dt;
    step(me, held, dt);
    const strolling = stepMates(mates, dt), petting = !!pet && stepPet(pet, dt);
    const here = roomAt(me.x, me.y);
    if (here && here !== room) onRoom((room = here));
    if (!me.path.length) asked = null;
    const reach = nearestThing(me.x, me.y);
    // The way to something can lead around it, which is not leaving it.
    if (reach !== near && (!asked || near !== asked)) {
      const before = near;
      near = reach;
      onNear(near, before);
    }
    const resting = restingOn();
    if (pet && resting === "bed" && !calm() && !atBedside(pet)) toBedside(pet);
    const [lookX, lookY] = USES.find((u) => u.id === resting)?.view ?? [me.x, me.y];
    const aim = cameraFor(view(), { x: lookX, y: lookY }, wholeMap);
    const ease = snap || calm() || wholeMap ? 1 : Math.min(1, dt * 8);
    camera = { zoom: aim.zoom, x: camera.x + (aim.x - camera.x) * ease, y: camera.y + (aim.y - camera.y) * ease };
    snap = false;
    draw({ me, camera, time, calm: calm(), wholeMap, near, resting, beat, mates, pet, day, playing });
    // Once everything is still, drawing stops until the next key, click or resize. Someone resting moves now and then.
    if (held.size || me.path.length || me.moving || strolling || petting || pet?.path.length || Math.abs(aim.x - camera.x) + Math.abs(aim.y - camera.y) > 0.1) wake();
    else {
      last = 0;
      if (calm()) return;
      if (resting || playing || mates.some(isTyping)) nextBeat = setTimeout(() => { beat++; wake(); }, BEAT);
      if (pet && resting !== "bed") nextPet ??= setTimeout(() => {
        nextPet = undefined;
        if (pet && !calm() && restingOn() !== "bed") whim = nextWhim(pet, me, Math.random);
        wake();
      }, whim * 1000);
      // Only while you can see it.
      if (mates.some((m) => !m.busy) && (room.id === "office" || wholeMap)) nextStroll ??= setTimeout(() => {
        nextStroll = undefined;
        if (!calm()) stroll(mates, Math.random);
        wake();
      }, STROLL);
    }
  };
  const wake = () => {
    if (!pending && !document.hidden) pending = requestAnimationFrame(frame);
  };
  const sleep = () => {
    cancelAnimationFrame(pending);
    clearTimeout(nextBeat);
    clearTimeout(nextStroll);
    clearTimeout(nextPet);
    nextStroll = nextPet = undefined;
    pending = last = 0;
  };

  // The keys are heard on the canvas alone, so typing anywhere else in Fern never moves the character.
  const down = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key.toLowerCase() === "e" && near) {
      e.preventDefault();
      if (!e.repeat) onUse(near);
      return;
    }
    const way = KEYS[e.key.toLowerCase()];
    if (!way) return;
    e.preventDefault();
    held.add(way);
    rest = asked = null;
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
    rest = asked = null;
    me.path = findPath([me.x, me.y], to);
    onWalk();
    wake();
  };
  const place = (): Place => ({ x: me.x, y: me.y, facing: me.facing, wholeMap, rest });
  const spotOf = (id: UseId) => USES.find((u) => u.id === id)!.spot;
  const visit = (id: UseId) => {
    if (rest !== id) {
      goTo(spotOf(id));
      asked = id;
    }
    onUse(id);
  };
  const press = (e: PointerEvent) => {
    if (e.button) return;
    const view = shown?.() ?? camera, box = canvas.getBoundingClientRect(), scale = canvas.width / box.width / view.zoom;
    const to: Point = [(e.clientX - box.left) * scale + view.x, (e.clientY - box.top) * scale + view.y];
    const mate = mateAt(mates, ...to), thing = thingAt(...to);
    const body = bodyOf(me, restingOn());
    // The pet comes first: it is small, and can be right in front of you. In bed there is only the bed to press.
    if (pet && petAt(pet, ...to)) {
      cuddle(pet);
      wake();
    } else if (restingOn() !== "bed" && Math.abs(to[0] - body.x) <= 8 && to[1] <= body.y && to[1] >= body.y - 27) onYou();
    else if (mate) onUse(mate.desk);
    else if (thing) visit(thing.id);
    else if (plantAt(...to)) onUse("plants");
    else goTo(to);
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
    visit,
    rest(id) {
      if (rest === id) return;
      rest = asked = id;
      held.clear();
      me.path = findPath([me.x, me.y], spotOf(id));
      wake();
    },
    rise() {
      if (!rest) return;
      rest = null;
      wake();
    },
    redraw: wake,
    setMates(states) {
      mates = matesNow(mates, states, calm());
      wake();
    },
    setPet(kind) {
      if (kind === (pet?.kind ?? null)) return;
      // Another kind takes the place of the one before.
      pet = kind && (pet ? { ...pet, kind } : newPet(kind, me));
      wake();
    },
    setDay(now) {
      day = now;
      wake();
    },
    setPlaying(on) {
      if (playing === on) return;
      playing = on;
      wake();
    },
    setWholeMap(on) {
      wholeMap = on;
      snap = true;
      wake();
    },
    place,
    resting: restingOn,
    stop() {
      sleep();
      sizes.disconnect();
      canvas.removeEventListener("keydown", down);
      canvas.removeEventListener("keyup", up);
      canvas.removeEventListener("blur", letGo);
      canvas.removeEventListener("pointerdown", press);
      document.removeEventListener("visibilitychange", seen);
      return place();
    },
  };
}
