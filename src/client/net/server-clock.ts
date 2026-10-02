/**
 * The server's clock as a client knows it (docs/plan M8.2: clock sync): the
 * tick whose state would be arriving now, from when the states have been
 * arriving.
 *
 * The client counts ticks of its own, at the match's pace, from the real
 * time it is given (`move`). Each state names its tick (`step`) and arrives
 * at some count of the client's; the difference is an **offset**. A link
 * only ever delays, so the largest offset of late — the state that came the
 * quickest — is the server's clock as seen from here, less the least time
 * the way down takes; what the others fall short of it by is how **late**
 * each came. Nothing is compared across the link but tick numbers: no wall
 * clock is exchanged.
 *
 * Two things are read off it: `time(now)`, which both of the client's own
 * clocks are slaved to (client/net/playout.ts, behind it; client/net/
 * command-clock.ts, ahead of it), and `late`, the latest a state came of
 * late — what the play-out buffer has to hold. A **stall** is left out of
 * that: a state that came more than `STALL` late, and those that came on its
 * heels (what a stream held back behind a lost message arrives all at once:
 * of such a burst only the first tells how late the link was).
 */
import { TICK_RATE } from "../../sim/types";
import { STALL, WINDOW } from "./tuning";

/** States that arrive less than this apart (ms: a quarter of a tick) came in one burst. */
const BURST_GAP = 1000 / TICK_RATE / 4;
/** When this many states in a row (a quarter of a second) all came a stall's length later than the quickest remembered, the link has turned slower for good: what came before no longer tells of it. */
const RECENT = 16;

export class ServerClock {
  /** The client's own count of ticks (real time at the match's pace), as of `at` (ms). */
  private local = 0;
  private at: number;
  private scale: number;
  /** The last WINDOW states' offsets: each one's tick − the client's count as it came; and whether it came on the heels of the one before. */
  private readonly offsets = new Float64Array(WINDOW);
  private readonly followed = new Uint8Array(WINDOW);
  private count = 0;
  private head = 0;
  /** When the last state arrived (ms). */
  private arrivedAt = Number.NEGATIVE_INFINITY;
  /** The largest offset in the window: the quickest state. */
  private best: number;
  /** The newest tick a state has told of: one that is not newer says nothing of the clock (a state sent between two ticks). */
  private newest: number;
  /** The latest a state came of late, in ticks, stalls left out (`STALL`). */
  late = 0;
  /** How late the last state came, in ticks. */
  lastLate = 0;

  /** `step`: the server's tick as the client joined (the hello's), which arrived at `now` (ms). */
  constructor(step: number, now: number, scale = 1) {
    this.at = now;
    this.scale = scale;
    this.best = step;
    this.newest = step;
  }

  /** The client's own count of ticks at `now` (ms). */
  ticks(now: number): number {
    return this.local + ((Math.max(now, this.at) - this.at) / 1000) * TICK_RATE * this.scale;
  }

  /** Time has passed: the client's count as of `now`. */
  move(now: number): number {
    this.local = this.ticks(now);
    this.at = Math.max(now, this.at);
    return this.local;
  }

  /**
   * The match's pace changed (the server's word, as it arrives). The server changed its pace a way's time before the
   * client heard: what the states told of its clock until now no longer holds, and the next one tells it afresh.
   */
  pace(scale: number, now: number): void {
    this.move(now);
    this.scale = scale;
    this.count = this.head = 0;
    this.late = 0;
  }

  /** The server's tick as seen from here at `now`: the tick whose state would be arriving, had it come as quick as the quickest. */
  time(now: number): number {
    return this.ticks(now) + this.best;
  }

  /** The server's clock less the client's own count: what `time` adds to it. */
  get offset(): number {
    return this.best;
  }

  /** A state of tick `step` arrived at `now`. */
  arrive(step: number, now: number): void {
    if (step <= this.newest) return;
    this.newest = step;
    const offset = step - this.ticks(now);
    this.offsets[this.head] = offset;
    this.followed[this.head] = now - this.arrivedAt < BURST_GAP ? 1 : 0;
    this.arrivedAt = now;
    this.head = (this.head + 1) % WINDOW;
    const n = (this.count = Math.min(WINDOW, this.count + 1));
    let best = offset;
    for (let i = 0; i < n; i++) if (this.offsets[i]! > best) best = this.offsets[i]!;
    if (n >= RECENT) {
      // The quickest of the last few: a stall's length behind the quickest of all, and the link is another one now.
      let recent = offset;
      for (let j = 1; j < RECENT; j++) recent = Math.max(recent, this.offsets[(this.head - 1 - j + 2 * WINDOW) % WINDOW]!);
      if (recent < best - STALL) {
        for (let j = RECENT; j < n; j++) this.offsets[(this.head - 1 - j + 2 * WINDOW) % WINDOW] = Number.NEGATIVE_INFINITY;
        best = recent;
      }
    }
    this.best = best;
    // How late each came, against the quickest; the latest of them that was no stall, nor came behind one.
    let late = 0;
    for (let i = 0; i < n; i++) {
      const l = best - this.offsets[i]!;
      if (l <= STALL && l > late && this.followed[i] === 0) late = l;
    }
    this.late = late;
    this.lastLate = best - offset;
  }
}
