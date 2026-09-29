/**
 * Smoke clouds (PLAN §4 "Grenades"): a smoke grenade's cloud of SMOKE_RADIUS
 * blocks sight until 15 s after it starts (its size and density over time are
 * `smokeExtent()`, sim/smoke.ts), then ends. Bullets and HE blasts carve holes
 * through it for a moment (sim/smoke-carve.ts). It drifts downwind on the one
 * wind (`smokeDrift`), its holes with it, from the canister, never off the
 * ground the canister lies on.
 *
 * Since the area framework (foundation P5) a cloud is an area of the smoke
 * definition (content/areas.ts SMOKE_AREA, stepped by sim/areas/area.ts); its
 * numbers are named here for the code that reads clouds.
 */
import { areaDrift } from "./areas/drift";
import { SMOKE_AREA } from "./content/areas";
import type { SimRules } from "./state";

/** Full radius of a smoke cloud (m). */
export const SMOKE_RADIUS = SMOKE_AREA.radius;
/** Seconds a cloud lasts: dense enough to block sight for 15 s, then thinning away. */
export const SMOKE_DURATION = SMOKE_AREA.duration;
/** Clouds at once; the oldest ends first. */
export const MAX_SMOKES = SMOKE_AREA.max;
/**
 * A cloud's centre drifts at this share of the wind (sim/weather.ts windAt):
 * the canister keeps feeding it where it lies, so the cloud leans downwind
 * rather than sailing off — about 1.5 m over its life in the default breeze
 * (2 m/s) — and never faster than SMOKE_DRIFT_MAX (m/s) in a gale.
 */
export const SMOKE_WIND_SHARE = SMOKE_AREA.drift.share;
export const SMOKE_DRIFT_MAX = SMOKE_AREA.drift.max;

/** How fast a cloud's centre drifts at sim time `time` (m/s), on the rules' wind; written into `out`. */
export function smokeDrift(rules: Readonly<SimRules>, time: number, out: { x: number; y: number } = { x: 0, y: 0 }): { x: number; y: number } {
  return areaDrift(SMOKE_AREA.drift, rules, time, out);
}
