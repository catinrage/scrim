/**
 * The `vehicle` entity kind (docs/design/foundation.md §3.8; docs/tracks/vehicles.md): a pickup, a Humvee — later a
 * tank — as its definition says (VEHICLES, content/vehicles.ts). One kind for all of them: no per-id code.
 *
 *  - **Boarding**: E near its hull gets in (its kind's InteractDef: within the definition's `reach` of the hull) —
 *    at the wheel if nobody drives it, else the free seat nearest the soldier; E again gets out by that seat's door
 *    (sim/seats/seats.ts). Its number keys move the crew between seats; the driver's command drives it
 *    (sim/vehicles/drive-control.ts), the gunner's aims its mounts as an emplacement's.
 *  - **Its tick** (the control phase, after the soldiers): seats held by nobody empty; with nobody at the wheel it
 *    rolls to a stop; it belongs to its crew's team (its placement's with nobody aboard); unmanned mounts run their
 *    cycle out and cool; its drive moves it (sim/vehicles/drive.ts), then it meets the world (collide.ts); a crash
 *    hurts, a fire burns it down (harm.ts); its crew follow their seats. Its engine off, the throttle does nothing
 *    (switches.ts).
 *  - **Its lights**: lit, its headlamps are a lamp the dark rule reads (switches.ts `headlampOf`).
 *  - **As a body**: a box from the floor to its height (bullets, blasts, rockets, mines) — a car's low bonnet and bed
 *    to theirs (`HullDef.sections`: sim/world/steps.ts) —, its hull's armour by the face a blow strikes (PROFILES); a
 *    box soldiers walk round and hulls collide with (LAYER.Blocker), whole.
 */
import * as smath from "../../core/smath";
import { tileRange } from "../collision";
import { ITEMS, VEHICLES } from "../content";
import type { SimContext, SimRead } from "../context";
import type { ItemUids } from "../items/inventory";
import { recoverAccuracy } from "../items/spread";
import type { EntityPlacement } from "../map-placements";
import { placementTeam } from "../map-placements";
import { coolMount, newMount } from "../seats/mount";
import { canSit, placeInSeat, seatHeld, takeSeat } from "../seats/seats";
import { teamOfGroup } from "../teams/teams";
import { TICK_DT } from "../types";
import { gone, LAYER, PHASE, type BodyShape, type EntityKindDef } from "../world/entity";
import { circleOut, obb, obbDistance, obbOverlap, tileOut } from "../world/obb";
import { solidBox } from "../world/blockers";
import { stepsOf } from "../world/steps";
import { collide, hullOf } from "./collide";
import { releaseDrive } from "./drive-control";
import { DRIVES, FIRM } from "./drive";
import { burn, crashHarm, damageVehicle } from "./harm";
import { overDeep, sinkInDeep, wadeUnder } from "./sink";
import { headlampOf } from "./switches";
import { VEHICLE_LIGHTS, VEHICLE_STATE, type GroundShare, type VehicleDef, type VehicleEntity } from "./types";
import type { Known, KnownSoldier } from "../known";

/** The farthest any vehicle is boarded from, centre to soldier (m): each definition's own reach is tested in `can`. */
const BOARD_REACH = 5;
/** A hull faster than this (m/s) takes two steps a tick: its path is never more than ~0.2 m a step. */
const SUBSTEP_SPEED = 12.5;

const shapes = new Map<string, BodyShape>();

/** Its body: the hull's box, from the floor to its height — each section to its own (sim/world/steps.ts) —, under its armour's profile. */
function bodyOf(def: VehicleDef): BodyShape {
  let s = shapes.get(def.id);
  if (!s) {
    const h = def.hull;
    const steps = stepsOf(h.length, h.height, h.sections);
    const box = { shape: "box", r: h.length / 2, hw: h.width / 2, z0: 0, z1: h.height, profile: def.profile } as const;
    s = steps ? { ...box, steps } : box;
    shapes.set(def.id, s);
  }
  return s;
}

const hull = obb();

/** How far soldier `s` is from the hull of `e` (m; 0 inside). */
export function toHull(e: Readonly<Known<VehicleEntity>>, s: Readonly<Pick<KnownSoldier, "x" | "y">>): number {
  return obbDistance(hullOf(e, VEHICLES.get(e.def), hull), s.x, s.y);
}

/**
 * Hull `e` stands: not blown up — which makes a wreck of it, and takes it out of the world. Its hit points are its
 * crew's to know (sim/field-groups.ts): of a hull whose hit points a client was not told, that it is there says so.
 */
const stands = (e: Known<VehicleEntity>): boolean => !gone(e) && (e.hp === undefined || e.hp > 0);

export const VEHICLE: EntityKindDef<VehicleEntity> = {
  id: "vehicle",
  phase: PHASE.Control,
  layers: LAYER.Body | LAYER.Interact | LAYER.Blocker,
  extent: (e) => smath.hypot(VEHICLES.get(e.def).hull.length, VEHICLES.get(e.def).hull.width) / 2,
  interpolate: true,
  roundScoped: false,
  step: stepVehicle,
  body: (e) => (stands(e) ? bodyOf(VEHICLES.get(e.def)) : null),
  damage: damageVehicle,
  crew: (e) => VEHICLES.get(e.def),
  mass: (e) => VEHICLES.get(e.def).mass,
  lamp: headlampOf,
  interact: {
    reach: BOARD_REACH,
    hold: 0,
    prompt: "enter",
    can: (_ctx, s, e) => canSit(s) && stands(e) && boardingSeat(e, s) >= 0 && toHull(e, s) <= VEHICLES.get(e.def).reach,
    use: (ctx, s, e) => void takeSeat(ctx, s, e, boardingSeat(e, s)),
  },
};

const door = { x: 0, y: 0 };

/** The seat E puts `s` in: the wheel when it is free, else the free seat whose door is nearest (-1: all taken). */
export function boardingSeat(e: Readonly<Known<VehicleEntity>>, s: Readonly<Pick<KnownSoldier, "x" | "y">>): number {
  const def = VEHICLES.get(e.def);
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < def.seats.length; i++) {
    if (e.seats[i] !== -1) continue;
    const seat = def.seats[i]!;
    if (seat.control === "drive") return i;
    const p = seat.exit ?? seat.at;
    const c = smath.cos(e.angle);
    const n = smath.sin(e.angle);
    door.x = e.x + c * p.x - n * p.y;
    door.y = e.y + n * p.x + c * p.y;
    const d = smath.hypot(door.x - s.x, door.y - s.y);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/** Who sits at its wheel (-1: nobody). */
export function driverOf(e: Readonly<Known<VehicleEntity>>, def: VehicleDef = VEHICLES.get(e.def)): number {
  for (let i = 0; i < def.seats.length; i++) if (def.seats[i]!.control === "drive") return e.seats[i]!;
  return -1;
}

/** One tick of a vehicle, after the soldiers (who wrote its input). */
function stepVehicle(ctx: SimContext, e: VehicleEntity): void {
  const def = VEHICLES.get(e.def);
  let crewed = -1;
  for (let i = 0; i < def.seats.length; i++) if (seatHeld(ctx, e, i) && crewed < 0) crewed = e.seats[i]!;
  // Nobody at the wheel: it rolls to a stop on its handbrake.
  const driver = driverOf(e, def);
  if (driver < 0) releaseDrive(e);
  // Whose it is: its crew's, else its placement's.
  const crew = crewed >= 0 ? ctx.world.soldier(crewed) : undefined;
  e.team = crew ? crew.team : e.home;
  e.owner = driver >= 0 ? driver : crewed;
  stepMounts(ctx, e, def);
  e.crash = 0;
  // At rest with nobody at the wheel (parked): nothing moves it but what runs into it, which sees to that itself.
  if (driver < 0 && e.vx === 0 && e.vy === 0 && e.spin === 0) {
    e.slip = 0;
    burn(ctx, e, def);
    return;
  }
  // Its drive, in two steps when fast; then the world it meets.
  const n = smath.hypot(e.vx, e.vy) > SUBSTEP_SPEED ? 2 : 1;
  const dt = TICK_DT / n;
  let hardest = 0;
  // Its engine not running, the throttle asked pulls nothing (what was asked stays in the record: its brakes show).
  const asked = e.throttle;
  if (!e.engine) e.throttle = 0;
  for (let k = 0; k < n; k++) {
    DRIVES[def.drive.kind]!(e, def.drive, dt, groundUnder(ctx, e, def));
    e.x += e.vx * dt;
    e.y += e.vy * dt;
    const crash = collide(ctx, e, def);
    if (crash.speed > hardest) {
      hardest = crash.speed;
      crashHarm(ctx, e, def, crash);
    }
    if (e.dead) break;
  }
  e.throttle = asked;
  if (e.dead) return;
  e.crash = hardest;
  // Into deep water: it stalls and is lost, its crew bailing out (sim/vehicles/sink.ts).
  if (sinkInDeep(ctx, e, def)) return;
  burn(ctx, e, def);
  if (e.dead) return;
  // Its crew go where their seats went.
  for (let i = 0; i < def.seats.length; i++) {
    const s = e.seats[i]! >= 0 ? ctx.world.soldier(e.seats[i]!) : undefined;
    if (!s || !s.alive || s.seat !== e.id) continue;
    placeInSeat(s, e, def, i);
    ctx.world.touch(s);
  }
}

/** What the floor under the middle of `e` does to its drive (`WheeledDrive.ground`: firm where it names nothing). */
function groundUnder(ctx: SimRead, e: VehicleEntity, def: VehicleDef): GroundShare {
  const wading = wadeUnder(ctx, e);
  if (wading) return wading;
  const ground = def.drive.ground;
  return ground ? (ground[ctx.map.floorSurface(Math.floor(e.x), Math.floor(e.y))] ?? FIRM) : FIRM;
}

/** Its mounts: one nobody works runs its cycle out; what is not firing cools, manned or not. */
function stepMounts(ctx: SimContext, e: VehicleEntity, def: VehicleDef): void {
  for (let i = 0; i < e.mounts.length; i++) {
    const m = e.mounts[i]!;
    const item = ITEMS.get(m.item.def);
    let gunner = -1;
    for (let k = 0; k < def.seats.length; k++) if (def.seats[k]!.mounts.includes(i) && e.seats[k]! >= 0) gunner = e.seats[k]!;
    if (gunner < 0) {
      m.fireCooldown = Math.max(0, m.fireCooldown - TICK_DT);
      recoverAccuracy(m, item, TICK_DT, false, m.item);
    }
    coolMount(ctx, gunner, m);
  }
}

/** A fresh vehicle record of `def` at (x, y) facing `angle`, belonging to team `home` (-1: nobody). */
function fields(def: VehicleDef, x: number, y: number, angle: number, home: number, uids: ItemUids) {
  return {
    x,
    y,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    angle,
    owner: -1,
    team: home,
    seats: def.seats.map(() => -1),
    mounts: def.mounts.map((m) => newMount(uids, m, angle)),
    def: def.id,
    hp: def.hp,
    throttle: 0,
    steerIn: 0,
    handbrake: true,
    horn: false,
    steer: 0,
    spin: 0,
    slip: 0,
    state: VEHICLE_STATE.Fine,
    home,
    lastBy: -1,
    lastSource: "",
    crash: 0,
    struck: [] as number[],
    // Its lights as they always were until someone switches them; its engine off until someone starts it.
    lights: VEHICLE_LIGHTS.Auto as VehicleEntity["lights"],
    engine: false,
  };
}

/**
 * A vehicle of `def` where placement `p` stands, facing its angle, for the team its spawn group is (none: anyone's);
 * its id from the map's range (`World.place`), its mounts' items from `uids`.
 */
export function placeVehicle(ctx: SimContext, p: EntityPlacement, def: VehicleDef, uids: ItemUids = ctx.state): VehicleEntity {
  const group = placementTeam(p);
  const home = group === null ? -1 : teamOfGroup(ctx.state, group);
  return ctx.world.place(VEHICLE, fields(def, p.x, p.y, p.angle, home, uids));
}

/** A vehicle of `def` put down at (x, y) facing `angle` (the sandbox's Spawn): nobody's, the next id. */
export function spawnVehicle(ctx: SimContext, def: VehicleDef, x: number, y: number, angle: number, home = -1): VehicleEntity {
  return ctx.world.spawn(VEHICLE, fields(def, x, y, angle, home, ctx.state));
}

const room = obb();
const other = obb();
const push = { nx: 0, ny: 0, depth: 0 };
const ids: number[] = [];

/**
 * Is there room for a hull of `def` at (x, y) facing `angle`: no solid tile under it (nor the map's edge), no prop,
 * no other hull or wreck, no living soldier?
 */
export function roomForHull(ctx: SimRead, def: VehicleDef, x: number, y: number, angle: number): boolean {
  room.x = x;
  room.y = y;
  room.angle = angle;
  room.hl = def.hull.length / 2;
  room.hw = def.hull.width / 2;
  const reach = smath.hypot(room.hl, room.hw);
  const tx0 = Math.floor(x - reach);
  const tx1 = Math.floor(x + reach);
  const ty0 = Math.floor(y - reach);
  const ty1 = Math.floor(y + reach);
  // No hull fits at a place, or at a heading, that is none (sim/collision.ts `tileRange`: its tile loop would never end).
  if (!tileRange(tx0, tx1, ty0, ty1) || !Number.isFinite(angle)) return false;
  // Not afloat: a hull put down over deep water would only sink (sim/vehicles/sink.ts).
  if (overDeep(ctx, { x, y })) return false;
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      if (ctx.map.heightAt(tx, ty) > def.hull.clearance && tileOut(room, tx, ty, 15, push)) return false;
    }
  }
  for (const o of ctx.map.obstacles) if (smath.hypot(o.x - x, o.y - y) < reach + o.r && circleOut(room, o.x, o.y, o.r, push)) return false;
  for (const id of ctx.world.near(x, y, reach, LAYER.Blocker | LAYER.Body, ids)) {
    const s = ctx.world.soldier(id);
    if (s) {
      if (s.alive && !s.hidden && circleOut(room, s.x, s.y, s.radius, push)) return false;
      continue;
    }
    const e = ctx.world.get(id);
    if (e && solidBox(e, other) && obbOverlap(room, other, push)) return false;
  }
  return true;
}

/** The vehicle definition a map placement kind stands for ("humvee" → the Humvee), if any. */
export const vehicleFor = (placement: string): VehicleDef | undefined => VEHICLES.all.find((d) => d.placement === placement);
