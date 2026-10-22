/**
 * The drone's clamp (docs/tracks/drone.md): Fire, pressed while it flies with a pilot, lets go of a grenade — one of
 * the `bombs` it carries (the clamp is its magazine: never spent under the sandbox's No reloads, `rules.noReloads`),
 * one every `dropEvery` s — which falls from under it with the drone's own speed and goes off
 * where it first strikes (the definition's projectile: the HE's blast on an impact fuze, sim/projectiles/). Its owner
 * is the pilot (the kill is theirs), its item the grenade (the kill feed's icon). `dropArc` is where one let go of now
 * would strike: the pilot's reticle (the same physics, sim/projectiles/motion-bounce.ts `predictArc`).
 */
import { PROJECTILES } from "../content";
import type { SimContext } from "../context";
import type { GameMap } from "../game-map";
import { bounceOf, predictArc, type ArcPrediction } from "../projectiles/motion-bounce";
import { trySpawnProjectile as spawnProjectile } from "../projectiles/projectile";
import type { Soldier } from "../state";
import { TICK_DT } from "../types";
import { droneEvent } from "./drone";
import type { DroneDef, DroneEntity } from "./types";

/** How far under the airframe the clamp holds the grenade (m). */
export const CLAMP_DROP = 0.16;
/** The longest fall predicted (s): from its highest, a grenade is down in under two. */
const FALL_HORIZON = 4;

/** The tick's drop: the clamp's cooldown runs; Fire's press lets one go if it has one and may. */
export function dropStep(ctx: SimContext, e: DroneEntity, def: DroneDef, pilot: Soldier): void {
  e.dropIn = Math.max(0, e.dropIn - TICK_DT);
  if (!e.drop) return;
  e.drop = false;
  if (e.dropIn > 0) return;
  if (e.bombs <= 0) {
    droneEvent(ctx, e, "empty", pilot.id);
    return;
  }
  if (!ctx.state.rules.noReloads) e.bombs--;
  e.dropIn = def.dropEvery;
  const p = spawnProjectile(ctx, {
    def: def.bomb,
    item: def.bombItem,
    owner: pilot.id,
    team: pilot.team,
    x: e.x,
    y: e.y,
    z: e.z - CLAMP_DROP,
    vx: e.vx,
    vy: e.vy,
    vz: Math.min(0, e.vz),
    spinRate: 3,
    angle: e.angle,
  });
  if (p) droneEvent(ctx, e, "drop", pilot.id, p.id);
}

/**
 * Where a grenade of `def` let go of now from (x, y, z) at (vx, vy) would fall and strike (the map alone): its path
 * and its end.
 */
export function dropArc(map: GameMap, def: DroneDef, x: number, y: number, z: number, vx: number, vy: number): ArcPrediction {
  const bomb = PROJECTILES.get(def.bomb);
  return predictArc(map, { x, y, z: z - CLAMP_DROP, vx, vy, vz: 0, resting: false }, bounceOf(bomb), FALL_HORIZON, true);
}
