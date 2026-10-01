/**
 * Replays (docs/plan M3.10, D23): a match as its inputs. The sim is pure,
 * seeded and the same in every engine (D18), so the recipe it was made from,
 * the commands of every tick and every action replay it exactly — on a
 * server, in a page, in Bun or V8 — and the file stays small (a quarter of
 * an hour of five against five: a few hundred kilobytes before compression).
 *
 * A `Replay` is plain JSON:
 *
 * - `format`, `engine`, `content`: the file's format, a fingerprint of the
 *   sim's behaviour (`engineFingerprint`: a small canned fight, hashed) and
 *   the content hash — a replay of another build or other content may part
 *   from what was recorded, and `replayProblems` says so before it is played;
 * - `recipe`: the match (sim/recipe.ts `MatchRecipe`, its map by id) and
 *   its seed;
 * - `commands`: who was given which command from which step on — a soldier
 *   holding a key is one entry, not one a tick;
 * - `actions`: every action, with the step it was taken before (the sim's own
 *   log is trimmed by a local game: a recorder keeps its own);
 * - `hashes`: the state's canonical hash every `hashEvery` steps and after the
 *   last: what a playback is checked against.
 *
 * Steps count from the first step recorded (1), not the sim's ticks: a
 * `reset` action starts those again.
 *
 * `ReplayRecorder` is told each step by whoever steps the sim (a driver, a
 * server's loop); `ReplayPlayback` hands a step's inputs back; `playReplay`
 * runs one headless and checks its hashes. Files are the caller's to write
 * (`encodeReplay`, `parseReplay`): the sim opens none.
 */
import { cleanAction, type LoggedAction, type SimAction } from "./actions";
import { sanitizeCommand, type Command } from "./command";
import { contentHash } from "./content";
import type { MapDef } from "./map-types";
import { createMatch, type Match, type MatchRecipe } from "./recipe";
import type { CommandSet, Sim } from "./sim";

/** The file format: raised when its shape changes. */
export const REPLAY_FORMAT = 1;
/** Steps between two recorded hashes: a second. */
export const REPLAY_HASH_EVERY = 64;

/** A match's recipe as a replay holds it: the map by its id. */
export type ReplayRecipe = Omit<MatchRecipe, "map"> & { readonly map: string };

export interface Replay {
  readonly format: number;
  /** What the sim that recorded it did with a canned fight (`engineFingerprint`), as 8 hex digits. */
  readonly engine: string;
  /** The content hash it was recorded with, as 8 hex digits. */
  readonly content: string;
  readonly recipe: ReplayRecipe;
  /** Steps recorded. */
  readonly steps: number;
  /** [step, soldier, command]: from that step on the soldier is given this command, until its next entry (null: none). In step order. */
  readonly commands: readonly (readonly [number, number, Command | null])[];
  /** [step, action]: taken as that step started, in the order they were. */
  readonly actions: readonly (readonly [number, SimAction])[];
  readonly hashEvery: number;
  /** The state's hash after steps hashEvery, 2 × hashEvery, … */
  readonly hashes: readonly number[];
  /** The state's hash after the last step. */
  readonly final: number;
}

const hex = (h: number): string => (h >>> 0).toString(16).padStart(8, "0");

/** A walled yard with some cover: where the fingerprint's fight is fought. */
const FINGERPRINT_MAP: MapDef = {
  id: "engine-fingerprint",
  name: "Engine fingerprint",
  map: ["HHHHHHHHHHHHHHHHHHHHHHHH", "H......................H", "H.A....##.....s......B.H", "H......##.....s........H", "H...........##.........H", "H.A.........##.......B.H", "H......................H", "HHHHHHHHHHHHHHHHHHHHHHHH"],
};
const FINGERPRINT_TICKS = 256;
let fingerprint: string | null = null;

/**
 * What this build's sim does, in 8 hex digits: two bots a side fight for four seconds on a small yard, and the states
 * are hashed. Any change to how soldiers move, see, shoot or think moves it; it costs a few milliseconds, once.
 */
export function engineFingerprint(): string {
  if (fingerprint !== null) return fingerprint;
  const { sim } = createMatch({ mode: "tdm", map: FINGERPRINT_MAP, bots: [2, 2], seed: 0x5c121, options: { hour: 12 } });
  const none: CommandSet = new Map();
  let h = 0x811c9dc5;
  for (let t = 1; t <= FINGERPRINT_TICKS; t++) {
    sim.step(none);
    if (t % 32 === 0) h = Math.imul(h ^ sim.stateHash(), 0x01000193);
  }
  fingerprint = hex(h);
  return fingerprint;
}

/** Records a match as it is played: make it right after the match (`createMatch(recipe)`), then tell it every step. */
export class ReplayRecorder {
  private readonly commands: [number, number, Command | null][] = [];
  private readonly actions: [number, SimAction][] = [];
  private readonly hashes: number[] = [];
  /** What each soldier was given last, as text (to tell a change). */
  private readonly given = new Map<number, string>();
  /** The last entry of the sim's action log already taken (the log may be trimmed under it). */
  private last: LoggedAction | undefined;
  private steps = 0;

  constructor(
    private readonly sim: Sim,
    private readonly recipe: ReplayRecipe,
  ) {
    // The match's own making (its players and bots joining) is the recipe's: what is logged from here on is recorded.
    this.last = sim.actionLog.at(-1);
  }

  /** The sim has just taken a step with `commands`: record it, with the actions taken since the step before. */
  record(commands: CommandSet): void {
    const step = ++this.steps;
    const log = this.sim.actionLog;
    const from = this.last === undefined ? 0 : log.lastIndexOf(this.last) + 1;
    for (let i = from; i < log.length; i++) this.actions.push([step, log[i]!.action]);
    this.last = log.at(-1) ?? this.last;
    for (const [id, command] of commands) {
      const text = JSON.stringify(sanitizeCommand(command));
      if (this.given.get(id) === text) continue;
      this.given.set(id, text);
      this.commands.push([step, id, JSON.parse(text) as Command]);
    }
    for (const id of this.given.keys()) {
      if (commands.has(id)) continue;
      this.given.delete(id);
      this.commands.push([step, id, null]);
    }
    if (step % REPLAY_HASH_EVERY === 0) this.hashes.push(this.sim.stateHash());
  }

  /** The replay so far (a copy: recording may go on). */
  replay(): Replay {
    return {
      format: REPLAY_FORMAT,
      engine: engineFingerprint(),
      content: hex(contentHash()),
      recipe: this.recipe,
      steps: this.steps,
      commands: this.commands.slice(),
      actions: this.actions.slice(),
      hashEvery: REPLAY_HASH_EVERY,
      hashes: this.hashes.slice(),
      final: this.sim.stateHash(),
    };
  }
}

/** A replay's inputs, step by step. */
export class ReplayPlayback {
  private at = 0;
  private atAction = 0;
  private readonly held = new Map<number, Command>();
  /** The step last handed out (0: none yet). */
  step = 0;

  constructor(readonly replay: Replay) {}

  get done(): boolean {
    return this.step >= this.replay.steps;
  }

  /** The inputs of the next step — its commands (the map is reused: use it before the next call) and its actions —, or null: it is over. */
  next(): { readonly commands: CommandSet; readonly actions: SimAction[] } | null {
    if (this.done) return null;
    const step = ++this.step;
    const { commands, actions } = this.replay;
    while (this.at < commands.length && commands[this.at]![0] <= step) {
      const [, id, command] = commands[this.at++]!;
      if (command) this.held.set(id, command);
      else this.held.delete(id);
    }
    const taken: SimAction[] = [];
    while (this.atAction < actions.length && actions[this.atAction]![0] <= step) taken.push(actions[this.atAction++]![1]);
    return { commands: this.held, actions: taken };
  }
}

/** Why a replay may not play as it was recorded here (another build's, other content), or cannot be played at all; [] when nothing is in the way. */
export function replayProblems(replay: Replay): string[] {
  const out: string[] = [];
  if (replay.format !== REPLAY_FORMAT) out.push(`a replay of format ${replay.format}, not ${REPLAY_FORMAT}`);
  if (replay.engine !== engineFingerprint()) out.push(`recorded by another build of the sim (${replay.engine}, this is ${engineFingerprint()})`);
  if (replay.content !== hex(contentHash())) out.push(`recorded with other content (${replay.content}, this is ${hex(contentHash())})`);
  return out;
}

/** The match a replay starts from: its recipe, on the map `maps` finds for its id. */
export function replayMatch(replay: Replay, maps: (id: string) => MapDef): Match {
  return createMatch({ ...replay.recipe, map: maps(replay.recipe.map) });
}

/** What playing a replay found. */
export interface ReplayResult {
  /** Every hash was the recorded one. */
  readonly ok: boolean;
  /** The first step after which the state's hash was not the recorded one (-1: none). */
  readonly differsAt: number;
  readonly steps: number;
  /** The state's hash after the last step played. */
  readonly final: number;
}

/** Play a replay headless, from its start to its end, checking every recorded hash. */
export function playReplay(replay: Replay, maps: (id: string) => MapDef, afterStep?: (sim: Sim, step: number) => void): ReplayResult {
  const { sim } = replayMatch(replay, maps);
  const playback = new ReplayPlayback(replay);
  let differsAt = -1;
  for (let inputs = playback.next(); inputs; inputs = playback.next()) {
    sim.step(inputs.commands, inputs.actions);
    const step = playback.step;
    afterStep?.(sim, step);
    if (differsAt < 0 && step % replay.hashEvery === 0 && sim.stateHash() !== replay.hashes[step / replay.hashEvery - 1]) differsAt = step;
  }
  const final = sim.stateHash();
  if (differsAt < 0 && final !== replay.final) differsAt = replay.steps;
  return { ok: differsAt < 0, differsAt, steps: playback.step, final };
}

/** A replay as the text of its file. */
export const encodeReplay = (replay: Replay): string => JSON.stringify(replay);

const isList = (v: unknown): v is unknown[] => Array.isArray(v);
const whole = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;

/**
 * A replay from the text of its file, checked: its shape, its steps in order, every action one the sim would take
 * (`cleanAction`), every command made safe (`sanitizeCommand`). Throws, saying what is wrong, for anything else.
 */
export function parseReplay(text: string): Replay {
  const raw = JSON.parse(text) as Partial<Replay> | null;
  const bad = (what: string): never => {
    throw new Error(`Not a replay: ${what}`);
  };
  if (!raw || typeof raw !== "object") return bad("no record in it");
  if (raw.format !== REPLAY_FORMAT) return bad(`its format is ${String(raw.format)}, not ${REPLAY_FORMAT}`);
  if (typeof raw.engine !== "string" || typeof raw.content !== "string") return bad("no engine or content version");
  const recipe = raw.recipe;
  if (!recipe || typeof recipe !== "object" || typeof recipe.map !== "string") return bad("no match recipe with a map's id");
  if (!whole(raw.steps) || !whole(raw.hashEvery) || raw.hashEvery < 1 || !whole(raw.final)) return bad("no step count, hash interval or final hash");
  if (!isList(raw.hashes) || !raw.hashes.every(whole) || raw.hashes.length !== Math.floor(raw.steps / raw.hashEvery)) return bad("its hashes are not one for every interval");
  if (!isList(raw.commands) || !isList(raw.actions)) return bad("no commands or actions");
  let step = 1;
  const commands: [number, number, Command | null][] = [];
  for (const entry of raw.commands as unknown[]) {
    if (!isList(entry) || !whole(entry[0]) || !whole(entry[1]) || entry[0] < step || entry[0] > raw.steps) return bad("a command out of step");
    step = entry[0];
    const command = entry[2];
    if (command !== null && (typeof command !== "object" || command === undefined)) return bad("a command that is none");
    commands.push([entry[0], entry[1], command === null ? null : sanitizeCommand(command as Command)]);
  }
  step = 1;
  const actions: [number, SimAction][] = [];
  for (const entry of raw.actions as unknown[]) {
    if (!isList(entry) || !whole(entry[0]) || entry[0] < step || entry[0] > raw.steps) return bad("an action out of step");
    step = entry[0];
    const action = cleanAction(entry[1] as SimAction);
    if (!action) return bad(`an action the sim does not take (${JSON.stringify(entry[1])})`);
    actions.push([entry[0], action]);
  }
  return { format: raw.format, engine: raw.engine, content: raw.content, recipe, steps: raw.steps, commands, actions, hashEvery: raw.hashEvery, hashes: raw.hashes, final: raw.final };
}
