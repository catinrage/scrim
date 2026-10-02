/**
 * ANCHOR CONTRACT (soldier ↔ effects): where the muzzle and the ejection port
 * of the weapon in a soldier's hands are, in world space, with the direction
 * a flash or a tracer leaves along (muzzle) and a casing is thrown (port:
 * out to the right, a little up and back). Derived from the item's anchors
 * (its look's model's, client/looks; its hold, holds.ts) and the rig pose the soldier
 * system publishes every frame (in body space: rig/space.ts takes it to the
 * world, draw scale included); without a pose (a soldier the rig has not
 * drawn yet, tests, a server) they fall back to the weapon at its ready
 * hold along the aim (grip ~0.3 m ahead at ~1.4 m, muzzle ~0.95 m out).
 *
 * magAnchor(): the magazine well, where a spent magazine drops on a reload.
 * The same signature for all three:
 *
 *   muzzleAnchor(soldier)                   the weapon in hand, the live pose (livePose(soldier.id))
 *   muzzleAnchor(soldier, weapon, aim)      `weapon`: the live pose if it holds that weapon, else the
 *                                           ready hold along `aim`
 *   muzzleAnchor(soldier, weapon, aim, pose) a given pose (null: always the ready hold)
 *   muzzleAnchor(…, pose, out)              written into `out` (no allocation), which is returned
 *
 * Pure apart from reading the live-pose table the soldier system fills.
 */
import { wielded } from "../../sim/items/inventory";
import type { ItemId } from "../../sim/items/types";
import { FALLBACK_ITEM, itemAnchors, lookOf } from "../looks";
import type { RigPose } from "./body";
import { holdFor, weaponPoint, type WeaponGeometry, type WPoint } from "./holds";
import { toBody, worldDir, worldPoint } from "./space";
import type { KnownSoldier } from "../../sim/known";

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

/** The pose the soldier system drew for this soldier last frame, in body space (undefined: none yet). */
export const livePose = (soldierId: number): RigPose | undefined => LIVE.get(soldierId);

/** Soldier system only: publish (or, with null, forget) a soldier's pose. */
export function publishPose(soldierId: number, pose: RigPose | null): void {
  if (pose) LIVE.set(soldierId, pose);
  else LIVE.delete(soldierId);
}

/** Soldier system only: forget every pose (restart). */
export const clearPoses = (): void => LIVE.clear();

/** What the anchors need of a soldier (a full Soldier will do: its inventory says what is in hand). */
export type Holder = Pick<KnownSoldier, "id" | "x" | "y" | "aim"> & Partial<Pick<KnownSoldier, "items" | "hand">>;

/** What is in the soldier's hands, as its anchors are found: an item with a look, else the fallback's (FALLBACK_ITEM). */
function inHand(soldier: Holder): ItemId {
  const it = soldier.items && soldier.hand !== undefined ? wielded({ items: soldier.items, hand: soldier.hand }) : undefined;
  return it && itemAnchors(it.def) ? it.def : FALLBACK_ITEM;
}

/**
 * An item's anchors — in the mode the soldier's own one is in, when it holds that item (a suppressor on or off moves
 * the muzzle); an item without them (no look) stands in with the fallback's.
 */
function anchorsFor(weapon: ItemId, soldier: Holder): WeaponGeometry {
  const it = soldier.items && soldier.hand !== undefined ? wielded({ items: soldier.items, hand: soldier.hand }) : undefined;
  const mode = it && it.def === weapon ? it.mode : undefined;
  return itemAnchors(weapon, mode) ?? itemAnchors(FALLBACK_ITEM)!;
}

function anchorAt(
  soldier: Holder,
  weapon: ItemId,
  aim: number,
  pose: RigPose | null | undefined,
  point: (g: WeaponGeometry) => WPoint,
  side: (yaw: number, pitch: number) => [number, number, number],
  out?: Anchor,
): Anchor {
  // Worked out in body space (the rig's), then taken to the world (rig/space.ts).
  const w = pose?.weapon;
  const g = anchorsFor(weapon, soldier);
  let at: { x: number; y: number; z: number };
  let dir: [number, number, number];
  if (w && w.id === weapon) {
    at = weaponPoint(w.origin, w.yaw, w.pitch, point(g));
    dir = side(w.yaw, w.pitch);
  } else {
    // No pose for that weapon: it sits at its ready hold (the rig's pose standing still), along the aim.
    const hold = holdFor(lookOf(weapon) ? weapon : FALLBACK_ITEM);
    const c = Math.cos(aim);
    const s = Math.sin(aim);
    const x = toBody(soldier.x);
    const y = toBody(soldier.y);
    const origin = { x: x + c * hold.forward - s * hold.right, y: y + s * hold.forward + c * hold.right, z: hold.up };
    at = weaponPoint(origin, aim, 0, point(g));
    dir = side(aim, 0);
  }
  const p = worldPoint(at);
  const [dx, dy, dz] = worldDir(dir[0], dir[1], dir[2]);
  const a = out ?? { x: 0, y: 0, z: 0, dirX: 0, dirY: 0, dirZ: 0 };
  a.x = p.x;
  a.y = p.y;
  a.z = p.z;
  a.dirX = dx;
  a.dirY = dy;
  a.dirZ = dz;
  return a;
}

/** Each model's muzzle point, made once (asked every shot, and every frame for a flashlight). */
const MUZZLES = new WeakMap<WeaponGeometry, WPoint>();
function muzzlePoint(g: WeaponGeometry): WPoint {
  let p = MUZZLES.get(g);
  if (!p) MUZZLES.set(g, (p = { x: g.muzzle, y: 0, z: g.bore }));
  return p;
}
const portPoint = (g: WeaponGeometry): WPoint => g.port;
const wellPoint = (g: WeaponGeometry): WPoint => g.magWell;
const down = (): [number, number, number] => [0, 0, -1];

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
export function muzzleAnchor(soldier: Holder, weapon: ItemId = inHand(soldier), aim = soldier.aim, pose: RigPose | null | undefined = livePose(soldier.id), out?: Anchor): Anchor {
  return anchorAt(soldier, weapon, aim, pose, muzzlePoint, along, out);
}

/** The ejection port of the weapon in hand: where a casing appears, and the way it is thrown. */
export function ejectAnchor(soldier: Holder, weapon: ItemId = inHand(soldier), aim = soldier.aim, pose: RigPose | null | undefined = livePose(soldier.id), out?: Anchor): Anchor {
  return anchorAt(soldier, weapon, aim, pose, portPoint, ejectDir, out);
}

/**
 * The magazine well of the weapon in hand: where a spent magazine leaves the
 * gun on a reload (`reload` stage magOut), falling straight down. For a
 * shotgun, its loading port.
 */
export function magAnchor(soldier: Holder, weapon: ItemId = inHand(soldier), aim = soldier.aim, pose: RigPose | null | undefined = livePose(soldier.id), out?: Anchor): Anchor {
  return anchorAt(soldier, weapon, aim, pose, wellPoint, down, out);
}
