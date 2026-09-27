/**
 * ANCHOR CONTRACT (soldier ↔ effects): where the muzzle and the ejection port
 * of the weapon in a soldier's hands are, in world space, with the direction
 * a flash or a tracer leaves along (muzzle) and a casing is thrown (port:
 * out to the right, a little up and back). Derived from the weapon geometry
 * (holds.ts, from sim/weapons-data's hold styles) and the rig pose the soldier
 * system publishes every frame; without a pose (a soldier the rig has not
 * drawn yet, tests, a server) they fall back to the weapon at its ready
 * hold along the aim (grip ~0.3 m ahead at ~1.3 m, muzzle beyond it).
 *
 *   muzzleAnchor(soldier)          → the live pose (livePose(soldier.id))
 *   muzzleAnchor(soldier, pose)    → a given pose; null forces the fallback
 *
 * Pure apart from reading the live-pose table the soldier system fills.
 */
import type { Soldier } from "../../sim/state";
import { activeWeapon } from "../../sim/soldiers";
import type { WeaponId } from "../../sim/types";
import type { RigPose } from "./body";
import { holdFor, WEAPON_GEOMETRY, weaponPoint, type WPoint } from "./holds";

export interface Anchor {
  x: number;
  y: number;
  z: number;
  /** Unit direction (world, z up). */
  dirX: number;
  dirY: number;
  dirZ: number;
}

const LIVE = new Map<number, RigPose>();

/** The pose the soldier system drew for this soldier last frame (undefined: none yet). */
export const livePose = (soldierId: number): RigPose | undefined => LIVE.get(soldierId);

/** Soldier system only: publish (or, with null, forget) a soldier's pose. */
export function publishPose(soldierId: number, pose: RigPose | null): void {
  if (pose) LIVE.set(soldierId, pose);
  else LIVE.delete(soldierId);
}

/** Soldier system only: forget every pose (restart). */
export const clearPoses = (): void => LIVE.clear();

function anchorAt(soldier: Soldier, pose: RigPose | null | undefined, point: (id: WeaponId) => WPoint, side: (yaw: number, pitch: number) => [number, number, number]): Anchor {
  const w = pose?.weapon;
  if (w && w.id) {
    const p = point(w.id);
    const at = weaponPoint(w.origin, w.yaw, w.pitch, p);
    const [dx, dy, dz] = side(w.yaw, w.pitch);
    return { x: at.x, y: at.y, z: at.z, dirX: dx, dirY: dy, dirZ: dz };
  }
  // No pose: the weapon at its ready hold (the rig's pose standing still), pointing along the aim.
  const id = activeWeapon(soldier);
  const hold = holdFor(id);
  const c = Math.cos(soldier.aim);
  const s = Math.sin(soldier.aim);
  const origin = { x: soldier.x + c * hold.forward - s * hold.right, y: soldier.y + s * hold.forward + c * hold.right, z: hold.up };
  const at = weaponPoint(origin, soldier.aim, 0, point(id));
  const [dx, dy, dz] = side(soldier.aim, 0);
  return { x: at.x, y: at.y, z: at.z, dirX: dx, dirY: dy, dirZ: dz };
}

const along = (yaw: number, pitch: number): [number, number, number] => [Math.cos(yaw) * Math.cos(pitch), Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch)];

/** Casings leave to the right, a little up and back. */
function ejectDir(yaw: number, pitch: number): [number, number, number] {
  const rx = -Math.sin(yaw);
  const ry = Math.cos(yaw);
  const fx = Math.cos(yaw) * Math.cos(pitch);
  const fy = Math.sin(yaw) * Math.cos(pitch);
  const x = rx * 0.85 - fx * 0.25;
  const y = ry * 0.85 - fy * 0.25;
  const z = 0.45 + Math.sin(pitch) * 0.3;
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
}

/** The muzzle of the weapon in hand: where the flash and tracer start, and the barrel's direction. */
export function muzzleAnchor(soldier: Soldier, pose: RigPose | null | undefined = livePose(soldier.id)): Anchor {
  return anchorAt(soldier, pose, (id) => ({ x: WEAPON_GEOMETRY[id].muzzle, y: 0, z: WEAPON_GEOMETRY[id].bore }), along);
}

/** The ejection port of the weapon in hand: where a casing appears, and the way it is thrown. */
export function ejectAnchor(soldier: Soldier, pose: RigPose | null | undefined = livePose(soldier.id)): Anchor {
  return anchorAt(soldier, pose, (id) => WEAPON_GEOMETRY[id].port, ejectDir);
}
