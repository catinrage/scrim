/**
 * FALLBACK weapon anchors (effects track). The soldier track owns
 * `client/rig/anchors.ts`, whose `muzzleAnchor` / `ejectAnchor` read the rig's
 * pose; until the lead switches the effects over at merge, these stand in with
 * the same names and shape: the aim direction × the weapon's barrel length at
 * about 1.1 m, and the ejection port a little behind the muzzle, throwing
 * brass to the soldier's right. Pure functions.
 */
import type { Soldier } from "../../sim/state";
import type { WeaponId } from "../../sim/types";

/** A point on the weapon in hand and the direction something leaves it (unit, world axes, z up). */
export interface Anchor {
  x: number;
  y: number;
  z: number;
  dirX: number;
  dirY: number;
  dirZ: number;
}

/** Where the barrel ends, from the soldier's centre along the aim (m). */
export const BARREL: Readonly<Record<WeaponId, number>> = {
  carbine: 0.8,
  scattergun: 0.82,
  longshot: 1.0,
  sidearm: 0.56,
  knife: 0.5,
  he: 0.35,
  flash: 0.35,
  smoke: 0.35,
};

/** Height of the gun in the hands (m). */
export const GUN_HEIGHT = 1.12;
/** The ejection port: this far back from the muzzle, this far to the right of the bore (m). */
const PORT_BACK: Readonly<Partial<Record<WeaponId, number>>> = { carbine: 0.42, scattergun: 0.4, longshot: 0.5, sidearm: 0.18 };
const PORT_RIGHT = 0.05;

type Holder = Pick<Soldier, "x" | "y" | "aim">;

/** The muzzle of `weapon` in `soldier`'s hands, aimed along `aim` (default: the soldier's). */
export function muzzleAnchor(soldier: Holder, weapon: WeaponId, aim = soldier.aim): Anchor {
  const c = Math.cos(aim);
  const s = Math.sin(aim);
  const len = BARREL[weapon];
  return { x: soldier.x + c * len, y: soldier.y + s * len, z: GUN_HEIGHT, dirX: c, dirY: s, dirZ: 0 };
}

/**
 * The ejection port of `weapon` and the way a casing leaves it: to the
 * soldier's right (x right, y down: right of the aim is (−sin, cos)), up, a
 * little back.
 */
export function ejectAnchor(soldier: Holder, weapon: WeaponId, aim = soldier.aim): Anchor {
  const c = Math.cos(aim);
  const s = Math.sin(aim);
  const along = BARREL[weapon] - (PORT_BACK[weapon] ?? 0.3);
  const rx = -s;
  const ry = c;
  const x = soldier.x + c * along + rx * PORT_RIGHT;
  const y = soldier.y + s * along + ry * PORT_RIGHT;
  const dx = rx * 0.85 - c * 0.2;
  const dy = ry * 0.85 - s * 0.2;
  const dz = 0.5;
  const n = Math.hypot(dx, dy, dz);
  return { x, y, z: GUN_HEIGHT + 0.04, dirX: dx / n, dirY: dy / n, dirZ: dz / n };
}
