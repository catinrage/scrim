/**
 * A vehicle's lights and engine (the owner's ask, 2026-10-16): the vehicle's own state, whoever drives it — a driver
 * who gets out leaves them as they are, the next one finds them so —, seen and heard by everyone near it.
 *
 * - **Lights** (F at the wheel: on foot F is the flashlight's; in a driver's seat it is the vehicle's). Until anyone
 *   has pressed it, as they always were: lit after dark (`LIGHTS_FROM`) while someone is aboard; then off or on, by
 *   day or night, aboard or not. Lit, its headlamps are a lamp the dark rule reads (sim/dark-sight.ts: a kind's lamp,
 *   one cone from its nose): whoever stands in the beam shows in the dark; unlit, nobody does.
 * - **Engine** (its key at the wheel, or the throttle: a fresh press of W or S with the engine off starts it). A fresh
 *   vehicle's is off. Switched on, it runs at once (its starter heard cranking over it: the look's); off, the throttle
 *   does nothing — it rolls to a stop on its brakes and friction, steering still —, and it is silent. Its lights may burn
 *   with the engine off.
 */
import * as smath from "../../core/smath";
import { VEHICLES } from "../content";
import type { SimContext, SimRead } from "../context";
import type { Known } from "../known";
import type { SimRules } from "../state";
import { lampCone } from "../lamps/cone";
import type { KindLamp } from "../world/entity";
import { VEHICLE_LIGHTS, type VehicleEntity } from "./types";

export const VEHICLE_SWITCH = {
  /** The headlamps' cone as the dark rule weighs it: dipped (rad), its core's and soft edge's half-angles (rad) — the beams drawn (client/renderers/vehicle.ts BEAM). */
  pitch: 0.045,
  inner: 0.14,
  outer: 0.56,
} as const;

/** Lights left to themselves (VEHICLE_LIGHTS.Auto) are lit from this dark (rules.dark: 0 day .. 1 night), while someone is aboard. */
export const LIGHTS_FROM = 0.45;

/** Are its headlamps lit now: switched on, or left to themselves after dark with someone aboard? */
export function lightsLit(rules: Readonly<Pick<SimRules, "dark">>, e: Readonly<Pick<Known<VehicleEntity>, "lights" | "seats">>): boolean {
  if (e.lights === VEHICLE_LIGHTS.On) return true;
  if (e.lights === VEHICLE_LIGHTS.Off) return false;
  return rules.dark >= LIGHTS_FROM && e.seats.some((id) => id >= 0);
}

/** Soldier `by` at the wheel of `e` flips its lights: on if they are dark now, off if lit. False: it has none. */
export function switchLights(ctx: SimContext, e: VehicleEntity, by: number): boolean {
  if (!VEHICLES.get(e.def).headlight) return false;
  const on = !lightsLit(ctx.state.rules, e);
  e.lights = on ? VEHICLE_LIGHTS.On : VEHICLE_LIGHTS.Off;
  ctx.emit("vehicleSwitch", { soldierId: by, entityId: e.id, def: e.def, what: "lights", on, x: e.x, y: e.y });
  return true;
}

/** Soldier `by` at the wheel of `e` switches its engine `on` or off. Nothing when it already is. */
export function switchEngine(ctx: SimContext, e: VehicleEntity, by: number, on: boolean): void {
  if (e.engine === on) return;
  e.engine = on;
  ctx.emit("vehicleSwitch", { soldierId: by, entityId: e.id, def: e.def, what: "engine", on, x: e.x, y: e.y });
}

/** Its headlamps as a lamp the dark rule reads (`EntityKindDef.lamp`): one cone from its nose while lit; null dark. */
export function headlampOf(ctx: SimRead, e: Known<VehicleEntity>): KindLamp | null {
  const h = VEHICLES.get(e.def).headlight;
  if (!h || !lightsLit(ctx.state.rules, e)) return null;
  const c = smath.cos(e.angle);
  const s = smath.sin(e.angle);
  return { x: e.x + c * h.x, y: e.y + s * h.x, z: h.z, radius: h.reach, cone: lampCone(e.angle, VEHICLE_SWITCH.pitch, VEHICLE_SWITCH.inner, VEHICLE_SWITCH.outer) };
}
