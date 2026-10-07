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
import type { Replay } from "../sim/replay";
import { ReplayRun, type PlaybackInfo } from "../sim/replay-seek";
import type { CommandSet, Sim } from "../sim/sim";
import { TICK_DT } from "../sim/types";
import type { SimEvents, SimView } from "../sim/view";
import type { SimDriver } from "./driver";
import type { GameOptions } from "./game-options";
import { FixedStep } from "./loop";
import { tapeFromBytes, type OpenedTape } from "./replays/store";

/** A tape opened to be watched (client/replays/store.ts `OpenedTape`, the one that was not refused). */
export type WatchedTape = Extract<OpenedTape, { readonly replay: object }>;

/** Steps of a jump made in one frame (`seek`): about a frame's worth. */
const SEEK_STEPS = 64;

export class ReplayDriver implements SimDriver {
  /** (Sixteen ticks a frame at most: a replay may be watched at 8× on a 60 Hz screen.) */
  readonly loop = new FixedStep(TICK_DT, 16);
  /** The replay's inputs and its keyframes (sim/replay-seek.ts). */
  private readonly run: ReplayRun;

  constructor(
    readonly sim: Sim,
    readonly replay: Replay,
  ) {
    this.run = new ReplayRun(replay, sim);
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

  /** How the replay stands (`SimDriver.playback`). */
  playback(): PlaybackInfo {
    return this.run.info;
  }

  /** The steps played so far, of `replay.steps`. */
  get step(): number {
    return this.run.inputs.step;
  }

  /** Every recorded step has been played. */
  get over(): boolean {
    return this.run.over;
  }

  /** The first step after which the state's hash was not the recorded one (-1: none so far): the replay is of another build, or other content. */
  get differsAt(): number {
    return this.run.info.differsAt;
  }

  /** Why it may not play as it was recorded (sim/replay.ts `replayProblems`: another build's, other content's); none: []. */
  get problems(): readonly string[] {
    return this.run.info.problems;
  }

  /** The ticks now due, each with its recorded inputs (the page's own commands are not asked for) — or, a jump under way, a share of it. */
  advance(realSeconds: number, _commands: () => CommandSet): number {
    if (this.run.seeking) {
      this.jump();
      return 0;
    }
    const ticks = this.loop.advance(realSeconds);
    let made = 0;
    for (; made < ticks; made++) if (!this.run.step(this.sim)) break;
    return made;
  }

  /** Put the head at step `step` (`SimDriver.seek`): the sim jumps there by its keyframes, and says `reset` where it lands — the world is shown afresh. */
  seek(step: number): void {
    if (!Number.isFinite(step)) return;
    const to = Math.max(0, Math.min(this.replay.steps, Math.floor(step)));
    if (!this.run.seeking && to === this.step) return;
    this.jump(to);
  }

  /** A share of a jump: what the sim says on the way is told to nobody; landed, a `reset`. */
  private jump(step?: number): void {
    const sim = this.sim;
    // (The listeners hear nothing of the steps run through: only that the world starts afresh where it lands.)
    const off = sim.events.mute();
    let landed = false;
    try {
      landed = this.run.seek(sim, step, SEEK_STEPS);
    } finally {
      off();
    }
    if (!landed) return;
    this.loop.reset();
    sim.events.publish("reset", { seed: sim.seed }, { tick: sim.state.tick, seq: 0 });
    sim.events.rethrow();
  }

  /** A replay takes no action: its inputs are the recorded ones. */
  dispatch: Dispatch = (action) => refused(action);

  resync(): void {
    this.loop.reset();
  }

  close(): void {
    this.sim.events.clear();
  }
}

/**
 * What a game is made with to play `replay`: its mode and map, its match made from the recorded recipe (not from the
 * page's settings), the replay its server plays. The camera and the HUD follow the first player of the match; a match
 * nobody played is watched over its first soldier's shoulder.
 */
export function replayOptions(replay: Replay, marks?: WatchedTape["marks"]): GameOptions {
  const { map, ...match } = replay.recipe;
  return {
    ...(match.mode !== undefined ? { mode: match.mode } : {}),
    map: mapById(map),
    match,
    spectate: 0,
    replay,
    // What happened when, for its timeline (a tape's marks: src/replay/tape.ts).
    ...(marks ? { marks } : {}),
    // Nothing of what the page remembers: the match is the recorded one.
    prefs: {},
  };
}

/**
 * `?replay=<file>`: the replay the page is asked to play, fetched from where the page is served and checked — a
 * replay file, or a replay as plain JSON (client/replays/store.ts `tapeFromBytes`) —, with its marks; null when it
 * asks for none. Throws, saying which, for a file that is not there or is no replay.
 */
export async function replayFromQuery(params: URLSearchParams): Promise<WatchedTape | null> {
  const file = params.get("replay");
  if (!file) return null;
  const res = await fetch(file);
  if (!res.ok) throw new Error(`No replay at "${file}" (${res.status})`);
  const tape = await tapeFromBytes(new Uint8Array(await res.arrayBuffer()), file);
  if (tape.refused !== undefined) throw new Error(`"${file}": ${tape.refused}`);
  return tape;
}
