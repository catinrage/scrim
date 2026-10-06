/**
 * The drone feed breaking up near the edge of its link (the owner's ask, 2026-10-07: "in a storm or a blizzard, the
 * drone's radio signal is disrupted"): below DROPOUT.below of a clear link (sim/drone/link.ts `quality`, the drone's
 * `signal`) the picture drops out now and then — a frame or a few of snow —, more often the weaker the link. The
 * weather's cut of the reach (sim/weather-mix.ts RADIO) brings the edge closer, so in a storm it begins half as far
 * out; and the weather itself grains the picture a little wherever the drone is (`weatherStatic`). A look only: the
 * sim's link is what loses the drone.
 */
import { Rng } from "../../core/rng";
import { RADIO } from "../../sim/weather-mix";

/**
 * Dropouts: below `below` of a clear link, at most `rate` a second (at no link at all, rising as the square of how far
 * under it is), each `min`..`max` s; the weather's own grain: `grain` of the static at its worst cut.
 */
export const DROPOUT = { below: 0.5, rate: 6, min: 0.05, max: 0.22, grain: 0.35 } as const;

/** The feed's dropouts, frame by frame. */
export class FeedDropouts {
  private left = 0;
  private readonly rng: Rng;

  constructor(seed = 0x5eed) {
    this.rng = new Rng(seed);
  }

  /** One frame of `dt` s on a link `signal` clear (0..1): whether the picture is out now. */
  step(signal: number, dt: number): boolean {
    this.left = Math.max(0, this.left - dt);
    if (this.left === 0 && signal < DROPOUT.below) {
      const under = 1 - Math.max(0, signal) / DROPOUT.below;
      if (this.rng.next() < DROPOUT.rate * under * under * dt) this.left = this.rng.range(DROPOUT.min, DROPOUT.max);
    }
    return this.left > 0;
  }

  reset(): void {
    this.left = 0;
  }
}

/** The static the weather lays over the feed wherever the drone is: `weather` the share of the reach it leaves (1: none). */
export const weatherStatic = (weather: number): number => (DROPOUT.grain * (1 - weather)) / RADIO.most;
