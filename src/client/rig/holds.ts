/**
 * How each item is built and held (PLAN §5 "Arms"): its geometry in the
 * weapon frame (origin at the firing hand's grip, x along the barrel, y to
 * the right, z up — the same numbers the weapon shader draws: its model's
 * anchors), and where its hold puts the grip relative to the body's aim
 * frame. The hold style is the item's look's (client/looks): rifles take the
 * grip and a foregrip, the pistol two hands, a blade one, a grenade the right
 * hand with the left free; the look's `holdOffset` moves the grip a little
 * (a longer gun sits further forward and up).
 */
import { lookOf, type HoldStyleId, type ItemLook } from "../looks";
import { LEGACY_ANCHORS } from "../looks/anchors-legacy";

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
  // appended (Phase 5: the launchers)
  /** How far forward it reaches when that is past its muzzle (m): an RPG's warhead sitting in its mouth. */
  readonly tip?: number;
}

const P = (x: number, y: number, z: number): WPoint => ({ x, y, z });

/**
 * Today's models' anchors, by model id (client/looks/anchors-legacy.ts): an
 * item's are its look's model's (`itemAnchors`). The model atlas (P7b) builds
 * its models on them.
 */
export const WEAPON_GEOMETRY = LEGACY_ANCHORS;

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
  /** The barrel turns this far off the aim (a blade angled in). */
  readonly yawOffset: number;
  /** Held in the right hand itself (a blade, a grenade), not by a grip the hands take. */
  readonly inHand: boolean;
  /** The elbows' bend out and down (a pistol's arms reach further forward, elbows in). */
  readonly elbowL: number;
  readonly elbowR: number;
  // appended (the binoculars)
  /**
   * Where the grip goes while its holder looks through it (scoped: the sim's `scope` level above 0), eased there and
   * back (rig-arms.ts): binoculars raised to the eyes. Absent: the hold stays where it is (a sniper's scope).
   */
  readonly raised?: { readonly forward: number; readonly up: number };
}

export const HOLDS: Readonly<Record<HoldStyleId, HoldPlacement>> = {
  rifle: { forward: 0.27, right: 0.115, up: 1.34, shoulderYaw: 0.36, stanceYaw: 0.5, bladed: true, freeHand: P(0.2, -0.2, 1.1), yawOffset: 0, inHand: false, elbowL: -0.4, elbowR: 0.45 },
  pistol: { forward: 0.47, right: 0.04, up: 1.36, shoulderYaw: 0.1, stanceYaw: 0.15, bladed: false, freeHand: P(0.2, -0.2, 1.1), yawOffset: 0, inHand: false, elbowL: -0.55, elbowR: 0.5 },
  blade: { forward: 0.3, right: 0.21, up: 1.1, shoulderYaw: 0.25, stanceYaw: 0.3, bladed: true, freeHand: P(0.17, -0.15, 1.18), yawOffset: -0.45, inHand: true, elbowL: -0.4, elbowR: 0.45 },
  grenade: { forward: 0.24, right: 0.15, up: 1.2, shoulderYaw: 0.15, stanceYaw: 0.25, bladed: false, freeHand: P(0.15, -0.12, 1.16), yawOffset: 0, inHand: true, elbowL: -0.4, elbowR: 0.45 },
  // (the Phase 3 heavies) A machine gun low on its sling, braced against the hip bone: lower and wider than a rifle,
  // the stance turned further, the elbows out.
  lmg: { forward: 0.25, right: 0.135, up: 1.25, shoulderYaw: 0.42, stanceYaw: 0.6, bladed: true, freeHand: P(0.2, -0.2, 1.1), yawOffset: 0, inHand: false, elbowL: -0.5, elbowR: 0.6 },
  // A minigun at the hip: the grip at the right hip, the off hand across the body on its carrying handle, the
  // shoulders squared to the weight.
  hip: { forward: 0.15, right: 0.2, up: 1.0, shoulderYaw: 0.28, stanceYaw: 0.55, bladed: true, freeHand: P(0.2, -0.2, 1.1), yawOffset: 0, inHand: false, elbowL: -0.15, elbowR: 0.75 },
  // (Phase 4) A chainsaw low in both hands: the right on the rear handle at the hip, the left over the wrap handle,
  // the bar straight out along the aim, the shoulders square to its weight.
  saw: { forward: 0.1, right: 0.14, up: 0.98, shoulderYaw: 0.18, stanceYaw: 0.4, bladed: true, freeHand: P(0.2, -0.2, 1.1), yawOffset: 0, inHand: false, elbowL: -0.55, elbowR: 0.55 },
  // (the binoculars) In both hands at the chest, a hand round each barrel, the pair square in front of the body (the
  // grip on the right barrel, half the pair's span right of the middle); looked through, raised to the eyes, the
  // elbows out, the shoulders square.
  binoculars: {
    forward: 0.25,
    right: 0.036,
    up: 1.2,
    shoulderYaw: 0.04,
    stanceYaw: 0.12,
    bladed: false,
    freeHand: P(0.2, -0.2, 1.1),
    yawOffset: 0,
    inHand: false,
    elbowL: -0.75,
    elbowR: 0.75,
    raised: { forward: 0.14, up: 1.55 },
  },
};

/** Each look's hold with its offset, made once (the rig asks every frame). */
const placed = new Map<string, HoldPlacement>();

/** How a look is held: its hold style's placement, moved by its `holdOffset`; empty hands (no look) as a grenade's, the left hand free. */
export function holdOf(look: ItemLook | undefined): HoldPlacement {
  if (!look) return HOLDS.grenade;
  let hold = placed.get(look.id);
  if (!hold) {
    const base = HOLDS[look.hold];
    const o = look.holdOffset;
    hold = o ? { ...base, forward: base.forward + o.forward, up: base.up + o.up } : base;
    placed.set(look.id, hold);
  }
  return hold;
}

/** How item `id` is held (by its look). */
export const holdFor = (id: string | null): HoldPlacement => holdOf(lookOf(id));

/** A weapon-frame point in world space, given the weapon's origin, yaw and pitch (into `out`, or a new one). */
export function weaponPoint(
  origin: { x: number; y: number; z: number },
  yaw: number,
  pitch: number,
  p: WPoint,
  out: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 },
): { x: number; y: number; z: number } {
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const fx = p.x * cp - p.z * sp;
  const fz = p.x * sp + p.z * cp;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const x = origin.x + c * fx - s * p.y;
  const y = origin.y + s * fx + c * p.y;
  out.x = x;
  out.y = y;
  out.z = origin.z + fz;
  return out;
}
