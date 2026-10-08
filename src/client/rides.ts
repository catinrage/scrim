/**
 * Riders astride a vehicle's seats out in the open (a quad's rider and pillion: its look's `riders`, client/looks/
 * vehicles/looks.ts): what the soldier system hands the rig for one (rig/ride.ts) — the hull's heading, the saddle's
 * height, its boots' rests, its lean into a turn, how far its hips swivel —, and where a rider's hands hold the grips,
 * turned with the steering (client/mounts.ts `handsOnMount` asks here). Each is laid off the rider's own drawn place by
 * its seat's offsets, so the legs and the arms always meet the body; the vehicle renderer publishes how its body rides
 * this frame (`publishRide`: its bob and its pop over bumps, the bars' steering) for its riders to ride along with it.
 */
import { VEHICLES } from "../sim/content";
import type { Known, KnownSoldier } from "../sim/known";
import type { VehicleEntity } from "../sim/vehicles/types";
import { VEHICLE } from "../sim/vehicles/vehicle";
import { forwardSpeed } from "../sim/vehicles/drive";
import type { SimView } from "../sim/view";
import type { Interpolator, Pose } from "./interpolate";
import { VEHICLE_LOOKS } from "./looks/vehicle-looks";
import type { RiderLook } from "./looks/vehicles/looks";
import { BODY, type RideInput } from "./rig/body";
import { DRAW_SCALE } from "./rig/space";
import type { MutV3 } from "./rig/vec";
import type { WPoint } from "./rig/holds";

/** How a vehicle's body rides this frame, as its renderer drew it: how high it is off its springs (m), the bars' turn (rad). */
interface Riding {
  z: number;
  steer: number;
}

const riding = new Map<number, Riding>();

/** Vehicle `id`'s body rides `z` m off its rest this frame, its bars turned `steer` rad (the vehicle renderer's word). */
export function publishRide(id: number, z: number, steer: number): void {
  let r = riding.get(id);
  if (!r) riding.set(id, (r = { z: 0, steer: 0 }));
  r.z = z;
  r.steer = steer;
}

/** Vehicle `id` is gone (the renderer forgets it). */
export const forgetRide = (id: number): void => void riding.delete(id);

/** The most a rider leans into a turn (rad). */
const LEAN_MOST = 0.3;

const hull: Pose = { x: 0, y: 0, z: 0, angle: 0 };
const self: Pose = { x: 0, y: 0, z: 0, angle: 0 };

/** The seat `s` rides astride, its look and its hull (null: it rides none in the open). */
function seatOf(sim: SimView, s: Readonly<KnownSoldier>): { e: Known<VehicleEntity>; rider: RiderLook; at: WPoint } | null {
  if (!s.alive || s.seat < 0) return null;
  const e = sim.world.get(s.seat);
  if (e?.kind !== VEHICLE.id) return null;
  const v = e as Known<VehicleEntity>;
  const rider = VEHICLE_LOOKS.find(v.def)?.riders?.[s.seatIndex];
  const at = VEHICLES.get(v.def).seats[s.seatIndex]?.at;
  return rider && at ? { e: v, rider, at } : null;
}

/** Where (world) the point `p` of the hull's frame is, laid off the rider drawn at `self` (its seat at `at`), `z` up: into `out`, in body space. */
function offRider(p: WPoint, at: WPoint, heading: number, z: number, out: MutV3): MutV3 {
  const dx = p.x - at.x;
  const dy = p.y - at.y;
  const c = Math.cos(heading);
  const n = Math.sin(heading);
  out.x = (self.x + c * dx - n * dy) / DRAW_SCALE.xy;
  out.y = (self.y + n * dx + c * dy) / DRAW_SCALE.xy;
  out.z = (p.z + z) / DRAW_SCALE.z;
  return out;
}

/**
 * The rig's ride for soldier `s` this frame (body space, into `out`), or null: it rides nothing astride. The rider is
 * drawn where the soldier system blends it (`interp`, `alpha`); the hull's heading is its own blend.
 */
export function rideOf(sim: SimView, s: Readonly<KnownSoldier>, interp: Interpolator, alpha: number, out: RideInput): RideInput | null {
  const seat = seatOf(sim, s);
  if (!seat) return null;
  const { e, rider, at } = seat;
  interp.pose(e.id, e.x, e.y, e.z, e.angle, alpha, hull);
  interp.pose(s.id, s.x, s.y, s.crouch, s.aim, alpha, self);
  const z = riding.get(e.id)?.z ?? 0;
  out.heading = hull.angle;
  out.swivel = rider.swivel;
  out.pelvis = (rider.pelvis + z) / DRAW_SCALE.z;
  offRider(rider.feet[0], at, hull.angle, z, out.footL).z += BODY.ankleHeight;
  offRider(rider.feet[1], at, hull.angle, z, out.footR).z += BODY.ankleHeight;
  out.hunch = rider.hunch;
  // Into the turn: as hard as it turns (its speed × its turn rate), as far as its seat leans it.
  const lean = Math.max(-LEAN_MOST, Math.min(LEAN_MOST, rider.lean * forwardSpeed(e) * e.spin));
  out.side = Math.sin(lean) * (BODY.shoulderHeight - BODY.pelvisHeight);
  return out;
}

/** A fresh ride for the rig to be written into (`rideOf`). */
export const rideInput = (): RideInput => ({ heading: 0, swivel: 0, pelvis: 0, footL: { x: 0, y: 0, z: 0 }, footR: { x: 0, y: 0, z: 0 }, hunch: 0, side: 0 });

const grip = { x: 0, y: 0, z: 0 };

/**
 * Where soldier `s`'s hands hold its seat's grips this frame (a quad's rider on its handlebars, turned with the
 * steering about the look's `bars`), in body space, into `out`; null: it rides with its own hands free (a pillion) or
 * rides nothing astride.
 */
export function rideGrips<H extends { left: MutV3; right: MutV3 }>(sim: SimView, s: Readonly<KnownSoldier>, interp: Interpolator, alpha: number, out: H): H | null {
  const seat = seatOf(sim, s);
  const grips = seat?.rider.grips;
  if (!seat || !grips) return null;
  const { e, at } = seat;
  const look = VEHICLE_LOOKS.find(e.def);
  interp.pose(e.id, e.x, e.y, e.z, e.angle, alpha, hull);
  interp.pose(s.id, s.x, s.y, s.crouch, s.aim, alpha, self);
  const shown = riding.get(e.id);
  const turn = shown?.steer ?? e.steer;
  const bars = look?.bars;
  for (const [hand, p] of [[out.left, grips[0]], [out.right, grips[1]]] as const) {
    // Turned with the bars about their column.
    const c = Math.cos(turn);
    const n = Math.sin(turn);
    const bx = bars?.x ?? 0;
    const by = bars?.y ?? 0;
    grip.x = bars ? bx + c * (p.x - bx) - n * (p.y - by) : p.x;
    grip.y = bars ? by + n * (p.x - bx) + c * (p.y - by) : p.y;
    grip.z = p.z;
    offRider(grip, at, hull.angle, shown?.z ?? 0, hand);
  }
  return out;
}
