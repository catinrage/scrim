/**
 * A replay as a match's server plays it (server/match-server.ts, `ServerOptions.playback`): every tick takes the
 * replay's recorded inputs, the state's hash is held against the recorded one as it goes, and clients only watch.
 */
import { ReplayPlayback, replayProblems, type Replay } from "../sim/replay";
import type { Sim } from "../sim/sim";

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
}

export class Playing {
  /** The replay's inputs, step by step. */
  readonly inputs: ReplayPlayback;
  /** Why it may not play as it was recorded (another build's, other content's). */
  private readonly problems: readonly string[];
  private differsAt = -1;

  constructor(replay: Replay) {
    this.inputs = new ReplayPlayback(replay);
    this.problems = replayProblems(replay);
  }

  /** How it stands (`MatchServer.playback`). */
  get info(): PlaybackInfo {
    const p = this.inputs;
    return { step: p.step, steps: p.replay.steps, over: p.done, differsAt: this.differsAt, problems: this.problems };
  }

  /** A recorded step was played on `sim`: is its state's hash the recorded one, where one was recorded? */
  check(sim: Sim): void {
    if (this.differsAt >= 0) return;
    const { hashEvery, hashes, steps, final } = this.inputs.replay;
    const step = this.inputs.step;
    if (step % hashEvery === 0 && sim.stateHash() !== hashes[step / hashEvery - 1]) this.differsAt = step;
    else if (step === steps && sim.stateHash() !== final) this.differsAt = step;
  }
}
