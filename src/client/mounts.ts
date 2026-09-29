/**
 * Mounts as the client sees them (sim/seats/; docs/tracks/emplacements.md): where a crewed entity's gun is this frame
 * — its pivot, and where it points, blended between ticks (the Interpolator keeps each mount under `mountKey`) — and
 * points on it. Its models are drawn at the soldiers' scale (client/rig/space.ts), so a point on the gun (its frame,
 * body units) lands in the world as the drawn gun has it, and the gunner's hands (body space) meet its grips.
 * The emplacement renderer, the soldier system's seated pose and the effects (a mounted gun's muzzle, its brass) read it.
 */
import { EMPLACEMENTS } from "../sim/content";
import { pivotOf } from "../sim/seats/mount";
import { seatWeapon } from "../sim/seats/seats";
import type { Sim } from "../sim/sim";
import type { Soldier } from "../sim/state";
import type { EmplacementEntity } from "../sim/seats/types";
import type { WPoint } from "./rig/holds";
import { DRAW_SCALE } from "./rig/space";
import { mountKey, type Interpolator, type Pose } from "./interpolate";
import { EMPLACEMENT_LOOKS, type EmplacementLook, type MountLook } from "./looks/emplacement-looks";

/** A mount this frame: its pivot (world; `z` its height), where it points (rad) and how far off its aim point is (m). */
export interface MountFrame {
  x: number;
  y: number;
  z: number;
  yaw: number;
  aimDist: number;
}

export const mountFrame = (): MountFrame => ({ x: 0, y: 0, z: 0, yaw: 0, aimDist: 0 });

const blend: Pose = { x: 0, y: 0, z: 0, angle: 0 };
const pivot = { x: 0, y: 0 };

/** Mount `index` of `e` this frame (`alpha`: the frame between ticks), into `out`. */
export function mountAt(e: EmplacementEntity, index: number, interp: Interpolator, alpha: number, out: MountFrame): MountFrame {
  const def = EMPLACEMENTS.get(e.def).mounts[index]!;
  const m = e.mounts[index]!;
  pivotOf(e, def, pivot);
  interp.pose(mountKey(e.id, index), pivot.x, pivot.y, m.aimDist, m.yaw, alpha, blend);
  out.x = pivot.x;
  out.y = pivot.y;
  out.z = def.at.z;
  out.yaw = blend.angle;
  out.aimDist = blend.z;
  return out;
}

/** A point `p` on a gun at `f` pitched `pitch` (its frame, body units: x along the barrel, y right, z up) in the world. */
export function onGun(f: Readonly<MountFrame>, p: Readonly<WPoint>, pitch = 0, out = { x: 0, y: 0, z: 0 }): { x: number; y: number; z: number } {
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const fx = p.x * cp - p.z * sp;
  const fz = p.x * sp + p.z * cp;
  const c = Math.cos(f.yaw);
  const s = Math.sin(f.yaw);
  out.x = f.x + (c * fx - s * p.y) * DRAW_SCALE.xy;
  out.y = f.y + (s * fx + c * p.y) * DRAW_SCALE.xy;
  out.z = f.z + fz * DRAW_SCALE.z;
  return out;
}

/** A direction `d` in a gun's frame at `f` in the world (unit). */
export function gunDir(f: Readonly<MountFrame>, d: Readonly<WPoint>, pitch = 0): { x: number; y: number; z: number } {
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const fx = d.x * cp - d.z * sp;
  const fz = d.x * sp + d.z * cp;
  const c = Math.cos(f.yaw);
  const s = Math.sin(f.yaw);
  const x = c * fx - s * d.y;
  const y = s * fx + c * d.y;
  const l = Math.hypot(x, y, fz) || 1;
  return { x: x / l, y: y / l, z: fz / l };
}

/** An emplacement's look and its mount `index`'s (undefined: none). */
export function mountLook(def: string, index: number): { look: EmplacementLook; mount: MountLook } | undefined {
  const look = EMPLACEMENT_LOOKS.find(def);
  const mount = look?.mounts[index];
  return look && mount ? { look, mount } : undefined;
}

/** What the soldier system hands the rig for a seated soldier: its hands on the mount's grips (body space). */
export interface SeatedHands {
  left: { x: number; y: number; z: number };
  right: { x: number; y: number; z: number };
}

export const seatedHands = (): SeatedHands => ({ left: { x: 0, y: 0, z: 0 }, right: { x: 0, y: 0, z: 0 } });

const hands = mountFrame();

/**
 * Where soldier `s`'s hands go while it mans a gun (null: it mans nothing, or the mount has no look): the mount's grips
 * this frame, in body space (client/rig/space.ts), into `out`.
 */
export function handsOnMount(sim: Sim, s: Readonly<Soldier>, interp: Interpolator, alpha: number, out: SeatedHands): SeatedHands | null {
  const seat = seatWeapon(sim, s);
  const looks = seat ? mountLook((seat.e as EmplacementEntity).def, seat.index) : undefined;
  if (!seat || !looks) return null;
  mountAt(seat.e as EmplacementEntity, seat.index, interp, alpha, hands);
  const [l, r] = looks.mount.grips;
  toBodyPoint(onGun(hands, l, 0, out.left));
  toBodyPoint(onGun(hands, r, 0, out.right));
  return out;
}

/** A world point into body space, in place. */
function toBodyPoint(p: { x: number; y: number; z: number }): void {
  p.x /= DRAW_SCALE.xy;
  p.y /= DRAW_SCALE.xy;
  p.z /= DRAW_SCALE.z;
}

/** Mount `index` of `e` as the sim has it now (no blending: an event's own tick), into `out`. */
export function mountNow(e: EmplacementEntity, index: number, out: MountFrame): MountFrame {
  const def = EMPLACEMENTS.get(e.def).mounts[index]!;
  const m = e.mounts[index]!;
  pivotOf(e, def, pivot);
  out.x = pivot.x;
  out.y = pivot.y;
  out.z = def.at.z;
  out.yaw = m.yaw;
  out.aimDist = m.aimDist;
  return out;
}

/** The emplacement and the mount a hand event came from (`mountId`, and the item it fired), or null. */
export function eventMount(sim: Sim, mountId: number | undefined, item: string): { e: EmplacementEntity; index: number } | null {
  if (mountId === undefined) return null;
  const e = sim.world.get(mountId) as EmplacementEntity | undefined;
  if (!e || !Array.isArray(e.mounts)) return null;
  const index = e.mounts.findIndex((m) => m.item.def === item);
  return index >= 0 ? { e, index } : null;
}
