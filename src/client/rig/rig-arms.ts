/**
 * The soldier rig's arms and weapon (rig/rig.ts): the hold's grip spot in the
 * aim frame, moved by the action layer and riding the torso; the gun's yaw
 * converging on the aim point; each hand to its keyed spot — eased in the aim
 * frame, so turning never drags them — with the recoil on top; two-bone arms
 * from the shoulders. Written into the rig's live pose (rig/body.ts
 * LivePose) with this module's scratch: nothing allocated (never re-entered).
 */
import { angleDiff, clamp, damp } from "../../core/math";
import type { ItemId } from "../../sim/items/types";
import { itemAnchors, type ItemLook } from "../looks";
import type { ActionPose } from "./actions";
import { BODY, MAG_STATE, type LivePose, type MountHands } from "./body";
import { weaponPoint, type HoldPlacement, type WPoint } from "./holds";
import { solveTwoBoneTo } from "./ik";
import { PAST_EDGE, shieldGripSpot } from "./shield-arm";
import type { HandBlend, HandRef } from "./keys";
import type { GunOffset } from "./reloads";
import { addTo, copy3, inFrameTo, mixTo, normTo, toFrameTo, type MutV3, type V3 } from "./vec";

/** Hands and gun ease toward their keyed spots at this rate (1/s), in the aim frame. */
export const HAND_RATE = 22;

/** What a rig keeps of its arms between frames. */
export interface ArmsState {
  /** The gun's offset, eased toward the action layer's. */
  gun: GunOffset;
  /** The hands in the aim frame, eased; `placed` false until a first frame put them there. */
  handL: MutV3;
  handR: MutV3;
  placed: boolean;
}

export const armsState = (): ArmsState => ({ gun: { forward: 0, right: 0, up: 0, yaw: 0, pitch: 0 }, handL: { x: 0, y: 0, z: 0 }, handR: { x: 0, y: 0, z: 0 }, placed: false });

/** What the rest of the rig hands the arms this frame (the rig's own record, rewritten every frame). */
export interface ArmsInput {
  aim: number;
  aimX: number;
  aimY: number;
  dt: number;
  /** The aim frame's origin: the body's spot, down with a crouch, riding the lean and the flinch. */
  frame: MutV3;
  /** The recoil's push back along the aim (m), and the kick itself. */
  kickBack: MutV3;
  kick: number;
  /** The grip's bob (m): the step's, the breath's. */
  bob: number;
  /** The breath's lift of the muzzle (rad; the gun never turns off its aim: breath.ts). */
  swayPitch: number;
  layer: ActionPose;
  /** What is shown in hand, its look and how it is held. */
  shown: ItemId | null;
  look: ItemLook | undefined;
  hold: HoldPlacement;
  /** The item in hand and its mode (the model's mode is the layer's while it says so). */
  inHand: ItemId | null;
  mode: number | undefined;
  // appended (the emplacements)
  /** Seated at a mount: where its hands go (body space), over the hold's (null: its own hands). */
  mount: MountHands | null;
  // appended (Phase 5: the launchers)
  /** Nothing loaded in it, no reload under way (RigInput.empty). */
  empty: boolean;
  // appended (Phase 4: melee, rig/shield-arm.ts)
  /** A riot shield on the off arm: 1 up in front .. 0 slung (the off hand free), -1 none. */
  shield: number;
  /** A bash's thrust of the plate (m). */
  thrust: number;
  /** The shield's turn off the aim (rad, + right): 0 in front, aside round at the left flank. */
  turn: number;
  // appended (Heist: a bearing's hands, rig/bearing.ts; hands at work, rig/work.ts)
  /** A bearing's free hands: where a hand that holds and does nothing goes (world), instead of the hold's spot. */
  free: boolean;
  freeL: MutV3;
  freeR: MutV3;
  /** The off hand rides the gun in the other at this weapon-frame point, by `under` (0..1): a torch under a sidearm. */
  underGun: WPoint | null;
  under: number;
  /** Both hands reach for spots in the world (the tool's hand, the off hand), by `reach` (0..1). */
  reach: number;
  reachL: MutV3;
  reachR: MutV3;
  /** The elbows bend backward too (the pole's part against the aim): arms pumping at a run. */
  elbowBack: number;
  /** The off arm's elbow bends this way instead (the aim frame: forward, right, up), by `poleBy` (0..1): a torch held out on a work. */
  poleL: WPoint | null;
  poleBy: number;
  // appended (the binoculars)
  /** How far what is held is raised to its hold's `raised` spot (0..1, eased by the rig: looked through). */
  raise: number;
}

export const armsInput = (layer: ActionPose, hold: HoldPlacement): ArmsInput => ({
  aim: 0,
  aimX: 0,
  aimY: 0,
  dt: 0,
  frame: { x: 0, y: 0, z: 0 },
  kickBack: { x: 0, y: 0, z: 0 },
  kick: 0,
  bob: 0,
  swayPitch: 0,
  layer,
  shown: null,
  look: undefined,
  hold,
  inHand: null,
  mode: undefined,
  mount: null,
  empty: false,
  shield: -1,
  thrust: 0,
  turn: 0,
  free: false,
  freeL: { x: 0, y: 0, z: 0 },
  freeR: { x: 0, y: 0, z: 0 },
  underGun: null,
  under: 0,
  reach: 0,
  reachL: { x: 0, y: 0, z: 0 },
  reachR: { x: 0, y: 0, z: 0 },
  elbowBack: 0,
  poleL: null,
  poleBy: 0,
  raise: 0,
});

// Scratch (never re-entered).
const grip: MutV3 = { x: 0, y: 0, z: 0 };
const leftT: MutV3 = { x: 0, y: 0, z: 0 };
const rightT: MutV3 = { x: 0, y: 0, z: 0 };
const local: MutV3 = { x: 0, y: 0, z: 0 };
const handLw: MutV3 = { x: 0, y: 0, z: 0 };
const handRw: MutV3 = { x: 0, y: 0, z: 0 };
const ra: MutV3 = { x: 0, y: 0, z: 0 };
const rb: MutV3 = { x: 0, y: 0, z: 0 };
const pole: MutV3 = { x: 0, y: 0, z: 0 };
const bend: MutV3 = { x: 0, y: 0, z: 0 };
const ORIGIN: V3 = { x: 0, y: 0, z: 0 };
const support: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 };
const spot: MutV3 = { x: 0, y: 0, z: 0 };
/** The gun's frame this frame, for `resolveTo`. */
const gunAt = { yaw: 0, pitch: 0, aim: 0, frame: grip as V3 };

/** A hand's keyed spot in the world: on the gun (its frame) or on the body (the aim frame). */
function resolveTo(out: MutV3, ref: HandRef): MutV3 {
  const p = ref.p;
  if (ref.frame === "gun") return weaponPoint(grip, gunAt.yaw, gunAt.pitch, p, out) as MutV3;
  return inFrameTo(out, gunAt.frame, gunAt.aim, p.x, p.y, p.z);
}

/** A blend of two keyed spots. */
const blendTo = (out: MutV3, b: HandBlend): MutV3 => mixTo(out, resolveTo(ra, b.a), resolveTo(rb, b.b), b.k);

/** The arms and the weapon of `pose` this frame, from its shoulders (already posed) and `a`; `s` is the rig's. */
export function poseArms(pose: LivePose, s: ArmsState, a: ArmsInput): void {
  const { aim, dt, frame, kickBack, kick, layer, shown, look, hold } = a;
  const g = layer.gun;
  const gun = s.gun;
  gun.forward = damp(gun.forward, g.forward, HAND_RATE, dt);
  gun.right = damp(gun.right, g.right, HAND_RATE, dt);
  gun.up = damp(gun.up, g.up, HAND_RATE, dt);
  gun.yaw = damp(gun.yaw, g.yaw, HAND_RATE, dt);
  gun.pitch = damp(gun.pitch, g.pitch, HAND_RATE, dt);
  // A shield in hand takes the off hand: what is in hand is held one-handed — out past the plate's right edge while
  // it is up in front, free once it is swung aside.
  const up = Math.max(0, a.shield);
  const past = PAST_EDGE * up * Math.max(0, Math.cos(a.turn));
  // Looked through, a hold that rises (binoculars) goes to its raised spot, by as much as the rig has eased it there.
  const lift = hold.raised ? a.raise : 0;
  const forward = hold.raised ? hold.forward + (hold.raised.forward - hold.forward) * lift : hold.forward;
  const height = hold.raised ? hold.up + (hold.raised.up - hold.up) * lift : hold.up;
  inFrameTo(grip, frame, aim, forward + gun.forward, hold.right + gun.right + past, height + gun.up + a.bob);
  const toAim = Math.hypot(a.aimX - grip.x, a.aimY - grip.y) > 1.5 ? Math.atan2(a.aimY - grip.y, a.aimX - grip.x) : aim;
  const gunYaw = aim + clamp(angleDiff(aim, toAim), -0.3, 0.3) + hold.yawOffset + gun.yaw + kick * 0.5;
  const gunPitch = gun.pitch + kick * 1.4 + a.swayPitch;
  gunAt.yaw = gunYaw;
  gunAt.pitch = gunPitch;
  gunAt.aim = aim;
  gunAt.frame = frame;
  const geo = look ? itemAnchors(shown) : undefined;
  if (layer.right) blendTo(rightT, layer.right);
  // (A bearing's hand that reaches for a spot in the world goes there from where it hung, whatever it has taken up
  // meanwhile: a tool shown on the way does not send it to that tool's hold first.)
  else if (a.reach > 0 && a.free && hold.inHand) copy3(rightT, a.freeR);
  else copy3(rightT, grip);
  if (layer.left) blendTo(leftT, layer.left);
  else if (geo?.support) {
    // The off hand rides a pump (the look's cycle) as it is worked.
    const pump = look?.cycle === "pump" ? layer.action * geo.travel : 0;
    support.x = geo.support.x - pump;
    support.y = geo.support.y;
    support.z = geo.support.z;
    weaponPoint(grip, gunYaw, gunPitch, support as WPoint, leftT);
  } else if (a.free) copy3(leftT, a.freeL);
  else inFrameTo(leftT, frame, aim, hold.freeHand.x, hold.freeHand.y, hold.freeHand.z);
  // A torch in the off hand goes under the gun in the other (a bearing's: the wrists crossed), not round its grip.
  if (a.under > 0 && a.underGun && shown && !layer.left) mixTo(leftT, a.freeL, weaponPoint(grip, gunYaw, gunPitch, a.underGun, ra) as MutV3, a.under);
  // Nothing in it: the hand hangs — a bearing's free hand, unless an action still moves it (a throw's follow-through).
  if (!shown && a.free) {
    if (!layer.right) copy3(rightT, a.freeR);
  } else if (!shown) inFrameTo(rightT, frame, aim, 0.12, 0.26, 1.02);
  // The off hand on the grip of a shield in hand (the plate is drawn there: client/systems/shields.ts).
  if (up > 0) {
    shieldGripSpot(a.thrust, a.turn, spot);
    mixTo(leftT, leftT, inFrameTo(ra, frame, aim, spot.x, spot.y, spot.z), up);
  }
  // Seated at a gun or a tube: the hands on its grips.
  if (a.mount) {
    copy3(leftT, a.mount.left);
    copy3(rightT, a.mount.right);
  }
  // At work on a spot in the world (rig/work.ts): both hands to it, by as much as the work shows.
  if (a.reach > 0) {
    mixTo(leftT, leftT, a.reachL, a.reach);
    mixTo(rightT, rightT, a.reachR, a.reach);
  }
  // Ease the hands in the aim frame (turning never drags them), then add the recoil.
  const k = 1 - Math.exp(-HAND_RATE * dt);
  toFrameTo(local, frame, aim, leftT);
  if (s.placed) mixTo(s.handL, s.handL, local, k);
  else copy3(s.handL, local);
  toFrameTo(local, frame, aim, rightT);
  if (s.placed) mixTo(s.handR, s.handR, local, k);
  else copy3(s.handR, local);
  s.placed = true;
  addTo(handLw, inFrameTo(handLw, frame, aim, s.handL.x, s.handL.y, s.handL.z), kickBack);
  addTo(handRw, inFrameTo(handRw, frame, aim, s.handR.x, s.handR.y, s.handR.z), kickBack);
  // A blade or a grenade rides the right hand itself; a gun sits where the grip is, the hands on it.
  const w = pose.weapon;
  if (shown !== null && hold.inHand) copy3(w.origin, handRw);
  else addTo(w.origin, grip, kickBack);
  const bendL = elbowPole(aim, hold.elbowL, -0.85, a.elbowBack);
  // (A bearing's own bend for the off arm, by as much as it says: rig-manner.ts.)
  if (a.poleL && a.poleBy > 0) {
    inFrameTo(bend, ORIGIN, aim, a.poleL.x, a.poleL.y, a.poleL.z);
    normTo(bendL, bendL.x + (bend.x - bendL.x) * a.poleBy, bendL.y + (bend.y - bendL.y) * a.poleBy, bendL.z + (bend.z - bendL.z) * a.poleBy);
  }
  solveTwoBoneTo(pose.shoulderL, handLw, BODY.upperArm, BODY.forearm, bendL, pose.elbowL, pose.handL);
  solveTwoBoneTo(pose.shoulderR, handRw, BODY.upperArm, BODY.forearm, elbowPole(aim, hold.elbowR, -0.9, a.elbowBack), pose.elbowR, pose.handR);
  w.id = shown;
  w.yaw = gunYaw;
  w.pitch = gunPitch;
  w.action = layer.action;
  // A launcher that shows its load (its look's `showsLoad`) shows its mouth empty with nothing in it.
  w.mag = !shown ? MAG_STATE.In : a.empty && shown === a.inHand && layer.mag === MAG_STATE.In && a.look?.showsLoad ? MAG_STATE.Out : layer.mag;
  w.crane = shown ? (layer.crane ?? 0) : 0;
  w.mode = shown !== null && shown === a.inHand ? (layer.mode ?? a.mode) : undefined;
}

/** Elbow bend direction: `right` across the aim (+ right), `up` (− down), `back` against it (0: none); into the scratch pole. */
const elbowPole = (aim: number, right: number, up: number, back = 0): MutV3 =>
  back === 0 ? normTo(pole, -Math.sin(aim) * right, Math.cos(aim) * right, up) : normTo(pole, -Math.sin(aim) * right - Math.cos(aim) * back, Math.cos(aim) * right - Math.sin(aim) * back, up);
