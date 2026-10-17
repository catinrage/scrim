/**
 * The determinism contract (M10 SC2), as code: what a script is given to know the world's time, draw dice and keep
 * data — and nothing else of the kind. A script that keeps to it is replayed exactly (tests/script-determinism.test.ts):
 *
 * - **time** is the sim's (`tick`, `time`): never a clock;
 * - **dice** are its own stream in the state (`random`, `range`, `pick`: sim/random.ts `scriptRandom`), never
 *   `Math.random`; its draws move nobody else's;
 * - **maths** is `smath` (core/smath.ts): the same bits in every engine; never the transcendental `Math.*`;
 * - **data** lives in the state (`get`/`set`, and of a soldier or an entity `soldierGet`/`soldierSet`, `entityGet`/
 *   `entitySet`): hashed, snapshotted and replayed. What goes in is copied, and so is what comes out (sim/scripts/
 *   store.ts): a script keeps no reference into the state, so it cannot write it but through here. Anything a script
 *   keeps in its own variables is lost to a snapshot — what must outlive one goes here.
 * - **who may know** a key is said once (`show`): the server's by default (sim/scripts/shown.ts).
 *
 * Writes are taken while the sim is under way — a tick, an action — or as the script is attached; at any other time
 * (a listener of the client's kind, after the tick) they throw: nothing pushes values into the state from outside.
 *
 * The host (SC3) hands its scripts this — across its boundary, as calls of plain data.
 */
import * as smath from "../../core/smath";
import { scriptRandom } from "../random";
import type { SimState } from "../state";
import { bagOf, copyJson, recordValues, setValue } from "./store";
import type { Json, ScriptBag, ScriptShown } from "./types";

/** What a script may know and do of the sim's time, dice and its own data (see the file's comment). */
export interface ScriptEnv {
  /** Its id. */
  readonly id: string;
  /** The sim's maths: the same bits in every engine. */
  readonly math: typeof smath;
  /** The tick under way (or the last one), and its sim time (s). */
  tick(): number;
  time(): number;
  /** Its dice: [0, 1); [min, max); one of `list` (undefined for none). */
  random(): number;
  range(min: number, max: number): number;
  pick<T>(list: readonly T[]): T | undefined;
  /** Its data by key (a copy; undefined: none). */
  get(key: string): Json | undefined;
  /** Keep `value` (JSON; copied) under `key`; undefined deletes it. */
  set(key: string, value: unknown): void;
  /** What it keeps of soldier `id` under `key`, and keeping it. */
  soldierGet(id: number, key: string): Json | undefined;
  soldierSet(id: number, key: string, value: unknown): void;
  /** What it keeps of entity `id` under `key`, and keeping it. */
  entityGet(id: number, key: string): Json | undefined;
  entitySet(id: number, key: string, value: unknown): void;
  /** Who may know `key` (of its data, and of what it keeps of soldiers and entities): "server" (the default) takes it back. */
  show(key: string, who: ScriptShown | "server"): void;
}

/** What an env is made over: the state, the seed, and whether a write may be taken now. */
export interface EnvHost {
  readonly state: SimState;
  readonly seed: number;
  /** A tick or an action is under way, or the script is being attached. */
  writable(): boolean;
}

/** The env of script `id` over `host` (its bag made as it is first needed). */
export function scriptEnv(host: EnvHost, id: string): ScriptEnv {
  const bag = (): ScriptBag => bagOf(host.state, id, host.seed);
  const write = (what: string): ScriptBag => {
    if (!host.writable()) throw new Error(`Script "${id}" ${what} outside a tick: the state is only written while the sim is under way`);
    return bag();
  };
  const read = (of: "soldiers" | "entities", rid: number, key: string): Json | undefined => {
    const bags = host.state.scripts?.bags;
    const b = bags && Object.hasOwn(bags, id) ? bags[id]! : undefined;
    const values = b && recordValues(b, of, rid, false);
    return values && Object.hasOwn(values, key) ? copyJson(values[key]) : undefined;
  };
  const random = (): number => scriptRandom(write("draws its dice"));
  return {
    id,
    math: smath,
    tick: () => host.state.tick,
    time: () => host.state.time,
    random,
    range: (min, max) => min + (max - min) * random(),
    pick: (list) => (list.length === 0 ? undefined : list[Math.min(list.length - 1, Math.floor(random() * list.length))]),
    get: (key) => {
      const bags = host.state.scripts?.bags;
      return bags && Object.hasOwn(bags, id) && Object.hasOwn(bags[id]!.data, key) ? copyJson(bags[id]!.data[key]) : undefined;
    },
    set: (key, value) => setValue(write("keeps data").data, key, value),
    soldierGet: (rid, key) => read("soldiers", rid, key),
    soldierSet: (rid, key, value) => setValue(recordValues(write("keeps data"), "soldiers", rid, true)!, key, value),
    entityGet: (rid, key) => read("entities", rid, key),
    entitySet: (rid, key, value) => setValue(recordValues(write("keeps data"), "entities", rid, true)!, key, value),
    show: (key, who) => {
      const shown = write("shows a key").shown;
      if (who === "server") delete shown[key];
      else shown[key] = who;
    },
  };
}
