/**
 * Adaptive resolution (ported from Sonic Sense's App; made robust in the M6
 * performance pass): lower the internal render scale when frames run long,
 * creep back up when there is headroom.
 *
 * Frames are judged a second at a time, on the mean of the window without its
 * slowest ADAPT.trim share: an isolated stall (a GC pause, a driver busy
 * optimising a shader, another program on the GPU) is not load, and must not
 * cost a minute of blurry frames. When frames are catastrophically slow
 * (judged above ADAPT.panic) it drops further in one go.
 *
 * Hysteresis: it drops above ADAPT.slow and raises below ADAPT.fast, and a
 * raise waits ADAPT.retry after a drop. A raise that fails (the frames are too
 * slow soon after it) is undone, and doubles that wait up to ADAPT.retryMax; a
 * raise that holds for a long spell forgets the failures. So near a cliff (a
 * level that barely does not fit) it tries again rarely instead of flapping.
 * The graphics quality sets the ceiling (maxScale): lowered, the scale comes
 * down to it at once; raised, it goes up to it at once (the player asked) and
 * the frames are judged afresh from there.
 *
 * A drop must pay: if the next judged window is not at least ADAPT.gain
 * faster, frames are not slow for their pixels (the CPU, the driver, another
 * program on the GPU) and a lower resolution would only blur the picture, so
 * the drop is undone and drops wait ADAPT.futile (doubling up to futileMax).
 */
export interface Scalable {
  renderScale: number;
}

export const ADAPT = {
  /** Lowest render scale. */
  minScale: 0.5,
  /** Seconds of frames judged together. */
  window: 1,
  /** Share of a window's slowest frames left out of its mean. */
  trim: 0.15,
  /** Judged frame time (s) above which the scale drops, and below which it may rise. */
  slow: 0.024,
  fast: 0.0175,
  /** Steps down and up. */
  down: 0.1,
  up: 0.05,
  /** Seconds before frames are judged again after a drop, and after a raise. */
  coolDown: 3,
  coolUp: 8,
  /** Seconds after a drop before a raise is tried; doubled by each failed raise up to retryMax. */
  retry: 10,
  retryMax: 160,
  /** A drop this soon (s) after a raise means the raise failed. */
  failWithin: 12,
  /** A raise that holds this long (s) forgets the failures. */
  steady: 90,
  /** A drop must make the judged frame this much faster (fraction), else it is undone. */
  gain: 0.05,
  /** Seconds with no drop after a futile one; doubled by each futile drop up to futileMax. */
  futile: 30,
  futileMax: 300,
  /** Judged above this (s, under 10 fps): drop panicDown instead of down. */
  panic: 0.1,
  panicDown: 0.2,
  /** Margin above a frame cap's interval (s) before the scale drops, and before it may rise again. */
  capSlowSlack: 0.006,
  capFastSlack: 0.002,
} as const;

/** Frames kept per window (more are not needed to judge it). */
const WINDOW_FRAMES = 256;

export class AdaptiveResolution {
  /** Mean frame interval (s) over the last judged window, for the stats overlay. */
  lastAverage = 0;
  /** What the last window was judged on (s): its mean without the slowest frames. */
  lastJudged = 0;
  private ceiling = 1;
  private cooldown = 3;
  private clock = 0;
  private windowTime = 0;
  private readonly frames = new Float32Array(WINDOW_FRAMES);
  private readonly sorted = new Float32Array(WINDOW_FRAMES);
  private count = 0;
  private lastDrop = -Infinity;
  private lastRaise = -Infinity;
  private retry: number = ADAPT.retry;
  /** After a drop: the scale it left and the judged frame before it (-1: none pending). */
  private probeFrom = -1;
  private probeBefore = 0;
  private noDropUntil = -Infinity;
  private futileWait: number = ADAPT.futile;
  /** Following the frames (see `adaptive`). */
  private on = true;
  /** Active frame cap (fps, 0: uncapped) from the last update; a change invalidates in-flight samples. */
  private lastCapFps = 0;

  constructor(private readonly target: Scalable) {}

  /** Highest render scale (the graphics quality's); lowering it applies at once. */
  get maxScale(): number {
    return this.ceiling;
  }

  set maxScale(v: number) {
    const next = Math.min(1, Math.max(ADAPT.minScale, v));
    // Raised (the player asked for more): the picture follows at once, and the frames are judged afresh from there.
    const raised = next > this.ceiling;
    this.ceiling = next;
    if (this.target.renderScale > next || raised || !this.on) {
      this.target.renderScale = next;
      // A drop being judged no longer says anything about the new scale.
      this.probeFrom = -1;
      if (raised) this.settle(ADAPT.coolDown);
    }
  }

  /**
   * Whether the scale follows the frames (the settings' "Adaptive resolution"). Off, it is held at the ceiling whatever
   * the frames take; the frame time is still measured (the stats overlay reads it).
   */
  get adaptive(): boolean {
    return this.on;
  }

  set adaptive(on: boolean) {
    if (on === this.on) return;
    this.on = on;
    this.probeFrom = -1;
    if (!on) this.target.renderScale = this.ceiling;
  }

  /** Give the resolution a few seconds to settle (after loading). */
  settle(seconds = 2): void {
    this.cooldown = seconds;
    this.resetWindow();
  }

  update(frameSeconds: number, capFps = 0): void {
    // A hidden tab's gap is not a frame.
    if (frameSeconds > 1) return;
    const cap = Number.isFinite(capFps) && capFps > 0 ? capFps : 0;
    if (cap !== this.lastCapFps) {
      this.lastCapFps = cap;
      this.probeFrom = -1;
      this.resetWindow();
    }
    this.clock += frameSeconds;
    this.cooldown -= frameSeconds;
    // A raise that has held for a long spell: the old failures no longer say anything.
    if (this.lastRaise > this.lastDrop && this.clock - this.lastRaise > ADAPT.steady) this.retry = ADAPT.retry;
    if (this.count < WINDOW_FRAMES) this.frames[this.count++] = frameSeconds;
    this.windowTime += frameSeconds;
    if (this.windowTime < ADAPT.window) return;
    this.judgeWindow();
    this.resetWindow();
    if (!this.on || this.cooldown > 0) return;
    if (this.probeFrom >= 0 && !this.dropPaid()) return;
    const r = this.target;
    const capTarget = cap > 0 ? 1 / cap : 0;
    const slow = capTarget > 0 ? Math.max(ADAPT.slow, capTarget + ADAPT.capSlowSlack) : ADAPT.slow;
    const fast = capTarget >= ADAPT.fast ? capTarget + ADAPT.capFastSlack : ADAPT.fast;
    if (this.lastJudged > slow && r.renderScale > ADAPT.minScale && this.clock >= this.noDropUntil) this.drop(slow);
    else if (this.lastJudged < fast && r.renderScale < this.ceiling && this.clock - this.lastDrop >= this.retry) this.raise();
  }

  private judgeWindow(): void {
    const n = this.count;
    const s = this.sorted.subarray(0, n);
    s.set(this.frames.subarray(0, n));
    s.sort();
    const keep = Math.max(1, Math.ceil(n * (1 - ADAPT.trim)));
    let sum = 0;
    for (let i = 0; i < keep; i++) sum += s[i]!;
    this.lastJudged = sum / keep;
    this.lastAverage = this.windowTime / Math.max(1, n);
  }

  /** Too slow: undo a raise that just failed (and wait longer to try again), else step down (and check it paid). */
  private drop(slow: number = ADAPT.slow): void {
    const r = this.target;
    const failed = this.clock - this.lastRaise < ADAPT.failWithin;
    if (failed) this.retry = Math.min(ADAPT.retryMax, this.retry * 2);
    const panic = Math.max(ADAPT.panic, slow * 2);
    const step = this.lastJudged > panic ? ADAPT.panicDown : failed ? ADAPT.up : ADAPT.down;
    // Undoing a failed raise returns to a level known to fit; any other drop is a bet on fill rate.
    this.probeFrom = failed ? -1 : r.renderScale;
    this.probeBefore = this.lastJudged;
    r.renderScale = Math.max(ADAPT.minScale, Math.round((r.renderScale - step) * 100) / 100);
    this.lastDrop = this.clock;
    this.cooldown = ADAPT.coolDown;
  }

  /** The first window judged after a drop: did it pay? If not, undo it and hold off (false: nothing more this window). */
  private dropPaid(): boolean {
    const from = this.probeFrom;
    this.probeFrom = -1;
    if (this.lastJudged < this.probeBefore * (1 - ADAPT.gain)) {
      this.futileWait = ADAPT.futile;
      return true;
    }
    this.target.renderScale = Math.min(from, this.ceiling);
    this.noDropUntil = this.clock + this.futileWait;
    this.futileWait = Math.min(ADAPT.futileMax, this.futileWait * 2);
    this.cooldown = ADAPT.coolDown;
    return false;
  }

  private raise(): void {
    const r = this.target;
    r.renderScale = Math.min(this.ceiling, Math.round((r.renderScale + ADAPT.up) * 100) / 100);
    this.lastRaise = this.clock;
    this.cooldown = ADAPT.coolUp;
  }

  private resetWindow(): void {
    this.count = 0;
    this.windowTime = 0;
  }
}
