/**
 * The tape of a match, kept by whoever steps it (docs/plan D23: every match
 * is recorded from its first tick — the page's own server alone, a dedicated
 * or hosted server for its match): the sim's recorder (sim/replay.ts) with
 * its commands packed as they are given (src/replay/commands.ts), and the
 * marks a timeline shows — a kill, a match's end, a mode's own turns — read
 * off each step's events.
 *
 * What it costs: a text compare for each command given in a step, some
 * twenty bytes when that command changed, and the state's hash once a second
 * — about a tick's work a second, and for each human at the controls under
 * 100 KB a minute; bots are in the recipe, and cost nothing.
 *
 * **It stops, and says so** (`status`):
 *
 * - **full** (`TAPE_LIMITS`: an hour of steps, or its commands' bytes): a
 *   match that never ends — the sandbox — is not recorded for hours. The tape
 *   stays what it was: the match up to there;
 * - **lost** (`spoil`): the match can no longer be replayed from its inputs,
 *   because its state was written by hand (the debug API's `game.authority`)
 *   — a replay holds inputs, and would part from what was played. There is
 *   no tape of such a match.
 */
import type { SimEvent } from "../sim/events";
import { ReplayRecorder, type Replay, type ReplayParts, type ReplayRecipe } from "../sim/replay";
import type { CommandSet, Sim } from "../sim/sim";
import { TICK_RATE } from "../sim/types";
import { PackedCommands } from "./commands";
import { MARKS_MOST, type Tape, type TapeMark } from "./tape";

/** How much a tape holds: steps, and bytes of commands. Past either it is full. */
export interface TapeLimits {
  readonly steps: number;
  readonly bytes: number;
}

/** An hour of play, or sixteen megabytes of commands (a dozen players who never rest their aim, for an hour). */
export const TAPE_LIMITS: TapeLimits = { steps: TICK_RATE * 60 * 60, bytes: 16 * 1024 * 1024 };

/** How a match's tape stands. */
export interface TapeStatus {
  /** Steps recorded. */
  readonly steps: number;
  /** Bytes its commands take. */
  readonly bytes: number;
  /** It is full: the match goes on, unrecorded. */
  readonly full: boolean;
  /** Why the match cannot be replayed from it, in a sentence (null: it can). */
  readonly lost: string | null;
}

/**
 * The marks of a step's events (`TapeMark`): a soldier's death as a kill, the mode's own ends and beginnings, a new
 * round (any mode that plays in rounds: the world reset for one — a timeline jumps by them), and a heist's turns — its
 * alarm, the loot taken, a thief caught, its end. An event is told by its type, never by the mode's id.
 */
export function marksOf(step: number, events: readonly SimEvent[], out: TapeMark[]): void {
  for (const e of events) {
    if (e.type === "death") {
      if (e.victimKind === "soldier" && e.summon === undefined) out.push({ step, kind: "kill", a: e.killerId, b: e.victimId });
    } else if (e.type === "roundReset") out.push({ step, kind: "round", a: -1, b: -1 });
    else if (e.type === "mode") out.push({ step, kind: e.what === "end" ? "end" : "start", a: e.what === "end" ? e.winner : e.match, b: -1 });
    else if (e.type === "heist") {
      if (e.what === "phase" && e.phase === "alarm") out.push({ step, kind: "alarm", a: e.by, b: e.target });
      else if (e.what === "loot" || e.what === "caught" || e.what === "won" || e.what === "lost") out.push({ step, kind: e.what, a: e.by, b: e.target });
    }
  }
}

export class TapeRecorder {
  private readonly packed = new PackedCommands();
  private readonly inner: ReplayRecorder;
  private readonly marks: TapeMark[] = [];
  /** The tape as it stood when it filled (its last hash is of that step): null while it records. */
  private sealed: ReplayParts | null = null;
  private lost: string | null = null;

  /** Make it right after the match (`createMatch(recipe)`), then tell it every step (`record`). */
  constructor(
    private readonly sim: Sim,
    recipe: ReplayRecipe,
    private readonly limits: TapeLimits = TAPE_LIMITS,
    /** It begins where the sim stands now (a server's next match), the whole state its start: sim/replay.ts `start`. */
    here = false,
  ) {
    this.inner = new ReplayRecorder(sim, recipe, this.packed, here);
  }

  /** The sim has just taken a step with `commands`: recorded, unless the tape has stopped. */
  record(commands: CommandSet): void {
    if (this.sealed || this.lost !== null) return;
    this.inner.record(commands);
    if (this.marks.length < MARKS_MOST) marksOf(this.inner.recorded, this.sim.log, this.marks);
    // Full: sealed as it stands now — the match up to this step, and its state's hash after it.
    if (this.inner.recorded >= this.limits.steps || this.packed.size >= this.limits.bytes) this.sealed = this.inner.parts();
  }

  /** How the tape stands. */
  get status(): TapeStatus {
    return { steps: this.inner.recorded, bytes: this.packed.size, full: this.sealed !== null, lost: this.lost };
  }

  /** The match can no longer be replayed from its inputs (`why`, in a sentence: its state was written by hand): there is no tape of it from here on. */
  spoil(why: string): void {
    this.lost ??= why;
  }

  /**
   * The tape so far (a copy: recording may go on) — its commands as they are packed, its marks —, or null: the match
   * cannot be replayed (`status.lost` says why). A tape that is full is the match up to where it filled.
   */
  tape(): Tape | null {
    if (this.lost !== null) return null;
    return { ...(this.sealed ?? this.inner.parts()), packed: this.packed.bytes(), marks: this.marks.slice() };
  }

  /** The replay so far, its commands unpacked (tests, a tool); null: the match cannot be replayed. */
  replay(): Replay | null {
    if (this.lost !== null) return null;
    return { ...(this.sealed ?? this.inner.parts()), commands: this.packed.list() };
  }
}
