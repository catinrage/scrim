/**
 * A replay played with a head that can be put anywhere (docs/plan D23: a
 * timeline to scrub): the sim is stepped with the recorded inputs as ever
 * (sim/replay.ts `ReplayPlayback`), and **keyframes** — the whole of the sim
 * as it stood (sim/snapshot.ts), taken every two seconds as the head passes
 * — let it jump:
 *
 * - **back, or to anywhere it has been**: the keyframe at or before the step
 *   asked for is loaded and the steps from there are run again — at most a
 *   keyframe's spacing of them, never the match from its start;
 * - **ahead of everywhere it has been**: it runs on from where it is, as
 *   fast as its host lets it (`seek` runs a share of the way at a time, so a
 *   page stays alive while it does), leaving keyframes behind it.
 *
 * The state after a jump is the state a straight run has at that step, to
 * the bit: a snapshot holds everything the future depends on, and the head's
 * own place in the inputs is a function of the step alone
 * (`ReplayPlayback.jump`) — tests/replay-seek.test.ts holds that over a
 * whole match in every mode.
 *
 * Keyframes are thinned as they grow in number (every other one goes, and
 * their spacing doubles), so a long match keeps as many as a short one: a
 * jump then re-runs a little more.
 *
 * As it goes it holds the state's hash against the recorded one, once a
 * second (`differsAt`), where the head passes for the first time in order —
 * and never claims a difference a jump could have made.
 */
import { ReplayPlayback, replayProblems, type Replay } from "./replay";
import { scriptHash, type ScriptRef, type ScriptResolver } from "./scripts/host";
import type { Sim } from "./sim";
import type { SimSnapshot } from "./snapshot";
import { TICK_RATE } from "./types";

/** Steps between two keyframes at first: two seconds (a jump runs at most that again: a few frames' worth). */
export const KEYFRAME_EVERY = 2 * TICK_RATE;
/**
 * Keyframes kept at most — ten minutes of a match at the first spacing; a five-a-side's is some 40 KB, a big map's
 * sixteen soldiers' three times that — : past it every other one goes, and the spacing doubles.
 */
export const KEYFRAMES_MOST = 300;

interface Keyframe {
  readonly step: number;
  readonly snapshot: SimSnapshot;
  readonly scripts: readonly ScriptRef[];
}

/** How a run keeps its keyframes (the defaults: `KEYFRAME_EVERY`, `KEYFRAMES_MOST`; a test's own, to see them thinned in a short match). */
export interface KeyframePlan {
  readonly every?: number;
  readonly most?: number;
}

/** How a replay being played stands. */
export interface PlaybackInfo {
  /** Steps played so far, of `steps`. */
  readonly step: number;
  readonly steps: number;
  /** Every recorded step has been played: the world stands still. */
  readonly over: boolean;
  /** The first step after which the state's hash was not the recorded one (-1: none so far). */
  readonly differsAt: number;
  /** Why it may not play as it was recorded (another build's, other content's); none: []. */
  readonly problems: readonly string[];
  // appended (a head that can be put anywhere)
  /** The step it is on its way to (a jump under way); null: it plays. */
  readonly seeking?: number | null;
  /** The furthest step it has reached: anywhere up to it is a short jump. */
  readonly reached?: number;
}

export class ReplayRun {
  /** The replay's inputs, step by step. */
  readonly inputs: ReplayPlayback;
  private readonly problems: readonly string[];
  private differsAt = -1;
  /** Keyframes in step order (the first: step 0, the match as it was made). */
  private readonly keyframes: Keyframe[] = [];
  private every: number;
  private readonly most: number;
  /** The furthest step reached, and the furthest whose hash was held against the recorded one. */
  private reached = 0;
  private checked = 0;
  /** The step a jump is on its way to (null: none). */
  private target: number | null = null;

  /** `sim`: the replay's match, as it was made (its recipe's `createMatch`, or `replayMatch`) and not yet stepped — put at the replay's `start` here, where it has one. */
  constructor(
    readonly replay: Replay,
    sim: Sim,
    plan: KeyframePlan = {},
    private readonly resolve?: ScriptResolver,
  ) {
    if (replay.start) sim.loadState(replay.start);
    this.every = Math.max(1, Math.floor(plan.every ?? KEYFRAME_EVERY));
    this.most = Math.max(2, Math.floor(plan.most ?? KEYFRAMES_MOST));
    this.inputs = new ReplayPlayback(replay);
    this.problems = replayProblems(replay, resolve);
    this.keyframes.push({ step: 0, snapshot: sim.snapshot(), scripts: sim.scripts.refs() });
  }

  /** How it stands. */
  get info(): PlaybackInfo {
    const p = this.inputs;
    return { step: p.step, steps: this.replay.steps, over: p.done, differsAt: this.differsAt, problems: this.problems, seeking: this.target, reached: this.reached };
  }

  /** Every recorded step has been played. */
  get over(): boolean {
    return this.inputs.done;
  }

  /** A jump is under way (`seek`): the head is not where it was asked to be yet. */
  get seeking(): boolean {
    return this.target !== null;
  }

  /** Keyframes held (tests, a debug readout). */
  get frames(): number {
    return this.keyframes.length;
  }

  /** Play the next recorded step on `sim`. False: it is over, and nothing was done. */
  step(sim: Sim): boolean {
    const inputs = this.inputs.next();
    if (!inputs) return false;
    sim.step(inputs.commands, inputs.actions);
    // What was done after the last step (a rule changed while it stood paused) comes with it: the end is the recorded one.
    if (this.inputs.done) for (const action of this.inputs.trailing()) sim.dispatch(action);
    const step = this.inputs.step;
    this.check(sim, step);
    if (step > this.reached) this.reached = step;
    if (step % this.every === 0) this.keep(sim, step);
    return true;
  }

  /**
   * Put the head at `step` (held to the replay's length): the nearest keyframe at or before it is loaded into `sim` —
   * unless the head stands between that keyframe and the step already — and the steps from there are run, `most` of
   * them at a time (default: all of them). True once it is there; false: more are left — call `seek` again (no step
   * named: on toward the same one).
   */
  seek(sim: Sim, step?: number, most = Number.POSITIVE_INFINITY): boolean {
    if (step !== undefined) {
      const to = Math.max(0, Math.min(this.replay.steps, Math.floor(step)));
      this.target = to;
      const from = this.before(to);
      // (Run on from where it stands when that is nearer than the keyframe: a jump a little way ahead loads nothing.)
      if (this.inputs.step > to || this.inputs.step < from.step) {
        this.restoreScripts(sim, from.scripts);
        sim.loadState(from.snapshot);
        this.inputs.jump(from.step);
      }
    }
    const to = this.target;
    if (to === null) return true;
    for (let run = 0; this.inputs.step < to; run++) {
      if (run >= most) return false;
      if (!this.step(sim)) break;
    }
    this.target = null;
    return true;
  }

  /** The last keyframe at or before `step` (there is always one: the match as it was made). */
  private before(step: number): Keyframe {
    const frames = this.keyframes;
    let lo = 0;
    let hi = frames.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (frames[mid]!.step <= step) lo = mid;
      else hi = mid - 1;
    }
    return frames[lo]!;
  }

  /** Keep the sim as it stands after `step`, if none is kept there. */
  private keep(sim: Sim, step: number): void {
    const frames = this.keyframes;
    if (this.before(step).step === step) return;
    const frame = { step, snapshot: sim.snapshot(), scripts: sim.scripts.refs() };
    // (In step order: a jump back and a run through again add none; a run past the last adds at the end.)
    let at = frames.length;
    while (at > 0 && frames[at - 1]!.step > step) at--;
    frames.splice(at, 0, frame);
    if (frames.length <= this.most) return;
    // Too many: every other one goes (the first stays), and from here on they are taken twice as far apart.
    this.every *= 2;
    for (let i = frames.length - 1; i > 0; i--) if (frames[i]!.step % this.every !== 0) frames.splice(i, 1);
  }

  /** Bring `sim.scripts` back to the attached/staged set of a keyframe before its snapshot is loaded. */
  private restoreScripts(sim: Sim, want: readonly ScriptRef[]): void {
    const refs = this.replay.scripts;
    if (!refs || refs.length === 0) return;
    const current = sim.scripts.refs();
    let keep = 0;
    while (keep < current.length && keep < want.length && current[keep]!.id === want[keep]!.id && current[keep]!.hash === want[keep]!.hash) keep++;
    for (let i = current.length - 1; i >= keep; i--) sim.scripts.detach(current[i]!.id);
    if (this.resolve) {
      for (let i = keep; i < want.length; i++) {
        const ref = want[i]!;
        const mod = this.resolve(ref);
        if (!mod || scriptHash(mod.source) !== ref.hash || mod.runtime !== ref.runtime) continue;
        sim.scripts.attach(mod);
      }
      for (const ref of refs) {
        if (!ref.later || sim.scripts.has(ref.id)) continue;
        const mod = this.resolve(ref);
        if (mod && scriptHash(mod.source) === ref.hash && mod.runtime === ref.runtime) sim.scripts.stage(mod);
      }
    }
  }

  /** A recorded step was played on `sim`: is its state's hash the recorded one, where one was recorded and the head passes for the first time? */
  private check(sim: Sim, step: number): void {
    if (this.differsAt >= 0 || step <= this.checked) return;
    this.checked = step;
    const { hashEvery, hashes, steps, final } = this.replay;
    if (step % hashEvery === 0 && sim.stateHash() !== hashes[step / hashEvery - 1]) this.differsAt = step;
    else if (step === steps && sim.stateHash() !== final) this.differsAt = step;
  }
}
