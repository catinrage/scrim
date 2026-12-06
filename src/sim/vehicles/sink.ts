/**
 * A vehicle in the river (sim/water.ts): through shallow water it drives slowed (`WADE_GROUND`); one whose middle runs
 * into deep water stalls and is lost — `vehicleSunk`, its crew bailing out into the water, and it is gone.
 */
import type { SimContext, SimRead } from "../context";
import { leaveSeat } from "../seats/seats";
import { WATER } from "../map-types";
import { waterAt, WATER_RULES } from "../water";
import type { GroundShare, VehicleDef, VehicleEntity } from "./types";

/** Shallow water under a hull: what it leaves of the drive's top speed and grip, and how much more it slides. */
export const WADE_GROUND: GroundShare = { top: WATER_RULES.vehicleWade, grip: 0.8, drift: 0.15 };

/** The water under the middle of `e`, as its drive feels it: wading (`WADE_GROUND`), else null (dry, or deep: it sinks). */
export function wadeUnder(ctx: SimRead, e: { readonly x: number; readonly y: number }): GroundShare | null {
  return waterAt(ctx.map, e.x, e.y) === WATER.Shallow ? WADE_GROUND : null;
}

/** Is the middle of `e` over deep water? */
export const overDeep = (ctx: SimRead, e: { readonly x: number; readonly y: number }): boolean => waterAt(ctx.map, e.x, e.y) === WATER.Deep;

/** `e` (of `def`) over deep water stalls and is lost, its crew bailing out: true when it sank (it is gone). */
export function sinkInDeep(ctx: SimContext, e: VehicleEntity, def: VehicleDef): boolean {
  if (e.dead || !overDeep(ctx, e)) return false;
  ctx.emit("vehicleSunk", { entityId: e.id, def: e.def, x: e.x, y: e.y, angle: e.angle });
  for (let i = 0; i < def.seats.length; i++) {
    const id = e.seats[i]!;
    const s = id >= 0 ? ctx.world.soldier(id) : undefined;
    if (s && s.alive && s.seat === e.id) leaveSeat(ctx, s, "gone");
  }
  ctx.world.remove(e, "sunk");
  return true;
}
