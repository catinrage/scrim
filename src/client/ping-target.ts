/**
 * What a ping at a point of the screen is on (the command says; the sim decides what it becomes: sim/pings.ts): an
 * enemy the local player can see under the pointer — its body, at chest height —, else something E acts on (a weapon
 * on the floor or a rack, a crate, a gun, a drone's table, a vehicle) within its reach of the floor point, else the
 * floor point itself.
 */
import type { Point } from "./camera";
import type { SimView } from "../sim/view";
import { hostile } from "../sim/teams/teams";
import { LAYER } from "../sim/world/entity";
import { kindOf } from "../sim/world/kinds";
import type { KnownSoldier } from "../sim/known";

/** How near the pointer's chest-height point a body counts as under it (m). */
export const BODY_PICK = 0.9;
/** How near the floor point a thing counts as under it (m): at least this, at most THING_PICK_MAX, else its reach. */
export const THING_PICK = 0.8;
export const THING_PICK_MAX = 3;

/** The command's ping spot: where, and what it is on (-1: nothing). */
export interface PingSpot {
  readonly x: number;
  readonly y: number;
  readonly target: number;
}

const near: number[] = [];

/**
 * The spot for a ping by `me` at the screen point that falls on `floor` (z 0) and `chest` (a body's chest height):
 * the nearest enemy `sees` says the player sees, the nearest thing E acts on, or the floor point.
 */
export function pingSpot(sim: SimView, me: KnownSoldier, floor: Point, chest: Point, sees: (s: KnownSoldier) => boolean): PingSpot {
  const st = sim.state;
  let body: KnownSoldier | null = null;
  let best = BODY_PICK;
  for (const s of st.soldiers) {
    if (!s.alive || s.hidden || !hostile(st, me, s)) continue;
    const d = Math.hypot(s.x - chest.x, s.y - chest.y);
    if (d <= best && sees(s)) {
      body = s;
      best = d;
    }
  }
  if (body) return { x: body.x, y: body.y, target: body.id };
  let thing: { x: number; y: number; id: number } | null = null;
  let bestThing = Infinity;
  for (const id of sim.world.near(floor.x, floor.y, THING_PICK_MAX, LAYER.Interact, near)) {
    const e = sim.world.get(id);
    if (!e) continue;
    const kind = kindOf(e);
    if (!kind.interact) continue;
    const d = Math.hypot(e.x - floor.x, e.y - floor.y);
    const reach = Math.min(THING_PICK_MAX, Math.max(THING_PICK, kind.extent(e)));
    if (d <= reach && d < bestThing) {
      thing = { x: e.x, y: e.y, id: e.id };
      bestThing = d;
    }
  }
  return thing ? { x: thing.x, y: thing.y, target: thing.id } : { x: floor.x, y: floor.y, target: -1 };
}
