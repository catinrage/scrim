/**
 * A replay played in the page (docs/plan M3.10, D23; sim/replay.ts): the
 * match is made from the replay's recipe and stepped with its recorded
 * inputs — so every client system, the HUD and the audio show it as they
 * showed the match itself. `?replay=<file>` opens one (src/main.ts).
 *
 * The page's server plays it (server/match-server.ts `playback`): its ticks
 * take the replay's commands and actions, never the page's, and the game
 * watches as a client of it (`replayOptions`).
 *
 * `ReplayDriver` is the same without a server, for a sim stepped in the page
 * (`GameOptions.local`: the fallback of one release): it advances the sim
 * with the replay's inputs; it takes no action (what the page's settings and
 * panels ask of the match is refused: the recorded inputs are the whole of
 * it); and it checks the state's hash against the recorded one every second
 * (`differsAt`). When the replay is over the world stands still.
 */
import { mapById } from "../maps";
import { refused, type Dispatch } from "../sim/actions";
import { parseReplay, ReplayPlayback, replayProblems, type Replay } from "../sim/replay";
import type { CommandSet, Sim } from "../sim/sim";
import type { SimEvents, SimView } from "../sim/view";
import type { SimDriver } from "./driver";
import type { GameOptions } from "./game-options";
import { FixedStep } from "./loop";

export class ReplayDriver implements SimDriver {
  readonly loop = new FixedStep();
  private readonly playback: ReplayPlayback;
  /** The first step after which the state's hash was not the recorded one (-1: none so far): the replay is of another build, or other content. */
  differsAt = -1;
  /** Why it may not play as it was recorded (sim/replay.ts `replayProblems`: another build's, other content's); none: []. */
  readonly problems: readonly string[];

  constructor(
    readonly sim: Sim,
    readonly replay: Replay,
  ) {
    this.playback = new ReplayPlayback(replay);
    this.problems = replayProblems(replay);
  }

  get view(): SimView {
    return this.sim;
  }

  /** The sim it steps is the one it shows. */
  authority(): Sim {
    return this.sim;
  }

  get events(): SimEvents {
    return this.sim.events;
  }

  get alpha(): number {
    return this.over ? 1 : this.loop.alpha;
  }

  get timeScale(): number {
    return this.loop.timeScale;
  }

  set timeScale(scale: number) {
    this.loop.timeScale = scale;
  }

  /** The steps played so far, of `replay.steps`. */
  get step(): number {
    return this.playback.step;
  }

  /** Every recorded step has been played. */
  get over(): boolean {
    return this.playback.done;
  }

  /** The ticks now due, each with its recorded inputs (the page's own commands are not asked for). */
  advance(realSeconds: number, _commands: () => CommandSet): number {
    const ticks = this.loop.advance(realSeconds);
    let made = 0;
    for (; made < ticks; made++) {
      const inputs = this.playback.next();
      if (!inputs) break;
      this.sim.step(inputs.commands, inputs.actions);
      // What was done after the last step (a rule changed while it stood paused) comes with it: the end is the recorded one.
      if (this.playback.done) for (const action of this.playback.trailing()) this.sim.dispatch(action);
      this.check();
    }
    return made;
  }

  /** A replay takes no action: its inputs are the recorded ones. */
  dispatch: Dispatch = (action) => refused(action);

  resync(): void {
    this.loop.reset();
  }

  close(): void {
    this.sim.events.clear();
  }

  private check(): void {
    const { hashEvery, hashes, steps, final } = this.replay;
    const step = this.playback.step;
    if (this.differsAt >= 0) return;
    if (step % hashEvery === 0 && this.sim.stateHash() !== hashes[step / hashEvery - 1]) this.differsAt = step;
    else if (step === steps && this.sim.stateHash() !== final) this.differsAt = step;
  }
}

/**
 * What a game is made with to play `replay`: its mode and map, its match made from the recorded recipe (not from the
 * page's settings), the replay its server plays. The camera and the HUD follow the first player of the match; a match
 * nobody played is watched over its first soldier's shoulder.
 */
export function replayOptions(replay: Replay): GameOptions {
  const { map, ...match } = replay.recipe;
  return {
    ...(match.mode !== undefined ? { mode: match.mode } : {}),
    map: mapById(map),
    match,
    spectate: 0,
    replay,
    // Nothing of what the page remembers: the match is the recorded one.
    prefs: {},
  };
}

/**
 * `?replay=<file>`: the replay the page is asked to play, fetched from where the page is served and checked
 * (`parseReplay`), or null when it asks for none. Throws, saying which, for a file that is not there or is no replay.
 */
export async function replayFromQuery(params: URLSearchParams): Promise<Replay | null> {
  const file = params.get("replay");
  if (!file) return null;
  const res = await fetch(file);
  if (!res.ok) throw new Error(`No replay at "${file}" (${res.status})`);
  return parseReplay(await res.text());
}
