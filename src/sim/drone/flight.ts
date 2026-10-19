/**
 * One tick of a drone (docs/tracks/drone.md), in the control phase after the soldiers — its pilot's stick, height and
 * drop were written by the fly control in the soldiers' stage (sim/drone/fly.ts):
 *
 *   launch: spin up on the spot (`spinUp` s), then climb straight up (sideways only once clear of every block);
 *   fly:    at its height as its pilot's stick asks — with inertia: it closes on the asked speed at `response` 1/s,
 *           pushing at most `accel` m/s² and leaning into the push (`ax`, `ay`: the client tilts it) — turning to
 *           face where its pilot points; its link checked (sim/drone/link.ts), its camera looking (spot.ts) and its
 *           clamp dropping (drop.ts); let go (no pilot), it flies home;
 *   home:   back over its home spot at its height, slowing as it nears it; then
 *   land:   straight down onto it — at a station, back on the pad (docked: gone from the world); a kit's lies there
 *           switched off (idle) until E picks it up (or it is cleared away after IDLE_TIME): set-down.ts;
 *   fall:   out of the sky, spinning, until it breaks on what is under it; then
 *   wreck:  smoking on the ground for `wreckTime` s.
 *
 * Flying drains its battery: flat, or its link lost, a kit's sets itself down where it is, a station's falls
 * (set-down.ts). It never leaves the map, and flies above every block (3 m), roof and crown: its height is at least
 * `minAlt` once it has climbed.
 */
import { angleDiff, wrapAngle } from "../../core/math";
import * as smath from "../../core/smath";
import { DRONES } from "../content";
import type { SimContext } from "../context";
import type { GameMap } from "../game-map";
import { groundUnder } from "../roofs";
import { TICK_DT } from "../types";
import { droneEvent, flying, LEG, pilotOf } from "./drone";
import { dropStep } from "./drop";
import { escortStep } from "./escort";
import { setFeedMode } from "./feed";
import { linkOf, linkView, radioReach } from "./link";
import { setDown } from "./set-down";
import { spotStep } from "./spot";
import { dock } from "./station";
import type { DroneDef, DroneEntity } from "./types";

/** Above this (m) it may move sideways: clear of every block (3 m) and pole top it could meet climbing. */
export const CLEAR_HEIGHT = 3.4;
/** s a kit's drone lies switched off before it is cleared away. */
export const IDLE_TIME = 90;
/** The controller's height in a kneeling pilot's hands (m), and standing at a table: where the link starts. */
export const CONTROLLER_Z = { kneel: 0.85, stand: 1.15 } as const;
/** How quickly the height closes on the one it holds (1/s). */
const HOLD = 2.4;
/** How far from the map's edge it keeps (m). */
const EDGE = 1;

const link = linkView();

export function stepDrone(ctx: SimContext, e: DroneEntity): void {
  delete e.healTarget;
  const def = DRONES.get(e.def);
  // Its feed's night vision (or thermal) goes off once nobody flies it (back to the soldier, or its link gone).
  if ((e.nv || e.thermal) && !pilotOf(ctx, e)) setFeedMode(e, "off");
  if (flying(e.mode)) {
    const had = e.battery > 0;
    e.battery = Math.max(0, e.battery - TICK_DT);
    // Flat as it flies: a kit's sets itself down where it is (on what it has left), a station's falls (set-down.ts).
    if (had && e.battery <= 0) {
      setDown(ctx, e, "flat");
      if (!flying(e.mode)) return;
    }
  }
  if (def.escort && (e.mode === "launch" || e.mode === "fly")) return escortStep(ctx, e, def);
  switch (e.mode) {
    case "launch":
      return launch(ctx, e, def);
    case "fly":
      return fly(ctx, e, def);
    case "home":
      return home(ctx, e, def);
    case "land":
      return land(ctx, e, def);
    case "idle":
      return idle(ctx, e);
    case "fall":
      return fall(ctx, e, def);
    case "wreck":
      return wreck(ctx, e, def);
  }
}

function launch(ctx: SimContext, e: DroneEntity, def: DroneDef): void {
  e.timer += TICK_DT;
  // Nothing drops while it climbs.
  e.drop = false;
  const pilot = pilotOf(ctx, e);
  if (pilot) keepLink(ctx, e, def);
  if (e.mode !== "launch") return;
  // Let go before it is up: back down onto its spot (still over it: it lands at once).
  if (!pilot && e.timer >= def.spinUp) {
    goHome(ctx, e);
    return home(ctx, e, def);
  }
  if (e.timer < def.spinUp) {
    e.ax = 0;
    e.ay = 0;
    return;
  }
  // Up; sideways as the stick asks once clear of the blocks.
  const clear = e.z > CLEAR_HEIGHT;
  push(ctx.map, e, def, clear && pilot ? e.stickX * def.speed : 0, clear && pilot ? e.stickY * def.speed : 0);
  climbTo(e, def, e.alt);
  turn(e, def, pilot ? e.face : e.angle);
  if (e.z >= e.alt - 0.25) e.mode = "fly";
}

function fly(ctx: SimContext, e: DroneEntity, def: DroneDef): void {
  const pilot = pilotOf(ctx, e);
  if (!pilot) {
    goHome(ctx, e);
    return home(ctx, e, def);
  }
  keepLink(ctx, e, def);
  if (e.mode !== "fly") return;
  flyMotion(ctx.map, e, def);
  dropStep(ctx, e, def, pilot);
  spotStep(ctx, e, def, pilot);
}

/**
 * How a flown drone moves in a tick, as its pilot's stick, wheel and aim asked (the fly control wrote them): toward the
 * asked speed with its inertia, to the height it holds, turning to face where it is pointed. Nothing is in its way but
 * the map's edge, so its pilot's client takes the same tick with its own commands (sim/predict.ts).
 */
export function flyMotion(map: GameMap, e: DroneEntity, def: DroneDef): void {
  push(map, e, def, e.stickX * def.speed, e.stickY * def.speed);
  climbTo(e, def, e.alt);
  turn(e, def, e.face);
}

/** Let go: it flies back to its home spot at its height. */
export function goHome(ctx: SimContext, e: DroneEntity): void {
  if (e.mode !== "fly" && e.mode !== "launch") return;
  e.mode = "home";
  e.stickX = 0;
  e.stickY = 0;
  e.drop = false;
  e.signal = 0;
  e.beyond = 0;
  droneEvent(ctx, e, "home");
}

function home(ctx: SimContext, e: DroneEntity, def: DroneDef): void {
  const dx = e.homeX - e.x;
  const dy = e.homeY - e.y;
  const d = smath.hypot(dx, dy);
  // Toward home, slowing to a stop over it (and no faster than it can brake: v² = 2·a·d, at half its push).
  const want = Math.min(def.speed * 0.85, Math.sqrt(def.accel * d), d * 1.6);
  push(ctx.map, e, def, d > 1e-6 ? (dx / d) * want : 0, d > 1e-6 ? (dy / d) * want : 0);
  climbTo(e, def, Math.max(def.minAlt, Math.min(e.alt, def.cruise)));
  if (d > 1.5) turn(e, def, smath.atan2(dy, dx));
  if (d <= def.landNear && smath.hypot(e.vx, e.vy) < 0.6) {
    e.mode = "land";
    droneEvent(ctx, e, "descend");
  }
}

function land(ctx: SimContext, e: DroneEntity, def: DroneDef): void {
  // Held over the spot, straight down, slower near the ground.
  push(ctx.map, e, def, (e.homeX - e.x) * 2, (e.homeY - e.y) * 2);
  const floor = e.homeZ + LEG;
  const above = e.z - floor;
  const rate = def.landSpeed * Math.min(1, Math.max(0.3, above / 2));
  e.vz = -rate;
  e.z = Math.max(floor, e.z - rate * TICK_DT);
  if (e.z > floor + 1e-6) return;
  e.vz = 0;
  e.vx = 0;
  e.vy = 0;
  e.ax = 0;
  e.ay = 0;
  if (e.station >= 0 && dock(ctx, e)) return;
  e.mode = "idle";
  e.timer = 0;
  // Down: a kit's drone lies there switched off until E picks it up (sim/drone/set-down.ts), whoever it is.
  droneEvent(ctx, e, "land");
}

function idle(ctx: SimContext, e: DroneEntity): void {
  e.timer += TICK_DT;
  if (e.timer < IDLE_TIME) return;
  droneEvent(ctx, e, "gone");
  ctx.world.remove(e, "expired");
}

function fall(ctx: SimContext, e: DroneEntity, def: DroneDef): void {
  e.vz -= def.gravity * TICK_DT;
  // Its rotors windmilling: the air slows its drift a little.
  e.vx *= 1 - 0.5 * TICK_DT;
  e.vy *= 1 - 0.5 * TICK_DT;
  e.x = clampTo(e.x + e.vx * TICK_DT, EDGE, ctx.map.w - EDGE);
  e.y = clampTo(e.y + e.vy * TICK_DT, EDGE, ctx.map.h - EDGE);
  // What it comes down on (sim/roofs.ts): a block's top, the floor — or a roof it was over as the tick began. Its
  // height before this tick's fall: a tick's fall can carry it through the roof's plane, and it must not fall through.
  const floor = groundUnder(ctx.map, Math.floor(e.x), Math.floor(e.y), e.z) + LEG * 0.5;
  e.z += e.vz * TICK_DT;
  e.angle = wrapAngle(e.angle + e.spin * TICK_DT);
  e.ax = 0;
  e.ay = 0;
  if (e.z > floor) return;
  e.z = floor;
  e.vx = 0;
  e.vy = 0;
  e.vz = 0;
  e.mode = "wreck";
  e.timer = 0;
  droneEvent(ctx, e, "crash", e.downedBy);
}

function wreck(ctx: SimContext, e: DroneEntity, def: DroneDef): void {
  e.timer += TICK_DT;
  if (e.timer < def.wreckTime) return;
  droneEvent(ctx, e, "gone");
  ctx.world.remove(e, "expired");
}

/**
 * The link to its pilot this tick: how clear (`signal`), and beyond its reach for `lostAfter` s the link is lost: a
 * kit's sets itself down, a station's falls (set-down.ts).
 */
function keepLink(ctx: SimContext, e: DroneEntity, def: DroneDef): void {
  const pilot = pilotOf(ctx, e);
  if (!pilot) return;
  const z = e.station >= 0 ? CONTROLLER_Z.stand : CONTROLLER_Z.kneel;
  linkOf(ctx.map, def, pilot.x, pilot.y, z, e.x, e.y, e.z, link, radioReach(ctx.state.env));
  e.signal = link.quality;
  e.beyond = link.distance > link.reach ? e.beyond + TICK_DT : 0;
  if (e.beyond >= def.lostAfter) setDown(ctx, e, "lost");
}

/** Close on velocity (wx, wy) with its response, pushing at most its `accel`; move; keep off the map's edge. */
function push(map: GameMap, e: DroneEntity, def: DroneDef, wx: number, wy: number): void {
  let ax = (wx - e.vx) * def.response;
  let ay = (wy - e.vy) * def.response;
  const a = smath.hypot(ax, ay);
  if (a > def.accel) {
    ax *= def.accel / a;
    ay *= def.accel / a;
  }
  e.vx += ax * TICK_DT;
  e.vy += ay * TICK_DT;
  e.ax = ax;
  e.ay = ay;
  const x = clampTo(e.x + e.vx * TICK_DT, EDGE, map.w - EDGE);
  const y = clampTo(e.y + e.vy * TICK_DT, EDGE, map.h - EDGE);
  if (x !== e.x + e.vx * TICK_DT) e.vx = 0;
  if (y !== e.y + e.vy * TICK_DT) e.vy = 0;
  e.x = x;
  e.y = y;
}

/** Toward height `alt` at its climb rate at most. */
function climbTo(e: DroneEntity, def: DroneDef, alt: number): void {
  const vz = Math.max(-def.climb, Math.min(def.climb, (alt - e.z) * HOLD));
  e.vz = vz;
  e.z += vz * TICK_DT;
}

/** Turn toward `want` at its yaw rate. */
function turn(e: DroneEntity, def: DroneDef, want: number): void {
  const d = angleDiff(e.angle, want);
  const max = def.yawRate * TICK_DT;
  e.angle = wrapAngle(Math.abs(d) <= max ? want : e.angle + Math.sign(d) * max);
}

const clampTo = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
