/**
 * How far a sound carries, each way (docs/plan M14: "your own noise ring … at its true reach"): the outline of where
 * it is heard, asked of the hearing rule itself (sim/perception/hearing.ts `hearsAt`: the reach in the open, the
 * weather, and what stands between — walls and shut doors cut it), never worked out again here. In the open it is a
 * circle; behind a wall it falls short.
 *
 * Along a ray out from the sound the rule's answer only goes one way — heard up to a point, then not (what stands
 * between can only grow with the distance) — so that point is found by halving: `STEPS` questions a direction.
 */
import { hearsAt, type HearingContext, type Sound } from "../sim/perception/hearing";

/** The farthest a sound could be heard, as a share of its reach in the open (the weather may carry a footstep further: `rules.stepHearing` goes up to 4). */
const FARTHEST = 4.2;
/** Halvings a direction: to about a thousandth of the farthest. */
const STEPS = 12;

/**
 * Fill `out` with how far (m) a plain ear hears `sound` in each of `out.length` directions round it — direction `i`
 * at `i / out.length` of a turn from +x — and answer the farthest of them (0: it is not heard at all).
 */
export function reachOutline(ctx: HearingContext, sound: Sound, out: Float32Array): number {
  const n = out.length;
  const far = sound.reach * FARTHEST;
  let most = 0;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    let lo = 0;
    let hi = far;
    for (let k = 0; k < STEPS; k++) {
      const mid = (lo + hi) / 2;
      if (hearsAt(ctx, sound.x + dx * mid, sound.y + dy * mid, sound) > 0) lo = mid;
      else hi = mid;
    }
    out[i] = lo;
    if (lo > most) most = lo;
  }
  return most;
}
