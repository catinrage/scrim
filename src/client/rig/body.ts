/**
 * The soldier's proportions (metres) and the pose the rig hands the renderer.
 * One soldier stands about 1.78 m tall inside the sim's 0.3 m collision circle;
 * the shader (render/glsl/entity-soldier*.ts) draws the parts between these
 * joints.
 */
import type { ItemId } from "../../sim/items/types";
import type { Bearing } from "./bearing";
import type { GaitStyle } from "./gait-styles";
import { v3, type MutV3, type V3 } from "./vec";
import type { RigCue, RigWork } from "./work";

export const BODY = {
  /** Pelvis centre standing still, and how low it sinks at a full run. */
  pelvisHeight: 0.985,
  runCrouch: 0.06,
  /** Hip joints either side of the pelvis centre. */
  hipHalfWidth: 0.1,
  thigh: 0.46,
  shin: 0.46,
  /** Ankle above the floor with the boot flat. */
  ankleHeight: 0.085,
  /** Chest centre above the pelvis, shoulder height and half-width. */
  chestRise: 0.29,
  shoulderHeight: 1.46,
  shoulderHalfWidth: 0.205,
  upperArm: 0.3,
  forearm: 0.3,
  /** Head centre above the floor. */
  headHeight: 1.67,
  /** Feet at rest, in the hip frame (forward, right): square, and a rifleman's bladed stance. */
  feetSquare: [
    [0.01, -0.12],
    [-0.01, 0.12],
  ],
  feetBladed: [
    [0.09, -0.13],
    [-0.08, 0.11],
  ],
} as const;

/** What the soldier system hands the rig every frame (rig/rig.ts `SoldierRig.update`). */
export interface RigInput {
  /** Interpolated position on the floor. */
  x: number;
  y: number;
  /** Aim angle, and the point aimed at (the gun converges on it). */
  aim: number;
  aimX: number;
  aimY: number;
  /** The item in hand (its look says how it is held; the soldier system passes only items with a look), null: none. */
  inHand: ItemId | null;
  /** The mode the item in hand is in (`ItemDef.modes`' index: its model may differ — a suppressor on or off). */
  mode?: number;
  /** A pinned grenade is held (1 full throw, 2 lob). */
  grenadeHold: number;
  /** Interpolated sim time (s) and slow-motion scaled seconds since the last frame. */
  time: number;
  dt: number;
  /** How blind a flashbang left it (its `blinded` status, sim/damage/status.ts `blindness`: 0..1), and the world angle toward that flash (blind.ts). */
  blind?: number;
  toFlash?: number | null;
  /** How far down it is (Soldier.crouch, interpolated: 0 standing .. 1 crouched; crouch.ts eases it). */
  crouch?: number;
  // appended (the emplacements)
  /**
   * Seated at a mount (sim/seats/: an M2's spade grips, a mortar's tube): where its hands go (body space), the left
   * and the right — its own item stays unseen (`inHand` null). Absent: its own hands.
   */
  mount?: MountHands | null;
  // appended (P7d: status looks)
  /** How far it sways, dazed (rad: client/systems/status-fx.ts swayOf); 0 or absent: steady. */
  sway?: number;
  // appended (Phase 5: the launchers)
  /** What is in hand has nothing loaded and no reload is under way: a launcher whose look `showsLoad` shows its mouth empty. */
  empty?: boolean;
  // appended (Phase 4: melee)
  /**
   * A riot shield it carries (rig/shield-arm.ts): 1 in hand on the off arm, 0 slung on the back; absent: none. The rig
   * eases between them.
   */
  shield?: number;
  /** How hard what is in hand shakes it (m: a chainsaw's engine at its revs). */
  shake?: number;
  /** Where a shield in hand is turned off the facing (rad, + right): 0 up in front, its stance's aside (the sim's). */
  shieldTurn?: number;
  // appended (Phase 4: the taser)
  /** How hard it convulses (0..1: a current through it, client/systems/status-fx.ts convulsionOf; rig/shock.ts). */
  shock?: number;
  // appended (Heist: the thief and the guard as characters)
  /** How it carries itself (rig/bearing.ts: its team look's `bearing`); absent: a soldier's, as ever. */
  bearing?: Bearing;
  /** A guard's alert (the sim's `Soldier.alert`: 0 calm, 1 suspicious, 2 alarmed). */
  alert?: number;
  /** Its light is on (the sim's `Soldier.flashlight`): a bearing with a torch carries it in the off hand. */
  lit?: boolean;
  /** A channel it works at a spot in the world (rig/work.ts: a lock picked, wrists cuffed), or null. */
  work?: RigWork | null;
  /** A short reach it was cued (rig/work.ts: a bag taken up, or put down), or null. */
  cue?: RigCue | null;
  /** A load on its back (0..1: a `burden` status look's weight). */
  burden?: number;
  /** How far it is bound (0..1: a `bound` status look, or cuffs going on; rig/bound.ts). */
  bound?: number;
  /**
   * Someone is binding it now: the facing that puts its back to them (rad) — it is turned to it as the bonds go on
   * (rig/rig-manner.ts), and keeps it while it is bound. Absent: nobody is at it.
   */
  boundFacing?: number;
  // appended (the binoculars)
  /** The scope level it looks through (the sim's `Soldier.scope`; 0 or absent: none): a hold's `raised` spot (rig/holds.ts). */
  scope?: number;
  // appended (the armours)
  /** How heavily it walks (rig/gait-styles.ts: its armour's gait); absent: a soldier's stride. */
  gait?: GaitStyle;
  // appended (the quad: its riders astride the saddle, rig/ride.ts)
  /** Astride a saddle (client/rides.ts): no gait — its pelvis on the seat, its boots on the rests. Absent or null: on its feet. */
  ride?: RideInput | null;
  // appended (hands up: the sim's `Soldier.handsUp`)
  /** Its hands up (0..1: the sim's `handsUp`; rig/hands-up.ts). Absent: down. */
  handsUp?: number;
}

/** A rider astride a saddle, as the rig poses it (rig/ride.ts; body space). */
export interface RideInput {
  /** The hull's heading (rad): the hips face along it, swivelling toward the aim at most `swivel` rad either way. */
  heading: number;
  swivel: number;
  /** The pelvis's height. */
  pelvis: number;
  /** Where its ankles go (its boots on the rests), left and right. */
  readonly footL: MutV3;
  readonly footR: MutV3;
  /** How far its chest leans forward (over the bars), and sideways into a turn (+ to its right), body units. */
  hunch: number;
  side: number;
}

/** Where a seated soldier's hands hold its mount (body space). */
export interface MountHands {
  readonly left: V3;
  readonly right: V3;
}

/** The held weapon as the renderer draws it. */
export interface WeaponPose {
  /** The item in hand (its look says how it is drawn and held), null: none. */
  id: ItemId | null;
  /** The firing hand's grip point (weapon origin) and the barrel's direction. */
  origin: V3;
  yaw: number;
  /** Muzzle up (+) or down (−), radians. */
  pitch: number;
  /** Pump, bolt or slide travel 0 (home) .. 1 (fully back). */
  action: number;
  /** MAG_STATE: where the magazine (or a shell) is. */
  mag: number;
  /** The mode the item in hand is in (`ItemDef.modes`' index: a suppressor on or off), absent: its first. */
  mode?: number;
  // appended (the Arsenal polish)
  /** A revolver's crane swung out, 0 shut .. 1 out (its cylinder in a reload); absent: shut. */
  crane?: number;
}

/** Where the magazine is during a reload (shader reads the code). */
export const MAG_STATE = {
  /** In the weapon. */
  In: 0,
  /** Out of the weapon, in the off hand (a fresh one, or the old one on its way down). */
  InHand: 1,
  /** Out, hand empty (the old one is falling). */
  Out: 2,
  /** A shotgun shell in the off hand. */
  Shell: 3,
  /** A grenade's pin in the off hand. */
  Pin: 4,
} as const;

/** Every joint the renderer needs, in world coordinates (z up). */
export interface RigPose {
  /** Where the soldier stands (interpolated sim position) and where it aims (rad). */
  x: number;
  y: number;
  aim: number;
  pelvis: V3;
  hipYaw: number;
  chest: V3;
  /** Unit vector out of the chest (the belly side): horizontal standing, up or down lying. */
  chestForward: V3;
  shoulderRoll: number;
  head: V3;
  headYaw: number;
  /** Head-bob scale pulse (0 at rest, ±0.02 at a run). */
  bob: number;
  hipL: V3;
  hipR: V3;
  kneeL: V3;
  kneeR: V3;
  ankleL: V3;
  ankleR: V3;
  footYawL: number;
  footYawR: number;
  shoulderL: V3;
  shoulderR: V3;
  elbowL: V3;
  elbowR: V3;
  handL: V3;
  handR: V3;
  weapon: WeaponPose;
  /** 0 standing .. 1 lying (death). */
  fallen: number;
  /** How far the rear (right) boot is up on its toes, kneeling (the crouch round, rig/crouch.ts): 0 flat. */
  toes?: number;
  // appended (Phase 4: melee, rig/shield-arm.ts)
  /** A riot shield it carries: 1 in hand on the off arm (at `handL`, facing `aim` + `shieldTurn`) .. 0 slung on its back; absent: none. */
  shield?: number;
  /** A shield's bash: how far the plate is thrust out past its hold (m). */
  shieldThrust?: number;
  /** Where the shield in hand is turned off the aim (rad, + right): 0 in front; aside, round at the left flank. */
  shieldTurn?: number;
  // appended (Heist: a guard's torch, rig/rig-manner.ts)
  /** Which way a thing carried in the off hand points (rad): a torch turned onto the spot the other hand works at. Absent: `aim`. */
  offYaw?: number;
}

/** A soldier standing at (x, y) facing `yaw`, arms at rest: the pose before any update. */
export function restPose(x: number, y: number, yaw: number): RigPose {
  const at = (f: number, r: number, z: number): V3 => {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    return v3(x + c * f - s * r, y + s * f + c * r, z);
  };
  const w = BODY.shoulderHalfWidth;
  return {
    x,
    y,
    aim: yaw,
    pelvis: at(0, 0, BODY.pelvisHeight),
    hipYaw: yaw,
    chest: at(0, 0, BODY.pelvisHeight + BODY.chestRise),
    chestForward: v3(Math.cos(yaw), Math.sin(yaw), 0),
    shoulderRoll: 0,
    head: at(0.01, 0, BODY.headHeight),
    headYaw: yaw,
    bob: 0,
    hipL: at(0, -BODY.hipHalfWidth, BODY.pelvisHeight),
    hipR: at(0, BODY.hipHalfWidth, BODY.pelvisHeight),
    kneeL: at(0.03, -0.11, 0.5),
    kneeR: at(0.03, 0.11, 0.5),
    ankleL: at(0, -0.12, BODY.ankleHeight),
    ankleR: at(0, 0.12, BODY.ankleHeight),
    footYawL: yaw,
    footYawR: yaw,
    shoulderL: at(0, -w, BODY.shoulderHeight),
    shoulderR: at(0, w, BODY.shoulderHeight),
    elbowL: at(0.02, -w - 0.03, 1.14),
    elbowR: at(0.02, w + 0.03, 1.14),
    handL: at(0.05, -w - 0.02, 0.86),
    handR: at(0.05, w + 0.02, 0.86),
    weapon: { id: null, origin: at(0.05, w, 0.86), yaw, pitch: 0, action: 0, mag: MAG_STATE.In },
    fallen: 0,
  };
}

/**
 * A pose the rig writes in place every frame (rig/rig.ts): its joints and its
 * weapon are kept and rewritten, so the rig allocates nothing per frame. A
 * pose read from a living rig is live — copy it (`clonePose`) to keep it
 * past the next update.
 */
export interface LivePose extends RigPose {
  pelvis: MutV3;
  chest: MutV3;
  chestForward: MutV3;
  head: MutV3;
  hipL: MutV3;
  hipR: MutV3;
  kneeL: MutV3;
  kneeR: MutV3;
  ankleL: MutV3;
  ankleR: MutV3;
  shoulderL: MutV3;
  shoulderR: MutV3;
  elbowL: MutV3;
  elbowR: MutV3;
  handL: MutV3;
  handR: MutV3;
  weapon: WeaponPose & { origin: MutV3 };
}

const copyV3 = (a: V3): MutV3 => ({ x: a.x, y: a.y, z: a.z });

/** A deep copy of a pose (to keep one past the rig's next update: a corpse, a death's first frame, a test). */
export function clonePose(p: RigPose): LivePose {
  return {
    ...p,
    pelvis: copyV3(p.pelvis),
    chest: copyV3(p.chest),
    chestForward: copyV3(p.chestForward),
    head: copyV3(p.head),
    hipL: copyV3(p.hipL),
    hipR: copyV3(p.hipR),
    kneeL: copyV3(p.kneeL),
    kneeR: copyV3(p.kneeR),
    ankleL: copyV3(p.ankleL),
    ankleR: copyV3(p.ankleR),
    shoulderL: copyV3(p.shoulderL),
    shoulderR: copyV3(p.shoulderR),
    elbowL: copyV3(p.elbowL),
    elbowR: copyV3(p.elbowR),
    handL: copyV3(p.handL),
    handR: copyV3(p.handR),
    weapon: { ...p.weapon, origin: copyV3(p.weapon.origin) },
  };
}
