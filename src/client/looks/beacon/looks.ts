/**
 * How a beacon is drawn (client/renderers/beacon.ts), by its definition's id (BEACONS): the model, and its light — a
 * real light in the world, shadowed, warm; tinted toward the colour of the team that holds its ring, white while the
 * ring is contested — its glare, the dust that drifts through it at night, how it strikes and dies, and the dim glow of
 * the lantern announced next. Nothing is drawn round it: no ring, no wave (the light's pool is the ring).
 */
import type { ModelId } from "../types";

type Rgb = readonly [number, number, number];

export interface BeaconLook {
  readonly model: ModelId;
  /** Its contact shadow's strength. */
  readonly shadow: number;
  /** Its light (at the globe): how far it reaches (m), how strong at full night, its share of that by day, its falloff (render/frame-uniforms.ts), its place in the light budget. */
  readonly light: { readonly radius: number; readonly power: number; readonly day: number; readonly falloff: number; readonly priority: number };
  /** Its colour (linear, at power 1): warm with nobody holding it, near white while it is contested; toward a holder's team colour by `tint` (the team's ring colour, lightened by `pale`). */
  readonly warm: Rgb;
  readonly contested: Rgb;
  readonly tint: number;
  readonly pale: number;
  /** How quickly its colour follows a change of hands (1/s). */
  readonly ease: number;
  /** The glare at the globe: a hot core and a soft halo (sizes, m; strengths at full night), and how much of them the day leaves. */
  readonly glare: { readonly core: number; readonly coreAlpha: number; readonly halo: number; readonly haloAlpha: number; readonly day: number };
  /** Lighting up and going out (s): a stutter as it strikes, a flicker as it dies; and how fast it stutters (per s). */
  readonly strike: number;
  readonly die: number;
  readonly stutter: number;
  /** The lantern announced next: its globe's glow (warming from `from` to `to` over the warning), and its faint pool on the ground (m, power). */
  readonly next: { readonly from: number; readonly to: number; readonly radius: number; readonly power: number };
  /** Dust in its light at night: motes a second, how far round the globe (m), how long each (s). */
  readonly motes: { readonly rate: number; readonly reach: number; readonly life: readonly [number, number] };
}

export const BEACON_LOOKS: Readonly<Record<string, BeaconLook>> = {
  "field-lantern": {
    model: "beacon-lantern",
    shadow: 0.3,
    light: { radius: 6.5, power: 4.2, day: 0.5, falloff: 0.45, priority: 3 },
    warm: [1, 0.7, 0.4],
    contested: [1, 0.94, 0.86],
    tint: 0.55,
    pale: 0.35,
    ease: 3,
    glare: { core: 0.13, coreAlpha: 0.9, halo: 0.55, haloAlpha: 0.14, day: 0.3 },
    strike: 0.7,
    die: 0.6,
    stutter: 22,
    next: { from: 0.3, to: 0.65, radius: 3.6, power: 4.5 },
    motes: { rate: 7, reach: 3.4, life: [3, 6] },
  },
};
