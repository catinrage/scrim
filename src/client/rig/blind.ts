/**
 * Flashed (feedback round: "flash bangs do not have any effect on bots"). A
 * soldier whose eyes are whited out (its `blinded` status, sim/bot-blind.ts)
 * throws its off-hand forearm over its eyes, turns its head away from where
 * the flash went off, lets the gun sag in the firing hand and sways on its
 * feet — all scaled by how blind it is — so the player sees a flash worked.
 *
 * A layer over the rig's finished pose (rig.ts applies it while alive): the
 * legs are untouched (the sim walks a panicking bot backwards, the gait
 * steps), the upper body leans back and sways about the pelvis, and both arms
 * are solved again. `amount` is the rig's eased blindness (it comes up in a
 * fraction of a second, like a flinch). Pure: a new pose from the old.
 */
import { angleDiff, clamp, smoothstep } from "../../core/math";
import { BODY, type RigPose } from "./body";
import { solveTwoBone } from "./ik";
import { add, inFrame, mix3, norm, rotAxis, scale, sub, v3, type V3 } from "./vec";

export interface BlindState {
  /** How blind (0..1), eased. */
  amount: number;
  /** World angle from the soldier toward the flash (null: unknown, it turns to one side). */
  toFlash: number | null;
  /** Interpolated sim time (s): the sway's clock. */
  time: number;
  /** Stable per-soldier random 0..1. */
  seed: number;
}

export const BLIND_POSE = {
  /** Blindness where the arm starts coming up, and where it covers the eyes fully. */
  from: 0.06,
  full: 0.5,
  /** Furthest the head turns away from the flash (rad). */
  headTurn: 0.95,
  /** The upper body's lean back (rad) and sway (rad, and its rate in rad/s). */
  lean: 0.16,
  sway: 0.09,
  swayRate: 5.2,
  /** How far the gun sags (rad of pitch) and drops (m). */
  sag: 0.5,
  drop: 0.12,
} as const;

/** The pose with the off-hand over the eyes, the head turned away and the body swaying, by `b.amount`. */
export function blindLayer(pose: RigPose, b: BlindState): RigPose {
  const k = smoothstep(BLIND_POSE.from, BLIND_POSE.full, b.amount);
  if (k <= 1e-3) return pose;
  const facing = pose.headYaw;
  // Away from the flash: turn the head the short way off it (or to one side when the flash is unknown).
  const off = b.toFlash === null ? (b.seed < 0.5 ? -1 : 1) * Math.PI * 0.5 : angleDiff(b.toFlash, facing);
  const away = (off >= 0 ? 1 : -1) * Math.min(BLIND_POSE.headTurn, Math.max(0.35, Math.PI - Math.abs(off)));
  const headYaw = facing + away * k;
  // The upper body leans back from the flash and sways (a stagger), about the pelvis.
  const t = b.time * BLIND_POSE.swayRate + b.seed * 6.28;
  const sway = (Math.sin(t) * 0.7 + Math.sin(t * 1.73 + 1.3) * 0.3) * BLIND_POSE.sway * k;
  const back = v3(-Math.cos(facing), -Math.sin(facing), 0);
  const side = v3(-Math.sin(facing), Math.cos(facing), 0);
  const lean = BLIND_POSE.lean * k;
  // Tilting about the body's side axis leans it back; about its facing axis, sideways.
  const upper = (p: V3): V3 => add(pose.pelvis, rotAxis(rotAxis(sub(p, pose.pelvis), side, -lean), back, sway));
  const chest = upper(pose.chest);
  const shoulderL = upper(pose.shoulderL);
  const shoulderR = upper(pose.shoulderR);
  // The head drops a little into the shoulders, turned away.
  const head = add(upper(pose.head), v3(Math.cos(headYaw) * 0.03 * k, Math.sin(headYaw) * 0.03 * k, -0.04 * k));
  // Off hand over the eyes: just in front of the face, a touch to the far side, palm in.
  const cover = inFrame(head, headYaw, 0.13, -0.02, 0.01);
  const handL = mix3(upper(pose.handL), cover, k);
  const elbowPole = norm(add(v3(Math.cos(headYaw) * 0.4, Math.sin(headYaw) * 0.4, -0.7), scale(side, -0.8)));
  const armL = solveTwoBone(shoulderL, handL, BODY.upperArm, BODY.forearm, elbowPole);
  // The gun sags in the firing hand.
  const drop = BLIND_POSE.drop * k;
  const handR0 = upper(pose.handR);
  const handR = v3(handR0.x, handR0.y, handR0.z - drop);
  const armR = solveTwoBone(shoulderR, handR, BODY.upperArm, BODY.forearm, norm(add(scale(side, 0.6), v3(0, 0, -0.8))));
  const shift = sub(armR.end, pose.handR);
  const w = pose.weapon;
  return {
    ...pose,
    chest,
    chestForward: rotAxis(rotAxis(pose.chestForward, side, -lean), back, sway),
    head,
    headYaw,
    shoulderL,
    shoulderR,
    elbowL: armL.mid,
    handL: armL.end,
    elbowR: armR.mid,
    handR: armR.end,
    weapon: { ...w, origin: add(w.origin, shift), pitch: w.pitch - BLIND_POSE.sag * k },
  };
}

/**
 * The rig's blindness, eased: it comes up fast (a flinch, about 0.15 s) and
 * goes down as the sim's whiteout fades, a little behind it.
 */
export function easeBlind(current: number, target: number, dt: number): number {
  const rate = target > current ? 18 : 3.5;
  return clamp(current + (target - current) * (1 - Math.exp(-rate * Math.max(0, dt))), 0, 1);
}
