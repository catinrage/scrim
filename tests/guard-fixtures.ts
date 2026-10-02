/**
 * Helpers for the tests of the guards' brain (sim/guards/; not a test file itself): a small depot at night with a
 * hall, a door, lamps on circuits with their switches, guard posts and routes — and a heist on it with a thief and
 * the guards a test asks for, each at the post it names.
 */
import { DOOR } from "../src/sim/doors/door";
import type { DoorEntity } from "../src/sim/doors/types";
import type { SimEvent } from "../src/sim/events";
import { heistOf } from "../src/sim/heist/state";
import { HEIST_SIDE, type HeistState } from "../src/sim/heist/types";
import { SWITCH } from "../src/sim/lamps/switch";
import type { SwitchEntity } from "../src/sim/lamps/types";
import { parseMap } from "../src/sim/map-parser";
import type { MapDef } from "../src/sim/map-types";
import { Sim, type SimOptions } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { TICK_DT } from "../src/sim/types";
import { cmd, letGo, type Logged } from "./sim-fixtures";
import { BUTTON, type Command } from "../src/sim/command";

/** Where things are on the depot (m). */
export const DEPOT_SPOTS = {
  /** The hall's door: the only way in, in its south wall. */
  door: { x: 11.5, y: 7.5 },
  /** The hall's lantern (circuit "hall") and the yard's (circuit "yard"). */
  hallLamp: { x: 10.5, y: 5.5 },
  yardLamp: { x: 25.5, y: 16.5 },
  /** The switches: the hall's inside on its south wall, the yard's outside on it. */
  hallSwitch: { x: 8.5, y: 6.6 },
  yardSwitch: { x: 14.5, y: 8.4 },
  /** The fuse box, on the hall's west wall outside: every lamp is its. */
  fuseBox: { x: 4.6, y: 5.5 },
  /**
   * The posts: `door` walks the route "round" — into the hall and out again, through the door; `watch` stands looking
   * east; `idle` has no route; `beat` has the route "yard" — past the yard's lantern and back —, of which it keeps the
   * first stop for as long as a test runs: a guard that walks a route, standing where a test knows.
   */
  doorPost: { x: 11.5, y: 10.5 },
  watchPost: { x: 20.5, y: 10.5 },
  idlePost: { x: 32.5, y: 4.5 },
  beatPost: { x: 22.5, y: 14.5 },
  /** The stop of "round" inside the hall. */
  inHall: { x: 8.5, y: 5.5 },
  /** Where the thieves start. */
  start: { x: 2.5, y: 2.5 },
} as const;

/**
 * The depot, 40 × 24: a yard walled all round; a hall (inside x 6–15, y 4–6: plaster, roofed) with a wooden door in
 * its south wall at tile (11, 7) and a lantern on the circuit "hall"; a lantern in the yard on the circuit "yard";
 * a switch for each on the hall's south wall — the hall's inside, the yard's outside —, and the fuse box on its west
 * wall outside.
 */
export const DEPOT: MapDef = {
  id: "test-depot",
  name: "Depot (guards)",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
    "H......................................H",
    "H.A....................................H",
    "H....WWWWWWWWWWWW......................H",
    "H....W----------W......................H",
    "H....W----l-----W......................H",
    "H....W----------W......................H",
    "H....WWWWWW-WWWWW......................H",
    "H......................................H",
    "H......................................H",
    "H......................................H",
    "H......................................H",
    "H......................................H",
    "H......................................H",
    "H......................................H",
    "H......................................H",
    "H........................y.............H",
    "H......................................H",
    "H......................................H",
    "H......................................H",
    "H......................................H",
    "H......................................H",
    "H....................................B.H",
    "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
  ],
  legend: {
    W: { tile: { solid: "wall", wall: "plaster" } },
    l: { tile: { floor: "paving", covered: true }, marker: { kind: "prop", prop: "lantern", circuit: "hall" } },
    y: { marker: { kind: "prop", prop: "lantern", circuit: "yard" } },
  },
  entities: [
    { kind: "door", x: DEPOT_SPOTS.door.x, y: DEPOT_SPOTS.door.y, angle: Math.PI / 2 },
    { kind: "switch", x: DEPOT_SPOTS.hallSwitch.x, y: DEPOT_SPOTS.hallSwitch.y, angle: -Math.PI / 2, params: { circuit: "hall" } },
    { kind: "switch", x: DEPOT_SPOTS.yardSwitch.x, y: DEPOT_SPOTS.yardSwitch.y, angle: Math.PI / 2, params: { circuit: "yard" } },
    { kind: "switch", x: DEPOT_SPOTS.fuseBox.x, y: DEPOT_SPOTS.fuseBox.y, angle: Math.PI, params: { def: "fuse-box" } },
    { kind: "guard-post", x: DEPOT_SPOTS.doorPost.x, y: DEPOT_SPOTS.doorPost.y, angle: -Math.PI / 2, params: { route: "round" } },
    { kind: "guard-post", x: DEPOT_SPOTS.watchPost.x, y: DEPOT_SPOTS.watchPost.y, angle: 0, params: { route: "watch" } },
    { kind: "guard-post", x: DEPOT_SPOTS.idlePost.x, y: DEPOT_SPOTS.idlePost.y, angle: Math.PI },
    // "round": into the hall, and back out to the post — half a second at each.
    { kind: "waypoint", x: DEPOT_SPOTS.inHall.x, y: DEPOT_SPOTS.inHall.y, angle: 0, params: { route: "round", order: 1, wait: 0.5 } },
    { kind: "waypoint", x: DEPOT_SPOTS.doorPost.x, y: DEPOT_SPOTS.doorPost.y, angle: 0, params: { route: "round", order: 2, wait: 0.5, look: -Math.PI / 2 } },
    // "watch": one stop at its post, looking east for as long as a test runs.
    { kind: "waypoint", x: DEPOT_SPOTS.watchPost.x, y: DEPOT_SPOTS.watchPost.y, angle: 0, params: { route: "watch", wait: 1000, look: true } },
    // "yard": from its post past the yard's lantern to the yard's far side and back — the first stop kept, looking east.
    { kind: "guard-post", x: DEPOT_SPOTS.beatPost.x, y: DEPOT_SPOTS.beatPost.y, angle: 0, params: { route: "yard" } },
    { kind: "waypoint", x: DEPOT_SPOTS.beatPost.x, y: DEPOT_SPOTS.beatPost.y, angle: 0, params: { route: "yard", order: 1, wait: 1000, look: true } },
    { kind: "waypoint", x: 28.5, y: 18.5, angle: 0, params: { route: "yard", order: 2 } },
  ],
};

export const DEPOT_MAP = parseMap(DEPOT);

export const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

type Point = { readonly x: number; readonly y: number };

export interface Depot {
  sim: Sim;
  thief: Soldier;
  st: HeistState;
  /** A guard at `post`, facing as the post does (its route is the post's). */
  guard(post: Point, name?: string): Soldier;
  door: DoorEntity;
  hallSwitch: SwitchEntity;
  yardSwitch: SwitchEntity;
  fuseBox: SwitchEntity;
}

/** A heist on the depot at night: a thief at `at` (the thieves' start by default), no guard until the test adds one. */
export function depot(opts: SimOptions = {}, at: Point = DEPOT_SPOTS.start): Depot {
  const sim = new Sim(DEPOT_MAP, { seed: 21, mode: "heist", ...opts });
  const thief = sim.addSoldier({ name: "Thief", team: HEIST_SIDE.Thieves, x: at.x, y: at.y });
  const posts = DEPOT.entities!.filter((p) => p.kind === "guard-post");
  const [hallSwitch, yardSwitch, fuseBox] = sim.world.all(SWITCH);
  return {
    sim,
    thief,
    st: heistOf(sim.state)!,
    guard(post, name = "Mason") {
      const aim = posts.find((p) => p.x === post.x && p.y === post.y)?.angle ?? 0;
      return sim.addSoldier({ name, team: HEIST_SIDE.Guards, isBot: true, x: post.x, y: post.y, aim });
    },
    door: sim.world.all(DOOR)[0]!,
    hallSwitch: hallSwitch!,
    yardSwitch: yardSwitch!,
    fuseBox: fuseBox!,
  };
}

/** Put a soldier somewhere at rest (a test's hand). */
export function put(s: Soldier, at: Point, aim = s.aim): void {
  s.x = at.x;
  s.y = at.y;
  s.vx = 0;
  s.vy = 0;
  s.aim = aim;
}

/**
 * Step for up to `seconds`, the thief given `command(i)` (idle when it gives none), until `done` says so (checked
 * after each tick). The events of the run, each with its tick.
 */
export function play(sim: Sim, seconds: number, done: (() => boolean) | null = null, commands: (i: number) => ReadonlyMap<number, Command> = () => new Map()): Logged[] {
  const out: Logged[] = [];
  const n = ticks(seconds);
  for (let i = 0; i < n; i++) {
    sim.step(letGo(sim, commands(i)));
    for (const e of sim.log) out.push({ ...(e as SimEvent), at: sim.state.tick });
    if (done?.()) break;
  }
  return out;
}

/** Walk `s` toward `to` this tick (a command: at a run, or — `walk` — walking, silent), easing in over the last half metre. */
export function toward(s: Soldier, to: Point, walk = false): Command {
  const dx = to.x - s.x;
  const dy = to.y - s.y;
  const d = Math.hypot(dx, dy);
  if (d < 0.05) return cmd({ aimAngle: s.aim });
  const k = Math.min(1, d / 0.5);
  return cmd({ moveX: (dx / d) * k, moveY: (dy / d) * k, aimAngle: Math.atan2(dy, dx), buttons: walk ? BUTTON.Walk : 0 });
}

export const dist = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);
