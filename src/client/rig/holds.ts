/**
 * How each weapon is built and held (PLAN §5 "Arms"): its geometry in the
 * weapon frame (origin at the firing hand's grip, x along the barrel, y to
 * the right, z up — the same numbers the weapon shader draws), and where the
 * hold puts the grip relative to the body's aim frame. The HoldStyle comes
 * from sim/weapons-data.ts: rifles take the grip and a foregrip, the pistol
 * two hands, the knife one, a grenade the right hand with the left free.
 */
import { WEAPONS, type HoldStyle } from "../../sim/weapons-data";
import type { WeaponId } from "../../sim/types";

/** A point in the weapon frame (forward along the barrel, right, up). */
export interface WPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface WeaponGeometry {
  /** Back of the stock (or grip) and the muzzle, along the barrel. */
  readonly butt: number;
  readonly muzzle: number;
  /** Bore height above the grip point (the barrel sits over the hand). */
  readonly bore: number;
  /** Where the off hand holds it (rifles: the handguard or pump; pistol: wrapped round the grip). */
  readonly support: WPoint | null;
  /** Ejection port (casings leave to the right). */
  readonly port: WPoint;
  /** Magazine well (reloads), or the loading port for shells. */
  readonly magWell: WPoint;
  /** Charging handle, bolt handle or slide serrations (the reload's last stage). */
  readonly handle: WPoint;
  /** How far the pump, bolt or slide travels back (m). */
  readonly travel: number;
  /** Half the recoil kick (m) the gun comes back per shot. */
  readonly kick: number;
}

const P = (x: number, y: number, z: number): WPoint => ({ x, y, z });

export const WEAPON_GEOMETRY: Readonly<Record<WeaponId, WeaponGeometry>> = {
  carbine: {
    butt: -0.31,
    muzzle: 0.53,
    bore: 0.05,
    support: P(0.27, -0.005, 0.01),
    port: P(0.07, 0.03, 0.05),
    magWell: P(0.085, 0, -0.03),
    handle: P(-0.08, 0, 0.07),
    travel: 0.06,
    kick: 0.055,
  },
  scattergun: {
    butt: -0.34,
    muzzle: 0.63,
    bore: 0.05,
    support: P(0.27, 0, 0.0),
    port: P(0.06, 0.03, 0.05),
    magWell: P(0.1, 0, -0.02),
    handle: P(0.27, 0, 0.0),
    travel: 0.09,
    kick: 0.11,
  },
  longshot: {
    butt: -0.37,
    muzzle: 0.8,
    bore: 0.05,
    support: P(0.27, 0, 0.0),
    port: P(0.05, 0.03, 0.05),
    magWell: P(0.09, 0, -0.03),
    handle: P(0.02, 0.075, 0.05),
    travel: 0.09,
    kick: 0.12,
  },
  sidearm: {
    butt: -0.035,
    muzzle: 0.165,
    bore: 0.045,
    support: P(-0.005, -0.035, -0.015),
    port: P(0.06, 0.018, 0.05),
    magWell: P(0.0, 0, -0.06),
    handle: P(-0.01, 0, 0.05),
    travel: 0.045,
    kick: 0.06,
  },
  knife: {
    butt: -0.11,
    muzzle: 0.2,
    bore: 0.0,
    support: null,
    port: P(0.05, 0, 0),
    magWell: P(0, 0, 0),
    handle: P(0, 0, 0),
    travel: 0,
    kick: 0,
  },
  he: grenadeGeometry(),
  flash: grenadeGeometry(),
  smoke: grenadeGeometry(),
};

function grenadeGeometry(): WeaponGeometry {
  return {
    butt: -0.04,
    muzzle: 0.04,
    bore: 0.0,
    support: null,
    port: P(0, 0, 0.04),
    magWell: P(0, 0, 0),
    handle: P(0, -0.02, 0.05),
    travel: 0,
    kick: 0,
  };
}

/** Where the grip sits in the aim frame (forward, right, up from the floor) for the ready pose, by hold. */
export interface HoldPlacement {
  readonly forward: number;
  readonly right: number;
  readonly up: number;
  /** Shoulders turn this far right of the aim (a rifleman blades his stance). */
  readonly shoulderYaw: number;
  /** Hips (standing) turn this far right of the aim. */
  readonly stanceYaw: number;
  /** Feet at rest: bladed (rifle) or square. */
  readonly bladed: boolean;
  /** Where the free off hand rests when the weapon has no support point (aim frame). */
  readonly freeHand: WPoint;
  /** The barrel turns this far off the aim (knife: blade angled in). */
  readonly yawOffset: number;
}

export const HOLDS: Readonly<Record<HoldStyle, HoldPlacement>> = {
  rifle: { forward: 0.27, right: 0.115, up: 1.34, shoulderYaw: 0.36, stanceYaw: 0.5, bladed: true, freeHand: P(0.2, -0.2, 1.1), yawOffset: 0 },
  pistol: { forward: 0.47, right: 0.04, up: 1.36, shoulderYaw: 0.1, stanceYaw: 0.15, bladed: false, freeHand: P(0.2, -0.2, 1.1), yawOffset: 0 },
  knife: { forward: 0.3, right: 0.21, up: 1.1, shoulderYaw: 0.25, stanceYaw: 0.3, bladed: true, freeHand: P(0.17, -0.15, 1.18), yawOffset: -0.45 },
  grenade: { forward: 0.24, right: 0.15, up: 1.2, shoulderYaw: 0.15, stanceYaw: 0.25, bladed: false, freeHand: P(0.15, -0.12, 1.16), yawOffset: 0 },
};

/** A longer gun sits a little further back on the shoulder. */
export function holdFor(id: WeaponId): HoldPlacement {
  const hold = HOLDS[WEAPONS[id].hold];
  if (id === "longshot") return { ...hold, forward: hold.forward + 0.02, up: hold.up + 0.02 };
  if (id === "scattergun") return { ...hold, forward: hold.forward + 0.01 };
  return hold;
}

/** A weapon-frame point in world space, given the weapon's origin, yaw and pitch. */
export function weaponPoint(origin: { x: number; y: number; z: number }, yaw: number, pitch: number, p: WPoint): { x: number; y: number; z: number } {
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const fx = p.x * cp - p.z * sp;
  const fz = p.x * sp + p.z * cp;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return { x: origin.x + c * fx - s * p.y, y: origin.y + s * fx + c * p.y, z: origin.z + fz };
}
