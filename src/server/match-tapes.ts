/**
 * The tapes of the matches a server plays (docs/plan D23; src/replay/recorder.ts): the match it steps is recorded from
 * its first tick — and, where its host asks for a tape a match (`ServerOptions.tapeEnds`: a dedicated or hosted
 * server, server/taping.ts), each match that begins after it has a tape of its own, beginning at that match's first
 * tick: the state the sim stands in there is the tape's start (sim/replay.ts `start`), and plays to the same end as
 * the match itself. A match begins:
 *
 * - by its mode's own word (`mode` "start": the next match after an intermission);
 * - by a restart (`reset`: `mp.restartgame`, a match that stood over started again, an operator's reset);
 * - and a tape that is full (`TAPE_LIMITS`: an hour, or its bytes) goes on in the next — a match that never ends (the
 *   sandbox) is recorded for as long as the server runs, an hour a tape.
 *
 * A listener only marks it; the tape is cut between two ticks, before the next is made (`beforeStep`): the tape so
 * far is handed to the host, and the next begins where the sim stands. **A match keyed afresh**: where the match's
 * spread has a key (`SimState.salt`, sim/random.ts — what a client must never know), each new match gets a key of its
 * own as its tape begins (from the host's `dice`): a finished match's file, which a player may fetch, holds the key of that match
 * alone, never the one in play. (The new tape begins at the state with the new key: it replays to the bit.) Without a host that asks, there is one tape
 * for the match server's life, and it stops when it is full (a page's own match: client/replays/keeper.ts).
 */
import { TapeRecorder, type TapeLimits, type TapeStatus } from "../replay/recorder";
import { freshSalt } from "../sim/random";
import type { Tape } from "../replay/tape";
import type { Replay, ReplayRecipe } from "../sim/replay";
import type { CommandSet, Sim } from "../sim/sim";
import { TICK_RATE } from "../sim/types";

/** Why a tape ended: the next match began by its mode's word, by a restart, or the tape was full. */
export type TapeEnd = "match" | "restart" | "full";

/** A tape this short when a match begins is no match's (a mode that says it begins as it is made): it is let go, not handed over. */
const SHORTEST = TICK_RATE;

export class MatchTapes {
  private recorder: TapeRecorder;
  /** A match began since the last tick (and how): the tape is cut before the next. */
  private begun: TapeEnd | null = null;
  /** Why the match cannot be replayed (its state was written by hand): every tape after it says so too. */
  private lost: string | null = null;

  constructor(
    private readonly sim: Sim,
    private readonly recipe: ReplayRecipe,
    private readonly limits: TapeLimits | undefined,
    /** A tape has ended (`why`): the host keeps it. Absent: one tape, which stops when it is full. */
    private readonly ends?: (tape: Tape, why: TapeEnd) => void,
    /** The host's dice, for a fresh key for the spread of each match that begins (absent: the match has none to change). */
    private readonly dice?: () => number,
  ) {
    this.recorder = new TapeRecorder(sim, recipe, limits);
    if (!ends) return;
    // (Only marked here: a listener runs once the tick is whole, and the tape is cut before the next.)
    sim.events.on("mode", (e) => void (e.what === "start" && (this.begun ??= "match")));
    sim.events.on("reset", () => void (this.begun = "restart"));
  }

  /** Before a tick is made: a match that began since the last one — or a tape that is full — has its tape cut here. */
  beforeStep(): void {
    if (!this.ends) return;
    const why = this.begun ?? (this.recorder.status.full ? "full" : null);
    this.begun = null;
    if (!why) return;
    const old = this.recorder.tape();
    // (Keyed afresh before the new tape's state is taken: the key is part of it, and nothing of it was sent to anyone.)
    if (this.dice && this.sim.state.salt) this.sim.state.salt = [...freshSalt(this.dice)];
    this.recorder = new TapeRecorder(this.sim, this.recipe, this.limits, true);
    if (this.lost !== null) this.recorder.spoil(this.lost);
    if (old && old.steps >= SHORTEST) this.ends(old, why);
  }

  /** The sim has just taken a step with `commands`. */
  record(commands: CommandSet): void {
    this.recorder.record(commands);
  }

  /** The tape of the match that runs, so far (null: it cannot be replayed). */
  tape(): Tape | null {
    return this.recorder.tape();
  }

  replay(): Replay | null {
    return this.recorder.replay();
  }

  get status(): TapeStatus {
    return this.recorder.status;
  }

  spoil(why: string): void {
    this.lost ??= why;
    this.recorder.spoil(why);
  }
}
