/**
 * The crouched pose (the crouch round): how the rig bends as the sim's
 * `Soldier.crouch` goes from 0 to 1 (sim/stance.ts).
 *
 * - **Still, a rifleman's kneel**: the pelvis sinks, the front boot steps out
 *   ahead (its knee up over it), the rear knee goes down to the ground with
 *   its shin lying back along the floor and the boot up on its toes; the
 *   torso leans in over the gun, the head low and forward, the gun and both
 *   hands down with the chest. From above: a front knee out ahead, a shin
 *   out behind and a hunched back — a long, low shape nobody takes for a
 *   standing soldier.
 * - **Moving, a low squat walk**: the boots step under the body (short
 *   steps, the gait's own), both knees bent, the torso hunched.
 *
 * The legs' two-bone IK does the bending: the rig only moves the pelvis,
 * the boots' rest spots, the rear ankle and the rear knee's pole. The sim's
 * amount runs linearly over CROUCH.time; the rig eases it (`crouchEase`), and
 * blends the kneel in as the body comes to rest (`kneelOf`).
 *
 * Numbers are body space (rig/space.ts): the standing eye is ~1.6 m in the
 * world, the kneeling one ~1.15 m. The sim's crouch is lower still (eye 0.75 m,
 * top 0.9: under a low wall's top — crouch cover, sim/stance.ts): seen from
 * above, the kneel reads as down behind cover, and every line is the sim's.
 */
import { clamp01, smoothstep } from "../../core/math";
import { copy3, norm, normTo, v3, type MutV3, type V3 } from "./vec";

export const CROUCH_POSE = {
  /** How far the pelvis sinks (m): 0.985 standing → 0.53 kneeling, → 0.64 crouch-walking (the knees less bent). */
  pelvisDrop: 0.455,
  walkDrop: 0.345,
  /** Crouch-walking steps are this share of a standing step's length (short and careful). */
  stride: 0.72,
  /** The chest above the pelvis (0.29 standing): a hunch. */
  chestRise: 0.24,
  /** The torso leans in: the chest this far forward of the pelvis, along the aim (m); the shoulders further still. */
  lean: 0.17,
  shoulderLean: 0.1,
  /** The head above the pelvis (0.685 standing) and forward of it (m). */
  headAbove: 0.6,
  headLean: 0.24,
  /** The gun, the hands and whatever they hold come down with the chest (the pelvis's drop, and this with the hunch), and forward with the lean (m). */
  handsHunch: 0.03,
  handsForward: 0.08,
  /** The chest's forward vector dips (the belly faces down a little). */
  chestDip: 0.45,
  /** The boots' rest spots crouch-walking (forward, right in the hip frame): under the body, a little staggered. */
  walk: [
    [0.14, -0.16],
    [-0.1, 0.15],
  ] as readonly (readonly [number, number])[],
  /** Kneeling (still): the front boot out ahead, the rear one back behind the knee that rests on the ground. */
  kneel: [
    [0.33, -0.21],
    [-0.38, 0.13],
  ] as readonly (readonly [number, number])[],
  /** The kneeling foot is up on its toes: its ankle this much higher (m). */
  toesUp: 0.1,
  /** The stride's bob and the hip sway crouched, as a share of standing. */
  bob: 0.4,
} as const;

/** The sim's crouch amount (0..1, linear in time), eased in and out for the body. */
export function crouchEase(c: number): number {
  const t = clamp01(c);
  return t * t * (3 - 2 * t);
}

/** How still a body is for the kneel: 1 at rest .. 0 striding (`moving`: the gait's 0 still .. 1 striding). */
export const stillOf = (moving: number): number => 1 - smoothstep(0.05, 0.6, moving);

/** How far the pelvis sinks at crouch `c` (eased), `still` at rest: kneeling deepest, crouch-walking less. */
export const pelvisDropOf = (c: number, still: number): number => c * (CROUCH_POSE.walkDrop + (CROUCH_POSE.pelvisDrop - CROUCH_POSE.walkDrop) * still);

/**
 * The boots' rest spots at crouch `c` with `kneel` of the kneel showing:
 * `rest` (standing: square or bladed) blended toward the crouch walk's spots,
 * then toward the kneel's. Writes into and returns `out`.
 */
export function crouchFeet(rest: readonly (readonly [number, number])[], c: number, kneel: number, out: [number, number][]): readonly (readonly [number, number])[] {
  if (c <= 0) return rest;
  for (let i = 0; i < 2; i++) {
    const a = rest[i] ?? [0, 0];
    const w = CROUCH_POSE.walk[i]!;
    const k = CROUCH_POSE.kneel[i]!;
    const o = out[i] ?? (out[i] = [0, 0]);
    const f = a[0] + (w[0] - a[0]) * c;
    const r = a[1] + (w[1] - a[1]) * c;
    o[0] = f + (k[0] - f) * kneel;
    o[1] = r + (k[1] - r) * kneel;
  }
  return out;
}

/**
 * The pole the rear (right) knee bends toward: forward and a little up
 * standing or walking (as `standing`), down and forward kneeling, so the knee
 * drops to the ground with the shin trailing behind it.
 */
export function kneelPole(standing: V3, footYaw: number, kneel: number, out?: MutV3): V3 {
  if (kneel <= 0) return out ? copy3(out, standing) : standing;
  const dx = Math.cos(footYaw) * 0.35;
  const dy = Math.sin(footYaw) * 0.35;
  const x = standing.x + (dx - standing.x) * kneel;
  const y = standing.y + (dy - standing.y) * kneel;
  const z = standing.z + (-1 - standing.z) * kneel;
  return out ? normTo(out, x, y, z) : norm(v3(x, y, z));
}
