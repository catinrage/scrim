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
 *   its seed — and, for a replay that begins where a match began in the
 *   middle of a sitting (a server's next match, a restart: format 2), `start`:
 *   the whole of the sim as it stood then (sim/snapshot.ts), loaded over the
 *   match its recipe makes;
 * - `commands`: who was given which command from which step on — a soldier
 *   holding a key is one entry, not one a tick. A command is kept as the sim
 *   takes it (`sanitizeCommand`, which leaves a command it made as it is);
 * - `actions`: every action, with the step it was taken before (the sim's own
 *   log is trimmed by a local game: a recorder keeps its own); those taken
 *   after the last step come under step `steps + 1`;
 * - `hashes`: the state's canonical hash every `hashEvery` steps, and `final`
 *   after the last step and the actions after it: what a playback is checked
 *   against.
 *
 * - `scripts` (format 3: a match with scripts attached, sim/scripts/host.ts): each script, in the order it was
 *   attached — its id, its content's hash, the tick it was attached at, and its content where it carries it. A replay
 *   attaches the same again before it plays (`replayMatch`, with a resolver that finds each by its ref: a carried
 *   source, a package, a test's module), held to its hash and its runtime's version (a script's budget is counted
 *   in that runtime's interrupts). A match without scripts is format 2, as it always was.
 *
 * Steps count from the first step recorded (1), not the sim's ticks: a
 * `reset` action starts those again.
 *
 * `ReplayRecorder` is told each step by whoever steps the sim (a driver, a
 * server's loop); `ReplayPlayback` hands a step's inputs back — from any step
 * (`jump`: what a seek starts from, with the state of that step:
 * sim/replay-seek.ts) —; `playReplay` runs one headless and checks its
 * hashes. Files are the caller's to write: the sim opens none. `encodeReplay`
 * and `parseReplay` are a replay as plain JSON (tools, tests); the file a
 * player keeps is src/replay's (a header, and the commands packed).
 */
import { cleanAction, type SimAction } from "./actions";
import { takenCommand, type Command } from "./command";
import { contentHash } from "./content";
import type { MapDef } from "./map-types";
import { createMatch, type Match, type MatchRecipe } from "./recipe";
import { cleanSalt } from "./random";
import type { CommandSet, Sim } from "./sim";
import { SNAPSHOT_VERSION, type SimSnapshot } from "./snapshot";
import { attachRefs, scriptHash, type ScriptRef, type ScriptResolver } from "./scripts/host";

/** The file format: raised when its shape changes. (2: a replay may begin at a state of its own, `start`.) */
export const REPLAY_FORMAT = 2;
/** The formats this build plays (1: those of the first build, which begin at their recipe). */
export const REPLAY_FORMATS: readonly number[] = [1, 2, 3];
/** The format of a replay of a match with scripts (its `scripts`): a build before them does not play it. */
export const REPLAY_FORMAT_SCRIPTS = 3;
/** Steps between two recorded hashes: a second. */
export const REPLAY_HASH_EVERY = 64;
/** The longest match a replay file may hold: eight hours of steps (a file that claims more is no replay). */
export const REPLAY_MAX_STEPS = 64 * 60 * 60 * 8;
/** The most players and teams a replay's recipe may name. */
const RECIPE_MAX = 64;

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
  readonly commands: readonly CommandEntry[];
  /** [step, action]: taken as that step started, in the order they were (`steps + 1`: after the last step). */
  readonly actions: readonly (readonly [number, SimAction])[];
  readonly hashEvery: number;
  /** The state's hash after steps hashEvery, 2 × hashEvery, … */
  readonly hashes: readonly number[];
  /** The state's hash after the last step and the actions taken after it. */
  readonly final: number;
  // appended (format 2)
  /** The sim as it stood where the replay begins (absent: the match its recipe makes, as it was made). */
  readonly start?: SimSnapshot;
  // appended (format 3: M10 SC2)
  /** The scripts attached to the match, in their order (absent: none). */
  readonly scripts?: readonly ScriptRef[];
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

/** A replay's commands as it lists them: [step, soldier, command] (null: none from that step on). */
export type CommandEntry = readonly [number, number, Command | null];

/**
 * Where a recorder keeps the commands it records, in the order they were given: its own list — or, for a match that
 * runs long, a packed one (src/replay/commands.ts: a fifth of the memory).
 */
export interface CommandLog {
  /** From step `step` on, soldier `soldier` is given `command` (its JSON image; null: none). */
  add(step: number, soldier: number, command: Command | null): void;
  /** Every entry so far, in order (a copy: recording may go on). */
  list(): CommandEntry[];
}

/** A command log as a plain list. */
export class ListedCommands implements CommandLog {
  private readonly entries: CommandEntry[] = [];

  add(step: number, soldier: number, command: Command | null): void {
    this.entries.push([step, soldier, command]);
  }

  list(): CommandEntry[] {
    return this.entries.slice();
  }
}

/** A replay without its commands: what a recorder holds beside its command log. */
export type ReplayParts = Omit<Replay, "commands">;

/** Records a match as it is played: make it right after the match (`createMatch(recipe)`), then tell it every step. */
export class ReplayRecorder {
  private readonly actions: [number, SimAction][] = [];
  private readonly hashes: number[] = [];
  /** What each soldier was given last, as text (to tell a change). */
  private readonly given = new Map<number, string>();
  /** Monotonic count of sim actions already drained (`sim.actionCount` at last look). */
  private seen: number;
  private steps = 0;
  /** The sim as it stood when recording began, where that is not the recipe's match as it was made (`here`). */
  private readonly start: SimSnapshot | undefined;
  /** The scripts attached as recording began, and how many the sim had attached by then (those after are its own). */
  private readonly startScripts: readonly ScriptRef[];
  private readonly scriptsFrom: number;

  constructor(
    private readonly sim: Sim,
    private readonly recipe: ReplayRecipe,
    /** Where the commands are kept (default: a list of its own). */
    private readonly commands: CommandLog = new ListedCommands(),
    /** It begins where the sim stands now — a match begun in the middle of a sitting —, not at the recipe's match as it was made: the sim's whole state is the replay's `start`. */
    here = false,
  ) {
    // The match's own making (its players and bots joining) is the recipe's: what is logged from here on is recorded.
    this.seen = sim.actionCount;
    if (here) this.start = sim.snapshot();
    // (Attached by then, a script is the start's, however it came: an action's own mark is not the recording's.)
    this.startScripts = sim.scripts.refs().map(({ later: _, ...ref }) => ref);
    this.scriptsFrom = sim.scripts.log.length;
  }

  /**
   * The scripts of the recording: those attached as it began, then those attached since — by a `script` action
   * (`later`: the replay stages them for it), or directly before its first step, as if at its start.
   */
  private scripts(): ScriptRef[] {
    return [...this.startScripts, ...this.sim.scripts.log.slice(this.scriptsFrom)];
  }

  /** The actions logged since the last look: they belong to step `step` (taken as it started). */
  private drain(step: number): void {
    const total = this.sim.actionCount;
    const added = total - this.seen;
    if (added <= 0) return;
    const log = this.sim.actionLog;
    const from = Math.max(0, log.length - added);
    for (let i = from; i < log.length; i++) this.actions.push([step, log[i]!.action]);
    this.seen = total;
  }

  /** The sim has just taken a step with `commands`: record it, with the actions taken since the step before. */
  record(commands: CommandSet): void {
    const step = ++this.steps;
    this.drain(step);
    for (const [id, command] of commands) {
      // As the sim takes it (sim/command.ts `takenCommand`: the aim and the move on their grids — what a tape packs
      // small —, and the steps a late player's command carries), JSON's image of it: taking it again leaves it as it
      // is, here and in the replay alike.
      const text = JSON.stringify(takenCommand(command));
      if (this.given.get(id) === text) continue;
      this.given.set(id, text);
      this.commands.add(step, id, JSON.parse(text) as Command);
    }
    for (const id of this.given.keys()) {
      if (commands.has(id)) continue;
      this.given.delete(id);
      this.commands.add(step, id, null);
    }
    if (step % REPLAY_HASH_EVERY === 0) this.hashes.push(this.sim.stateHash());
  }

  /** Steps recorded so far. */
  get recorded(): number {
    return this.steps;
  }

  /** The replay so far, but for its commands (a copy: recording may go on). Actions taken since the last step are in it, as the next step's. */
  parts(): ReplayParts {
    this.drain(this.steps + 1);
    const scripts = this.scripts();
    return {
      format: scripts.length > 0 ? REPLAY_FORMAT_SCRIPTS : REPLAY_FORMAT,
      engine: engineFingerprint(),
      content: hex(contentHash()),
      recipe: this.recipe,
      steps: this.steps,
      actions: this.actions.slice(),
      hashEvery: REPLAY_HASH_EVERY,
      hashes: this.hashes.slice(),
      final: this.sim.stateHash(),
      ...(this.start ? { start: this.start } : {}),
      ...(scripts.length > 0 ? { scripts: JSON.parse(JSON.stringify(scripts)) as ScriptRef[] } : {}),
    };
  }

  /** The replay so far (a copy: recording may go on). */
  replay(): Replay {
    return { ...this.parts(), commands: this.commands.list() };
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

  /**
   * Stand as if `step` steps had been handed out (0: none): the next is step `step + 1`, with every soldier holding
   * what it held then. For whoever has the state of that step (sim/replay-seek.ts: a keyframe); the actions after the
   * last step are still to be handed out (`trailing`) when `step` is the last.
   */
  jump(step: number): void {
    const to = Math.max(0, Math.min(this.replay.steps, Math.floor(step)));
    const { commands, actions } = this.replay;
    this.held.clear();
    let at = 0;
    for (; at < commands.length && commands[at]![0] <= to; at++) {
      const [, id, command] = commands[at]!;
      if (command) this.held.set(id, command);
      else this.held.delete(id);
    }
    let atAction = 0;
    while (atAction < actions.length && actions[atAction]![0] <= to) atAction++;
    this.at = at;
    this.atAction = atAction;
    this.step = to;
  }

  /** The actions taken after the last step (handed out once, when the steps are over): dispatch them, and the state is the recorded last one. */
  trailing(): SimAction[] {
    const taken: SimAction[] = [];
    if (!this.done) return taken;
    const { actions } = this.replay;
    while (this.atAction < actions.length) taken.push(actions[this.atAction++]![1]);
    return taken;
  }
}

/** Why a replay may not play as it was recorded here (another build's, other content), or cannot be played at all; [] when nothing is in the way. */
export function replayProblems(replay: Replay, resolve?: ScriptResolver): string[] {
  const out: string[] = [];
  for (const ref of replay.scripts ?? []) {
    const module = resolve?.(ref) ?? null;
    if (!module) out.push(`its script "${ref.id}" (${ref.hash}) is not here`);
    else if (scriptHash(module.source) !== ref.hash) out.push(`its script "${ref.id}" is ${ref.hash}, the one here ${scriptHash(module.source)}`);
    else if (module.runtime !== ref.runtime) out.push(`its script "${ref.id}" ran in ${ref.runtime ?? "the host"}, the one here runs in ${module.runtime ?? "the host"}`);
  }
  if (!REPLAY_FORMATS.includes(replay.format)) out.push(`a replay of format ${replay.format}, not ${REPLAY_FORMAT}`);
  if (replay.engine !== engineFingerprint()) out.push(`recorded by another build of the sim (${replay.engine}, this is ${engineFingerprint()})`);
  if (replay.content !== hex(contentHash())) out.push(`recorded with other content (${replay.content}, this is ${hex(contentHash())})`);
  return out;
}

/**
 * The match a replay starts from: its recipe, on the map `maps` finds for its id, with its scripts attached (each found
 * by `resolve`: it throws for one that is not there, or not the one recorded) — at its `start`, where it has one.
 */
export function replayMatch(replay: Replay, maps: (id: string) => MapDef, resolve?: ScriptResolver): Match {
  const match = createMatch({ ...replay.recipe, map: maps(replay.recipe.map) });
  if (replay.scripts) attachRefs(match.sim.scripts, replay.scripts, resolve);
  if (replay.start) match.sim.loadState(replay.start);
  return match;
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
export function playReplay(replay: Replay, maps: (id: string) => MapDef, afterStep?: (sim: Sim, step: number) => void, resolve?: ScriptResolver): ReplayResult {
  const { sim } = replayMatch(replay, maps, resolve);
  const playback = new ReplayPlayback(replay);
  let differsAt = -1;
  for (let inputs = playback.next(); inputs; inputs = playback.next()) {
    sim.step(inputs.commands, inputs.actions);
    const step = playback.step;
    afterStep?.(sim, step);
    if (differsAt < 0 && step % replay.hashEvery === 0 && sim.stateHash() !== replay.hashes[step / replay.hashEvery - 1]) differsAt = step;
  }
  for (const action of playback.trailing()) sim.dispatch(action);
  const final = sim.stateHash();
  if (differsAt < 0 && final !== replay.final) differsAt = replay.steps;
  return { ok: differsAt < 0, differsAt, steps: playback.step, final };
}

/** A replay as the text of its file. */
export const encodeReplay = (replay: Replay): string => JSON.stringify(replay);

const isList = (v: unknown): v is unknown[] => Array.isArray(v);
const whole = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;
const record = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** What is wrong with a replay's recipe (the match itself is checked as it is made: an unknown mode, team or item throws there), or null. */
function recipeProblem(recipe: unknown): string | null {
  if (!record(recipe) || typeof recipe.map !== "string") return "no match recipe with a map's id";
  if (recipe.mode !== undefined && typeof recipe.mode !== "string") return "its mode is no id";
  if (recipe.difficulty !== undefined && typeof recipe.difficulty !== "string") return "its difficulty is no id";
  if (recipe.seed !== undefined && !(typeof recipe.seed === "number" && Number.isFinite(recipe.seed))) return "its seed is no number";
  if (recipe.salt !== undefined && cleanSalt(recipe.salt) === null) return "its salt is not one";
  if (recipe.bots !== undefined && !(isList(recipe.bots) && recipe.bots.length <= RECIPE_MAX && recipe.bots.every((n) => typeof n === "number" && Number.isFinite(n)))) return "its bots are not a count a team";
  const options = recipe.options;
  if (options === undefined) return null;
  if (!record(options)) return "its options are no record";
  if (options.players !== undefined && !(isList(options.players) && options.players.length <= RECIPE_MAX && options.players.every(record))) return "its players are not a list of players";
  if (options.teams !== undefined && !(isList(options.teams) && options.teams.length <= RECIPE_MAX && options.teams.every((t) => typeof t === "string"))) return "its teams are not a list of ids";
  return null;
}

/**
 * A replay from plain data nobody vouches for, checked: its shape and its size (it cannot claim more steps than
 * REPLAY_MAX_STEPS), its steps in order, its recipe's parts, every action one the sim would take (`cleanAction`).
 * A command is kept as it is written: the sim makes it safe as it takes it. Throws, saying what is wrong, for
 * anything else.
 */
export function cleanReplay(data: unknown): Replay {
  const raw = data as Partial<Replay> | null;
  const bad = (what: string): never => {
    throw new Error(`Not a replay: ${what}`);
  };
  if (!record(raw)) return bad("no record in it");
  if (typeof raw.format !== "number" || !REPLAY_FORMATS.includes(raw.format)) return bad(`its format is ${String(raw.format)}, not ${REPLAY_FORMAT}`);
  if (typeof raw.engine !== "string" || typeof raw.content !== "string") return bad("no engine or content version");
  const wrong = recipeProblem(raw.recipe);
  if (wrong) return bad(wrong);
  const recipe = raw.recipe as ReplayRecipe;
  if (!whole(raw.steps) || !whole(raw.hashEvery) || raw.hashEvery < 1 || !whole(raw.final)) return bad("no step count, hash interval or final hash");
  if (raw.steps > REPLAY_MAX_STEPS) return bad(`it claims ${raw.steps} steps (the most a replay holds is ${REPLAY_MAX_STEPS})`);
  if (!isList(raw.hashes) || !raw.hashes.every(whole) || raw.hashes.length !== Math.floor(raw.steps / raw.hashEvery)) return bad("its hashes are not one for every interval");
  if (!isList(raw.commands) || !isList(raw.actions)) return bad("no commands or actions");
  let step = 1;
  const commands: [number, number, Command | null][] = [];
  for (const entry of raw.commands as unknown[]) {
    if (!isList(entry) || !whole(entry[0]) || !whole(entry[1]) || entry[0] < step || entry[0] > raw.steps) return bad("a command out of step");
    step = entry[0];
    const command: unknown = entry[2];
    if (command !== null && !record(command)) return bad("a command that is none");
    commands.push([entry[0], entry[1], command as Command | null]);
  }
  step = 1;
  const actions: [number, SimAction][] = [];
  for (const entry of raw.actions as unknown[]) {
    // (Step `steps + 1`: an action taken after the last step.)
    if (!isList(entry) || !whole(entry[0]) || entry[0] < step || entry[0] > raw.steps + 1) return bad("an action out of step");
    step = entry[0];
    const action = cleanAction(entry[1] as SimAction);
    if (!action) return bad(`an action the sim does not take (${JSON.stringify(entry[1])})`);
    actions.push([entry[0], action]);
  }
  const start = raw.start === undefined ? undefined : raw.format >= 2 ? startProblem(raw.start, recipe.map) : "a start a replay of format 1 has not";
  if (typeof start === "string") return bad(start);
  const scripts = raw.scripts === undefined ? undefined : raw.format >= REPLAY_FORMAT_SCRIPTS ? scriptsProblem(raw.scripts) : "scripts a replay of its format has not";
  if (typeof scripts === "string") return bad(scripts);
  return { format: raw.format, engine: raw.engine, content: raw.content, recipe, steps: raw.steps, commands, actions, hashEvery: raw.hashEvery, hashes: raw.hashes, final: raw.final, ...(start ? { start } : {}), ...(scripts ? { scripts } : {}) };
}

/** The most scripts a replay may name, and the longest content it may carry of one (characters). */
const SCRIPTS_MOST = 64;
const SCRIPT_SOURCE_MOST = 4_000_000;

/** A replay's `scripts` held to the shape of a list of refs (sim/scripts/host.ts `ScriptRef`): the list, or why it is none. */
function scriptsProblem(raw: unknown): ScriptRef[] | string {
  if (!isList(raw) || raw.length > SCRIPTS_MOST) return "its scripts are not a list of scripts";
  const out: ScriptRef[] = [];
  for (const r of raw) {
    if (!record(r) || typeof r.id !== "string" || r.id === "" || typeof r.hash !== "string" || !/^[0-9a-f]{8}$/.test(r.hash) || !whole(r.tick)) return "a script that is no script's ref";
    if (r.source !== undefined && (typeof r.source !== "string" || r.source.length > SCRIPT_SOURCE_MOST)) return `script "${r.id}"'s content is no text`;
    if (r.runtime !== undefined && (typeof r.runtime !== "string" || r.runtime.length > 64)) return `script "${r.id}"'s runtime is no name`;
    // (One id twice is a script attached again in the middle of the match — another version of it, or the same after a
    // detach: `later`.)
    if (out.some((o) => o.id === r.id && (o.hash === r.hash || r.later !== true))) return `script "${r.id}" twice`;
    if (r.input !== undefined && JSON.stringify(r.input).length > SCRIPT_SOURCE_MOST) return `script "${r.id}"'s input is too big`;
    out.push({
      id: r.id,
      hash: r.hash,
      tick: r.tick,
      ...(r.source !== undefined ? { source: r.source as string } : {}),
      ...(r.runtime !== undefined ? { runtime: r.runtime as string } : {}),
      ...(r.later === true ? { later: true as const } : {}),
      ...(r.input !== undefined ? { input: JSON.parse(JSON.stringify(r.input)) as ScriptRef["input"] } : {}),
    });
  }
  return out;
}

/** The deepest a start's state may nest, and the most values it may hold: a match's state is far shallower and smaller. */
const START_DEPTH = 24;
const START_VALUES = 2_000_000;

/**
 * A replay's `start` held to the shape of a snapshot of the sim (sim/snapshot.ts) taken on its own map: plain data of
 * a sane depth and size, with no key that is an object's own machinery. What its fields mean is the sim's to take
 * (`loadState`): whoever plays a replay from a file nobody vouches for makes its match inside a guard. The snapshot,
 * or why it is none.
 */
function startProblem(raw: unknown, map: string): SimSnapshot | string {
  if (!record(raw) || raw.version !== SNAPSHOT_VERSION || raw.map !== map || typeof raw.seed !== "number" || !record(raw.state) || !isList(raw.queued) || !whole(raw.seq) || !record(raw.modeOptions)) return "its start is no state of its map";
  let values = 0;
  const walk = (v: unknown, depth: number): boolean => {
    if (++values > START_VALUES || depth > START_DEPTH) return false;
    if (v === null || typeof v !== "object") return typeof v !== "function";
    if (Array.isArray(v)) return v.every((x) => walk(x, depth + 1));
    for (const key of Object.keys(v)) if (key === "__proto__" || key === "constructor" || key === "prototype" || !walk((v as Record<string, unknown>)[key], depth + 1)) return false;
    return true;
  };
  return walk(raw, 0) ? (raw as unknown as SimSnapshot) : "its start is no plain state";
}

/** A replay from the text of a JSON file (`encodeReplay`), checked (`cleanReplay`). Throws, saying what is wrong, for anything else. */
export const parseReplay = (text: string): Replay => cleanReplay(JSON.parse(text));
