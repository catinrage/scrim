/**
 * Fixed-timestep accumulator with render interpolation (Glenn Fiedler's
 * "fix your timestep"). The sim always steps by exactly `dt`; rendering blends
 * the previous and current state by `alpha`. Slow motion scales the time fed
 * in; a spiral of death is avoided by capping steps per frame.
 *
 * It reads no clock: whoever steps a sim feeds it the real time that passed —
 * a page's frame (client/driver.ts), a server's loop (server/match-server.ts).
 */
import { TICK_DT } from "./types";

export class FixedStep {
  /** Game-time multiplier (1, 0.5, 0.25 in the sandbox; 0 pauses). */
  timeScale = 1;
  private acc = 0;
  /** Total game seconds fed in (scaled). */
  elapsed = 0;

  constructor(
    readonly dt = TICK_DT,
    /** Most ticks run for one frame; the rest of a long hitch is dropped. */
    readonly maxSteps = 8,
  ) {}

  /** Feed real seconds since the last frame; returns how many ticks to run now. */
  advance(realSeconds: number): number {
    const scaled = Math.max(0, realSeconds) * this.timeScale;
    this.elapsed += scaled;
    this.acc += scaled;
    let steps = Math.floor(this.acc / this.dt + 1e-9);
    if (steps > this.maxSteps) {
      steps = this.maxSteps;
      this.acc = this.dt * steps;
    }
    this.acc -= steps * this.dt;
    if (this.acc < 0) this.acc = 0;
    return steps;
  }

  /** Blend factor between the previous (0) and current (1) tick for rendering. */
  get alpha(): number {
    return Math.min(1, this.acc / this.dt);
  }

  reset(): void {
    this.acc = 0;
  }
}
