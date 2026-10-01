/**
 * Tased (Phase 4: the taser; a status look's `shock` body, client/systems/status-fx.ts `convulsionOf`): the current
 * locks every muscle. Down on its knees (the sim's crouch: sim/soldier-step.ts `stepHeld`), the body goes rigid and arches back,
 * the shoulders drawn up, the head thrown back, the arms clenched in against the chest, the gun pointing at the floor
 * in a fist — and all of it shaking in a hard, fast tremor, a jolt with each of the current's pulses.
 *
 * A layer over the rig's finished pose (rig.ts applies it while alive, after a flash's): the legs are untouched, the
 * upper body turns about the pelvis and both arms are solved again. `amount` is the rig's eased convulsion. Pure: a
 * new pose from the old, the same for the same time and seed.
 */
import { clamp, smoothstep } from "../../core/math";
import { BODY, type RigPose } from "./body";
import { solveTwoBone } from "./ik";
import { add, inFrame, mix3, norm, rotAxis, scale, sub, v3, type V3 } from "./vec";

export interface ShockState {
  /** How hard it convulses (0..1), eased. */
  amount: number;
  /** Interpolated sim time (s): the tremor's clock. */
  time: number;
  /** Stable per-soldier random 0..1. */
  seed: number;
}

export const SHOCK_POSE = {
  /** The arch back (rad) and the tremor about it (rad), across it (rad). */
  arch: 0.2,
  shiver: 0.05,
  roll: 0.045,
  /** The shoulders drawn up (m), the head thrown back (m) and its tremor (m). */
  shrug: 0.035,
  headBack: 0.05,
  headShake: 0.018,
  /** The hands clenched in (share of the way to the chest) and their tremor (m); the gun's pitch down (rad). */
  clench: 0.6,
  handShake: 0.022,
  point: 0.75,
  /** The current's pulses a second (a jolt each), and the tremor's two rates (Hz). */
  pulses: 19,
  fast: 13.3,
  faster: 17.9,
} as const;

/** A tremor in -1..1 at time `t`: two fast shakes out of step, a jolt with each pulse; `i` keeps each part's own. */
function tremor(t: number, seed: number, i: number): number {
  const s = seed * 6.2832 + i * 1.91;
  const shake = Math.sin(t * SHOCK_POSE.fast * 6.2832 + s) * 0.55 + Math.sin(t * SHOCK_POSE.faster * 6.2832 + s * 1.7) * 0.3;
  // A jolt as each pulse hits: a quick kick that decays before the next.
  const phase = (t * SHOCK_POSE.pulses + seed + i * 0.13) % 1;
  return shake + Math.exp(-phase * 9) * 0.35 * (i % 2 === 0 ? 1 : -1);
}

/** The pose rigid, arched and shaking, the arms clenched in and the gun down, by `st.amount`. */
export function shockLayer(pose: RigPose, st: ShockState): RigPose {
  const k = smoothstep(0.02, 0.3, st.amount);
  if (k <= 1e-3) return pose;
  const t = st.time;
  const facing = pose.headYaw;
  const back = v3(-Math.cos(facing), -Math.sin(facing), 0);
  const side = v3(-Math.sin(facing), Math.cos(facing), 0);
  const lean = (SHOCK_POSE.arch + tremor(t, st.seed, 0) * SHOCK_POSE.shiver) * k;
  const roll = tremor(t, st.seed, 1) * SHOCK_POSE.roll * k;
  // About the pelvis: arched back (about the side axis), shaken sideways (about the facing one).
  const upper = (p: V3): V3 => add(pose.pelvis, rotAxis(rotAxis(sub(p, pose.pelvis), side, -lean), back, roll));
  const chest = upper(pose.chest);
  const shrug = v3(0, 0, SHOCK_POSE.shrug * k);
  const shoulderL = add(upper(pose.shoulderL), shrug);
  const shoulderR = add(upper(pose.shoulderR), shrug);
  // The head thrown back into the shoulders, shaking.
  const hs = SHOCK_POSE.headShake * k;
  const head = add(upper(pose.head), v3(back.x * SHOCK_POSE.headBack * k + tremor(t, st.seed, 2) * hs, back.y * SHOCK_POSE.headBack * k + tremor(t, st.seed, 3) * hs, -0.02 * k));
  // The fists drawn in against the chest, shaking; the elbows tucked down at the sides.
  const c = SHOCK_POSE.clench * k;
  const shake = (i: number): V3 => v3(tremor(t, st.seed, i) * SHOCK_POSE.handShake * k, tremor(t, st.seed, i + 1) * SHOCK_POSE.handShake * k, tremor(t, st.seed, i + 2) * SHOCK_POSE.handShake * k * 0.6);
  const fistL = inFrame(chest, facing, 0.2, -0.07, -0.06);
  const fistR = inFrame(chest, facing, 0.22, 0.06, -0.08);
  const handL = add(mix3(upper(pose.handL), fistL, c), shake(4));
  const handR = add(mix3(upper(pose.handR), fistR, c), shake(7));
  const elbows = norm(v3(0, 0, -1));
  const armL = solveTwoBone(shoulderL, handL, BODY.upperArm, BODY.forearm, norm(add(scale(side, 0.7), elbows)));
  const armR = solveTwoBone(shoulderR, handR, BODY.upperArm, BODY.forearm, norm(add(scale(side, -0.7), elbows)));
  const shift = sub(armR.end, pose.handR);
  const w = pose.weapon;
  return {
    ...pose,
    chest,
    chestForward: rotAxis(rotAxis(pose.chestForward, side, -lean), back, roll),
    head,
    headYaw: facing + tremor(t, st.seed, 9) * 0.08 * k,
    shoulderL,
    shoulderR,
    elbowL: armL.mid,
    handL: armL.end,
    elbowR: armR.mid,
    handR: armR.end,
    weapon: { ...w, origin: add(w.origin, shift), pitch: w.pitch - SHOCK_POSE.point * k + tremor(t, st.seed, 10) * 0.06 * k },
  };
}

/** The rig's convulsion, eased: it seizes at once (a jolt, ~0.08 s) and lets go as the current stops, a little behind it. */
export function easeShock(current: number, target: number, dt: number): number {
  const rate = target > current ? 28 : 5;
  return clamp(current + (target - current) * (1 - Math.exp(-rate * Math.max(0, dt))), 0, 1);
}
