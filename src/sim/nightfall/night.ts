/**
 * The night as it passes (Nightfall: sim/nightfall/types.ts): the hour runs forward from dusk to dawn over the
 * night's length, and the moon's light dims toward the middle of it and comes back — so the world darkens through the
 * day's own machinery (sim/daylight.ts: the sky's keys, how dark it is, how far the dark lets anyone see) and the
 * darkest stretch is the middle. It is a rule of the mode's tick, written into the environment once a tick
 * (sim/environment.ts `setTimeOfDay`: the hour now, no easing; the rules that follow), from the night's own clock
 * and nothing else — deterministic, the same in a replay and on every machine. The client's sky reads it back
 * (client/match-settings.ts), as it reads any hour the sim holds.
 *
 * Plain arithmetic: no transcendental maths (the moon's curve is a parabola).
 */
import type { SimContext } from "../context";
import { wrapHours } from "../daylight";
import { setTimeOfDay } from "../environment";
import type { NightfallState } from "./types";

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/** Hours from `from` forward to `to` round the clock (0..24): dusk at 19:30 to dawn at 05:30 is 10. */
export const hoursForward = (from: number, to: number): number => (((to - from) % 24) + 24) % 24;

/** Seconds of the night gone at sim time `now` (to its end, once it is over). */
export const nightElapsed = (now: number, st: Readonly<NightfallState>): number => (st.endedAt >= 0 ? st.endedAt : now) - st.startedAt;

/** Seconds left until dawn (0 once it is over or there). */
export const untilDawn = (now: number, st: Readonly<NightfallState>): number => Math.max(0, st.length - nightElapsed(now, st));

/** How much of the night has passed at sim time `now`: 0 at dusk .. 1 at dawn. */
export const nightShare = (now: number, st: Readonly<NightfallState>): number => (st.length > 0 ? clamp01(nightElapsed(now, st) / st.length) : 1);

/** The hour when `share` of the night has passed: dusk, then forward round the clock to dawn. */
export const hourAt = (st: Readonly<Pick<NightfallState, "duskHour" | "dawnHour">>, share: number): number => wrapHours(st.duskHour + hoursForward(st.duskHour, st.dawnHour) * clamp01(share));

/** The moon's light when `share` of the night has passed: `moonEdge` at dusk and dawn, `moonMiddle` at the middle, a smooth curve between. */
export function moonAt(st: Readonly<Pick<NightfallState, "moonEdge" | "moonMiddle">>, share: number): number {
  const k = 2 * clamp01(share) - 1;
  return clamp01(st.moonEdge + (st.moonMiddle - st.moonEdge) * (1 - k * k));
}

/** The night's tick: the hour and the moon as they are now, into the environment — and the rules that follow. */
export function stepNight(ctx: SimContext, st: Readonly<NightfallState>): void {
  const share = nightShare(ctx.state.time, st);
  setTimeOfDay(ctx.state, hourAt(st, share), moonAt(st, share));
}
