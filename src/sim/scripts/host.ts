/**
 * The scripts attached to a Sim (M10 SC2): `sim.scripts`. What SC3's ScriptHost stands on — it loads a script into
 * its isolated runtime and attaches it here as a `ScriptModule` whose `setup` registers the runtime's handlers through
 * the same API a TypeScript test script uses (`ScriptApi`):
 *
 * - `hook(point, fn, order)`: a hook at any point of sim/hooks/ (its removal is the script's, and all of a script's
 *   go when it is detached);
 * - `on(type, fn)`, `onAny(fn)`: hearing the sim's events inside the tick, as it ends (sim/scripts/bus.ts);
 * - `env`: the determinism contract — time, dice, smath, data in the state (sim/scripts/env.ts).
 *
 * Attaching is configuration, like the mode: the scripts are attached in an order, each `setup` runs once, at once
 * (what it writes of the state — its first data — is written then, the only time a write is taken outside a tick or
 * an action), and its hooks run in that order. A replay records each attached script (`ScriptRef`: its id, the hash
 * of its content, and its content where it has one: sim/replay.ts) and attaches the same again before it plays.
 */
import type { SimAction } from "../actions";
import type { JsonValue } from "../teams/mode-registry";
import type { SimContext } from "../context";
import type { SimEventType } from "../events";
import type { HookOf, HookPoint, SimHooks } from "../hooks";
import { textHash } from "../random";
import type { SimState } from "../state";
import { ScriptBus, type ScriptAnyListener, type ScriptBatchListener, type ScriptListener } from "./bus";
import { scriptEnv, type ScriptEnv } from "./env";
import { bagOf } from "./store";
import type { Json } from "./types";

/** What a script registers its handlers through (see the file's comment). */
export interface ScriptApi {
  readonly env: ScriptEnv;
  hook<K extends HookPoint>(point: K, fn: HookOf<K>, order?: number): () => void;
  on<K extends SimEventType>(type: K, fn: ScriptListener<K>): () => void;
  onAny(fn: ScriptAnyListener): () => void;
  /** A tick's events in one call (an isolated runtime's way: sim/scripts/bus.ts `ScriptBatchListener`). */
  onBatch(fn: ScriptBatchListener): () => void;
  // appended (M10 SC3: src/script/host/)
  /** The sim it is attached to (its context: what the sim's own functions take). */
  readonly sim: ScriptSim;
  /** May it write the state now (a tick or an action is under way, or it is being attached)? */
  writable(): boolean;
  /** A handler of its own, called by a `script` action's `call` (`name`, with the action's `args`): false — not done. */
  handle(name: string, fn: ScriptHandler): () => void;
  /** Call `fn` when the script is taken off (whatever takes it off): what it registered elsewhere comes off with it. */
  onDetach(fn: () => void): void;
}

/** A script's handler of a `script` action's call: its arguments (plain JSON); false: it did nothing. */
export type ScriptHandler = (args: readonly JsonValue[]) => boolean | void;

/** A script to attach: its id, its content (what its hash is of), and what it registers. */
export interface ScriptModule {
  readonly id: string;
  /** Its content: a runtime's source text; a TypeScript test script's own name and version. */
  readonly source: string;
  /** Whether a replay carries its content (else its id and hash alone: the player must have it). Default: true. */
  readonly embed?: boolean;
  /**
   * The runtime it runs in, with its exact version ("quickjs-ng@0.10.1"): a script's CPU budget is counted in the
   * runtime's interrupts, which differ between versions, so a replay holds it to the same. Absent: the host's own
   * (a TypeScript test script).
   */
  readonly runtime?: string;
  setup(api: ScriptApi): void;
  // appended (M10 SC3)
  /** What it is handed from outside as it is attached (its saved store, its rules as the server set them): its ref carries it. */
  readonly input?: Json;
}

/** An attached script as a replay records it. */
export interface ScriptRef {
  readonly id: string;
  /** Its content's hash (sim/random.ts `textHash`), as 8 hex digits. */
  readonly hash: string;
  /** The tick it was attached at (a replay attaches those of its start: later ones are not replayable yet). */
  readonly tick: number;
  /** Its content, where it is carried. */
  readonly source?: string;
  /** The runtime it ran in, and its version (absent: the host's own). */
  readonly runtime?: string;
  // appended (M10 SC3)
  /** It was attached in the middle of the match, by a `script` action (a replay stages it for that action). */
  readonly later?: true;
  /** What it was handed as it was attached (`ScriptModule.input`). */
  readonly input?: Json;
}

/** What finds a replay's script again: the module for a ref (its hash checked by the caller), or null — none here. */
export type ScriptResolver = (ref: ScriptRef) => ScriptModule | null;

/** What the scripts are attached to: a Sim. */
export interface ScriptSim extends SimContext {
  readonly state: SimState;
  readonly seed: number;
  readonly hooks: SimHooks;
  /** A tick or an action is under way. */
  readonly underWay: boolean;
  // appended (M10 SC3)
  /** Its scripts (a host takes its own off: src/script/host/script.ts). */
  readonly scripts: ScriptSet;
  /** Take an action (a host records what is no part of a replay by itself: a stop by the wall clock). */
  dispatch(action: SimAction): unknown;
}

/** A script's content hash as a ref has it. */
export const scriptHash = (source: string): string => textHash(source).toString(16).padStart(8, "0");

interface Attached {
  readonly ref: ScriptRef;
  readonly offs: (() => void)[];
}

export class ScriptSet {
  /** What the scripts hear (sim/scripts/bus.ts): the sim tells it every event. */
  readonly bus = new ScriptBus();
  private readonly attached: Attached[] = [];
  private attaching = false;
  /** A `script` action is being applied (an attach is taken then, inside the action). */
  private acting = false;
  /** Every script attached since the sim was made, in order (a recorder reads those since it began: sim/replay.ts). */
  readonly log: ScriptRef[] = [];
  /** Modules staged for a `script` action's attach, by id and hash. */
  private readonly staged = new Map<string, ScriptModule>();
  /** Each attached script's handlers, by name. */
  private readonly handlers = new Map<string, Map<string, ScriptHandler>>();

  constructor(private readonly sim: ScriptSim) {}

  /**
   * Attach `module` (see the file's comment): its ref. Throws for an id attached already, or from inside a tick but for
   * a `script` action's own (`later`: it is so attached — its ref says so).
   */
  attach(module: ScriptModule, later = false): ScriptRef {
    if (this.sim.underWay && !this.acting) throw new Error(`Script "${module.id}" attached while a tick or an action is under way`);
    if (this.has(module.id)) throw new Error(`A script "${module.id}" is attached already`);
    const ref: ScriptRef = {
      id: module.id,
      hash: scriptHash(module.source),
      tick: this.sim.state.tick,
      ...(module.embed === false ? {} : { source: module.source }),
      ...(module.runtime !== undefined ? { runtime: module.runtime } : {}),
      ...(later ? { later: true as const } : {}),
      ...(module.input !== undefined ? { input: module.input } : {}),
    };
    const offs: (() => void)[] = [];
    const sim = this.sim;
    const writable = (): boolean => this.attaching || sim.underWay;
    const env = scriptEnv({ state: sim.state, seed: sim.seed, writable }, module.id);
    const own = new Map<string, ScriptHandler>();
    this.handlers.set(module.id, own);
    const api: ScriptApi = {
      env,
      hook: (point, fn, order = 0) => keep(offs, (sim.hooks[point] as unknown as { add(f: unknown, o: number): () => void }).add(fn, order)),
      on: (type, fn) => keep(offs, this.bus.on(type, fn)),
      onAny: (fn) => keep(offs, this.bus.onAny(fn)),
      onBatch: (fn) => keep(offs, this.bus.onBatch(fn)),
      sim,
      writable,
      handle: (name, fn) => {
        own.set(name, fn);
        return keep(offs, () => void (own.get(name) === fn && own.delete(name)));
      },
      onDetach: (fn) => void offs.push(fn),
    };
    this.attached.push({ ref, offs });
    this.attaching = true;
    try {
      bagOf(sim.state, module.id, sim.seed);
      module.setup(api);
    } catch (error) {
      this.detach(module.id);
      throw error;
    } finally {
      this.attaching = false;
    }
    this.log.push(ref);
    return ref;
  }

  /** Take script `id` off: its hooks, listeners and handlers go (its data stays in the state). False: none such. */
  detach(id: string): boolean {
    const at = this.attached.findIndex((a) => a.ref.id === id);
    if (at < 0) return false;
    const [gone] = this.attached.splice(at, 1);
    for (const off of gone!.offs.splice(0)) off();
    this.handlers.delete(id);
    return true;
  }

  /** Keep `module` for a `script` action that attaches it (by its id and its content's hash): the hash. */
  stage(module: ScriptModule): string {
    const hash = scriptHash(module.source);
    this.staged.set(`${module.id}@${hash}`, module);
    return hash;
  }

  /**
   * A `script` action (sim/actions.ts), applied as its tick starts: an attach of what was staged (a setup that throws
   * attaches nothing), a detach — the script's host part marked with why —, a call of one of its handlers. False:
   * nothing was done.
   */
  act(a: Extract<SimAction, { type: "script" }>): boolean {
    if (a.op === "call") {
      const fn = this.handlers.get(a.id)?.get(a.name ?? "");
      return fn ? fn(a.args ?? []) !== false : false;
    }
    if (a.op === "detach") {
      const done = this.detach(a.id);
      const host = this.sim.state.scripts?.bags[a.id]?.host;
      if (done && host && host.off === "") host.off = a.note ?? "detached";
      return done;
    }
    const key = `${a.id}@${a.hash ?? ""}`;
    const module = this.staged.get(key);
    if (!module || this.has(a.id)) return false;
    this.staged.delete(key);
    this.acting = true;
    try {
      this.attach(module, true);
      return true;
    } catch {
      return false;
    } finally {
      this.acting = false;
    }
  }

  has(id: string): boolean {
    return this.attached.some((a) => a.ref.id === id);
  }

  /** The attached scripts, in the order they were attached. */
  refs(): ScriptRef[] {
    return this.attached.map((a) => a.ref);
  }

  /** Is anything attached? */
  get any(): boolean {
    return this.attached.length > 0;
  }
}

/** `off` kept among a script's removals (removed from them as it is called), and returned. */
function keep(offs: (() => void)[], off: () => void): () => void {
  const once = (): void => {
    const i = offs.indexOf(once);
    if (i >= 0) offs.splice(i, 1);
    off();
  };
  offs.push(once);
  return once;
}

/**
 * Attach `refs` (a replay's) to `scripts`, each found by `resolve` and held to its hash — or, one attached in the
 * middle of the match (`later`), staged for the action that attaches it. Throws, saying which, where one cannot be.
 */
export function attachRefs(scripts: ScriptSet, refs: readonly ScriptRef[], resolve: ScriptResolver | undefined): void {
  for (const ref of refs) {
    const module = resolve?.(ref) ?? null;
    if (!module) throw new Error(`The replay's script "${ref.id}" (${ref.hash}) is not here`);
    if (scriptHash(module.source) !== ref.hash) throw new Error(`The replay's script "${ref.id}" is ${ref.hash}, the one here ${scriptHash(module.source)}`);
    if (module.runtime !== ref.runtime) throw new Error(`The replay's script "${ref.id}" ran in ${ref.runtime ?? "the host"}, the one here in ${module.runtime ?? "the host"}`);
    if (ref.later) scripts.stage(module);
    else scripts.attach(module);
  }
}
