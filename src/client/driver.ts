/**
 * The seam between the game and the sim it shows (the sim boundary; docs/plan
 * M4.9's `SimDriver`, the network spike's answer 2). The game does three
 * things with its sim: it advances it once a frame, it hands it actions, and
 * it reads it — the state and the events — through a read-only view. A
 * `SimDriver` is exactly that, and nothing above it knows where the sim's
 * ticks come from.
 *
 * Today there is one: `LocalDriver`. The sim lives in the page and is
 * stepped here, tick by tick, on the fixed-step loop — as it always was. A
 * loopback driver (single player through an in-process server) and a remote
 * one (a never-stepped replica fed by a server's states and events) plug in
 * here later (`GameOptions.driver`); they are not built.
 */
import type { Dispatch } from "../sim/actions";
import type { CommandSet, Sim } from "../sim/sim";
import type { SimEvents, SimView } from "../sim/view";
import { FixedStep } from "./loop";

export interface SimDriver {
  /** The sim as the client reads it: its state and its queries (sim/view.ts). */
  readonly view: SimView;
  /** What happens in it, to subscribe to (handlers run as its ticks do). */
  readonly events: SimEvents;
  /** How far the frame stands between the last tick and the next, 0..1: what rendering blends by. */
  readonly alpha: number;
  /** Game time per real second: 1, slow motion's ½ or ¼, 0 while paused. */
  timeScale: number;
  /**
   * Advance by `realSeconds` of real time: every tick now due is made, and `commands()` is asked for each one's
   * commands just before it (so a command is sampled per tick, never per frame). Returns the ticks made.
   */
  advance(realSeconds: number, commands: () => CommandSet): number;
  /** Hand the sim an action (sim/actions.ts). Answers what it did when that is known at once. */
  dispatch: Dispatch;
  /** Start counting time afresh (after a restart: no fraction of a tick left over). */
  resync(): void;
  /**
   * The match is over for this client (it starts another, or goes back to its menu: client/session): nothing more
   * comes from the sim — every listener on its events is let go, whoever subscribed and whether or not it kept its
   * way to unsubscribe. A driver that is closed is not advanced again.
   */
  close(): void;
}

/** How a game gets its driver for the sim it made (`GameOptions.driver`). */
export type DriverFactory = (sim: Sim) => SimDriver;

/** Past this many logged actions the driver keeps the newest half (sim/sim.ts `actionLog`): a replay's recorder keeps its own record. */
const LOG_CAP = 4096;

/** What is told every step a driver makes, with the commands it gave the sim (a replay's recorder: sim/replay.ts). */
export interface StepRecorder {
  record(commands: CommandSet): void;
}

/** The sim stepped in the page: today's game. */
export class LocalDriver implements SimDriver {
  /** The fixed-step accumulator: the sim steps by exactly one tick at a time, rendering blends between two. */
  readonly loop = new FixedStep();
  /** Told each step as it is made (a replay being recorded); null: nobody. */
  recorder: StepRecorder | null = null;

  constructor(readonly sim: Sim) {}

  get view(): SimView {
    return this.sim;
  }

  get events(): SimEvents {
    return this.sim.events;
  }

  get alpha(): number {
    return this.loop.alpha;
  }

  get timeScale(): number {
    return this.loop.timeScale;
  }

  set timeScale(scale: number) {
    this.loop.timeScale = scale;
  }

  advance(realSeconds: number, commands: () => CommandSet): number {
    const ticks = this.loop.advance(realSeconds);
    for (let i = 0; i < ticks; i++) {
      const given = commands();
      this.sim.step(given);
      this.recorder?.record(given);
    }
    const log = this.sim.actionLog;
    // (While a match is recorded the log is trimmed only once a step has been made: the recorder took what was logged
    // up to it, and has yet to see what was dispatched since.)
    if (log.length > LOG_CAP && (ticks > 0 || !this.recorder)) log.splice(0, log.length - LOG_CAP / 2);
    return ticks;
  }

  dispatch: Dispatch = (action) => this.sim.dispatch(action);

  resync(): void {
    this.loop.reset();
  }

  close(): void {
    this.sim.events.clear();
  }
}
