/**
 * What hurts a vehicle and what it does then (docs/tracks/vehicles.md "Damage"):
 *
 *  - A blow (after its hull's armour: PROFILES, by the face it strikes) takes hit points off; each is a `vehicleHit`
 *    (the client's sparks and clangs). Those inside take `occupants.blast` of an explosive blow the hull took.
 *  - Under `states.smoking` of its hit points it smokes, under `states.burning` it burns — its fire taking
 *    `states.burnRate` of them a second, so it burns down and blows up (`vehicleState` as each starts).
 *  - At 0 it blows up (`vehicleWrecked`): everyone aboard takes `occupants.wreck`, the living are thrown out by the
 *    doors; its explosion's blast; a wreck in its place (sim/vehicles/wreck.ts).
 *  - A crash hurts it past `crash.speed` (a `crush` blow), and those inside past `occupants.crash` (riders in the open
 *    too, on one whose riders sit there: `occupants.open`, a quad).
 */
import * as smath from "../../core/smath";
import { VEHICLES } from "../content";
import type { SimContext } from "../context";
import { applyDamage } from "../damage/damage";
import type { DamageInfo } from "../damage/types";
import { setOff } from "../projectiles/payloads";
import { leaveSeat } from "../seats/seats";
import { TICK_DT } from "../types";
import type { Crash } from "./collide";
import { crewOrOwner } from "./collide";
import { VEHICLE_STATE, type VehicleDef, type VehicleEntity, type VehicleState } from "./types";
import { placeWreck } from "./wreck";

/** A hit slower than this (m/s) is a touch: no `vehicleCrash`, no harm. */
export const CRASH_FELT = 1.5;

/** A blow landed on vehicle `e` (its armour has had its say): the hit points it took. */
export function damageVehicle(ctx: SimContext, e: VehicleEntity, info: DamageInfo): number {
  if (e.dead || e.hp <= 0) return 0;
  const def = VEHICLES.get(e.def);
  const dealt = Math.min(e.hp, Math.max(0, info.damage));
  e.hp -= dealt;
  if (info.attackerId >= 0) {
    e.lastBy = info.attackerId;
    e.lastSource = info.source;
  }
  ctx.emit("vehicleHit", {
    entityId: e.id,
    def: e.def,
    attackerId: info.attackerId,
    source: info.source,
    damage: dealt,
    hpLeft: e.hp,
    x: info.x,
    y: info.y,
    z: info.z,
    angle: info.angle,
    damageType: info.type,
  });
  // A blast on the hull shakes those inside: they take a share of it.
  if (info.type === "explosive" && dealt > 0) hurtInside(ctx, e, def, Math.round(dealt * def.occupants.blast), info);
  settle(ctx, e, def);
  return dealt;
}

/**
 * Each soldier inside takes `damage` of a blow's kind (the hull's crash, a blast's share) — and, `open`, every rider out
 * in the open too (a crash on a quad: `OccupantHarm.open`).
 */
function hurtInside(ctx: SimContext, e: VehicleEntity, def: VehicleDef, damage: number, info: Pick<DamageInfo, "attackerId" | "source" | "type" | "angle">, open = false): void {
  if (damage <= 0) return;
  for (let i = 0; i < def.seats.length; i++) {
    const id = e.seats[i]!;
    if (id < 0 || (!def.seats[i]!.inside && !open)) continue;
    const s = ctx.world.soldier(id);
    if (!s || !s.alive) continue;
    applyDamage(ctx, id, { attackerId: info.attackerId, source: info.source, damage, angle: info.angle, x: s.x, y: s.y, z: 1, type: info.type, penetration: 1, byId: e.id, fromAbove: false });
  }
}

/** Its state for its hit points now: it only ever gets worse (`vehicleState` as it does); at 0 it blows up. */
function settle(ctx: SimContext, e: VehicleEntity, def: VehicleDef): void {
  const share = e.hp / def.hp;
  const next: VehicleState = share <= def.states.burning ? VEHICLE_STATE.Burning : share <= def.states.smoking ? VEHICLE_STATE.Smoking : VEHICLE_STATE.Fine;
  if (next > e.state) {
    e.state = next;
    ctx.emit("vehicleState", { entityId: e.id, def: e.def, state: next, x: e.x, y: e.y });
  }
  if (e.hp <= 0) blowUp(ctx, e, def);
}

/** One tick of a fire: it burns the hull down (and blows it up at 0). */
export function burn(ctx: SimContext, e: VehicleEntity, def: VehicleDef): void {
  if (e.state !== VEHICLE_STATE.Burning || e.hp <= 0) return;
  e.hp = Math.max(0, e.hp - def.states.burnRate * def.hp * TICK_DT);
  if (e.hp <= 0) blowUp(ctx, e, def);
}

/** A crash this tick (the hardest of it): the hull hurt past its speed, those inside past theirs, the other hull too. */
export function crashHarm(ctx: SimContext, e: VehicleEntity, def: VehicleDef, crash: Readonly<Crash>): void {
  // A touch (leaning on a wall, a nudge) is no crash.
  if (crash.speed < CRASH_FELT) return;
  ctx.emit("vehicleCrash", { entityId: e.id, def: e.def, x: crash.x, y: crash.y, speed: crash.speed, what: crash.what, with: crash.with });
  const other = crash.what === "vehicle" ? (ctx.world.get(crash.with) as VehicleEntity | undefined) : undefined;
  const angle = smath.atan2(crash.y - e.y, crash.x - e.x);
  const by = other?.kind === e.kind ? crewOrOwner(other) : -1;
  hurtHull(ctx, e, def, crash.speed, by, other?.kind === e.kind ? other.def : "world", angle, crash);
  // The other hull (it will not see this crash itself: they are apart now).
  if (other && other.kind === e.kind) hurtHull(ctx, other, VEHICLES.get(other.def), crash.speed, crewOrOwner(e), e.def, angle + Math.PI, crash);
}

function hurtHull(ctx: SimContext, e: VehicleEntity, def: VehicleDef, speed: number, by: number, source: string, angle: number, at: Readonly<Crash>): void {
  if (e.dead) return;
  const inside = Math.round((speed - def.occupants.crash) * def.occupants.perSpeed);
  if (inside > 0) hurtInside(ctx, e, def, inside, { attackerId: by, source, type: "crush", angle }, def.occupants.open === true);
  const damage = Math.round((speed - def.crash.speed) * def.crash.perSpeed);
  if (damage <= 0 || e.dead) return;
  applyDamage(ctx, e.id, { attackerId: by, source, damage, angle, x: at.x, y: at.y, z: 0.6, type: "crush", penetration: 1, byId: -1, fromAbove: false });
}

/**
 * It blows up: `vehicleWrecked`; everyone aboard takes its wreck's harm and the living are thrown out by the doors;
 * it leaves the world, its explosion goes off where it was, and a wreck takes its place.
 */
function blowUp(ctx: SimContext, e: VehicleEntity, def: VehicleDef): void {
  if (e.dead) return;
  e.hp = 0;
  ctx.emit("vehicleWrecked", { entityId: e.id, def: e.def, x: e.x, y: e.y, angle: e.angle, by: e.lastBy, source: e.lastSource });
  for (let i = 0; i < def.seats.length; i++) {
    const id = e.seats[i]!;
    const s = id >= 0 ? ctx.world.soldier(id) : undefined;
    if (!s || !s.alive) continue;
    // The blow goes out from the hull's middle through its seat (one killed is flung away from it); dead centre, forward.
    const angle = smath.hypot(s.x - e.x, s.y - e.y) > 1e-6 ? smath.atan2(s.y - e.y, s.x - e.x) : e.angle;
    applyDamage(ctx, id, { attackerId: e.lastBy, source: def.id, damage: def.occupants.wreck, angle, x: s.x, y: s.y, z: 1, type: "explosive", penetration: 1, byId: e.id, fromAbove: false });
    if (s.alive && s.seat === e.id) leaveSeat(ctx, s, "gone");
  }
  ctx.world.remove(e, "wrecked");
  setOff(ctx, { id: e.id, owner: e.lastBy, team: e.team, item: def.id, x: e.x, y: e.y, z: 0.5, def: def.id }, def.explosion);
  // Its wreck, once the blast has gone (it is what is left, not something the blast hits).
  placeWreck(ctx, e, def);
}
