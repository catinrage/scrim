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
 * Same signature as the effects track's stand-in (client/systems/effects-anchors.ts),
 * so switching over is a change of import path:
 *
 *   muzzleAnchor(soldier)                   the weapon in hand, the live pose (livePose(soldier.id))
 *   muzzleAnchor(soldier, weapon, aim)      `weapon`: the live pose if it holds that weapon, else the
 *                                           ready hold along `aim`
 *   muzzleAnchor(soldier, weapon, aim, pose) a given pose (null: always the ready hold)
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

/** What the anchors need of a soldier (a full Soldier will do). */
export type Holder = Pick<Soldier, "id" | "x" | "y" | "aim"> & Partial<Pick<Soldier, "activeSlot" | "slots" | "grenadeKind">>;

function inHand(soldier: Holder): WeaponId {
  return soldier.slots && soldier.activeSlot !== undefined && soldier.grenadeKind ? activeWeapon(soldier as Soldier) : "carbine";
}

function anchorAt(
  soldier: Holder,
  weapon: WeaponId,
  aim: number,
  pose: RigPose | null | undefined,
  point: (id: WeaponId) => WPoint,
  side: (yaw: number, pitch: number) => [number, number, number],
): Anchor {
  const w = pose?.weapon;
  if (w && w.id === weapon) {
    const at = weaponPoint(w.origin, w.yaw, w.pitch, point(weapon));
    const [dx, dy, dz] = side(w.yaw, w.pitch);
    return { x: at.x, y: at.y, z: at.z, dirX: dx, dirY: dy, dirZ: dz };
  }
  // No pose for that weapon: it sits at its ready hold (the rig's pose standing still), along the aim.
  const hold = holdFor(weapon);
  const c = Math.cos(aim);
  const s = Math.sin(aim);
  const origin = { x: soldier.x + c * hold.forward - s * hold.right, y: soldier.y + s * hold.forward + c * hold.right, z: hold.up };
  const at = weaponPoint(origin, aim, 0, point(weapon));
  const [dx, dy, dz] = side(aim, 0);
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
export function muzzleAnchor(soldier: Holder, weapon: WeaponId = inHand(soldier), aim = soldier.aim, pose: RigPose | null | undefined = livePose(soldier.id)): Anchor {
  return anchorAt(soldier, weapon, aim, pose, (id) => ({ x: WEAPON_GEOMETRY[id].muzzle, y: 0, z: WEAPON_GEOMETRY[id].bore }), along);
}

/** The ejection port of the weapon in hand: where a casing appears, and the way it is thrown. */
export function ejectAnchor(soldier: Holder, weapon: WeaponId = inHand(soldier), aim = soldier.aim, pose: RigPose | null | undefined = livePose(soldier.id)): Anchor {
  return anchorAt(soldier, weapon, aim, pose, (id) => WEAPON_GEOMETRY[id].port, ejectDir);
}
