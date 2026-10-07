/**
 * How heavily a body walks (an armour look's `gait`: client/looks/armour/types.ts GaitStyleId) — the rig's numbers
 * for it (rig.ts, gait.ts): a wider stance, the stride, how long a foot is in the air and how high it lifts, how it
 * comes down (a soldier's smooth step, or lifted early and slammed down), the hips rolling over the standing foot, the
 * body dipping as each foot lands and settling back, the bob. Data: a new gait is a row here.
 *
 *  - `heavy`: plates' weight — a little wider, a firmer step, a small dip at each.
 *  - `stomp`: a juggernaut's — wide, deliberate strides, each foot lifted high and slammed down, the whole body jolted
 *    by it and dust thrown up off the ground.
 *  - `waddle`: a bomb suit's — wide and short-stepped, rolling from foot to foot, the arms held out by the padding.
 *  - `servo`: an exoskeleton's — a crisp, quick swing, the foot set down hard and exactly, almost no bob.
 */
import type { GaitStyleId } from "../looks/armour/types";

export interface GaitStyle {
  /** The feet's rest spots apart, × a soldier's. */
  readonly stance: number;
  /** Steps this share of a soldier's at a speed (capped by the sim's footstep, so boots land with their sounds). */
  readonly stride: number;
  /** How long a step's swing takes, × a soldier's (a deliberate step is longer in the air). */
  readonly swing: number;
  /** How high a boot lifts, × a soldier's. */
  readonly lift: number;
  /** How a foot comes down: 0 a soldier's smooth arc .. 1 lifted early, carried, and slammed down at the end. */
  readonly slam: number;
  /** The hips' sway over the standing foot, × a soldier's (a waddle rolls far). */
  readonly sway: number;
  /** How far the body drops as a foot lands (m), springing back. */
  readonly dip: number;
  /** The stride's bob, × a soldier's. */
  readonly bob: number;
  /** Dust kicked up off the ground as each foot lands (client/systems/armour-fx.ts): puffs, and their size (m). */
  readonly dust?: { readonly count: number; readonly size: number };
}

export const GAIT_STYLES: Readonly<Record<GaitStyleId, GaitStyle>> = {
  heavy: { stance: 1.15, stride: 0.95, swing: 1.1, lift: 1.1, slam: 0.35, sway: 1.35, dip: 0.012, bob: 1.15 },
  stomp: { stance: 1.45, stride: 1.0, swing: 1.35, lift: 1.7, slam: 1, sway: 1.9, dip: 0.035, bob: 1.5, dust: { count: 6, size: 0.3 } },
  waddle: { stance: 1.5, stride: 0.8, swing: 1.2, lift: 0.9, slam: 0.4, sway: 2.6, dip: 0.016, bob: 1.3, dust: { count: 2, size: 0.18 } },
  servo: { stance: 1.08, stride: 1.0, swing: 0.8, lift: 1.25, slam: 0.85, sway: 0.6, dip: 0.01, bob: 0.45 },
};

/** The gait style `id` names (undefined: none — a soldier's stride). */
export const gaitStyleOf = (id: GaitStyleId | undefined): GaitStyle | undefined => (id ? GAIT_STYLES[id] : undefined);
