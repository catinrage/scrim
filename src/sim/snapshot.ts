/**
 * Snapshots (docs/plan M3.6): the whole of a sim as plain data, and back.
 *
 * `Sim.snapshot()` copies everything the future depends on — the state, and
 * the little a sim keeps beside it: its seed and its mode's knobs (a reset
 * asks for both again), the actions that wait for the next tick, the number
 * the next event gets — and `Sim.loadState(snapshot)` makes any sim on the
 * same map go on exactly from there: the same hashes and the same events,
 * tick for tick (tests/sim-snapshot.test.ts: every golden script, loaded into
 * a fresh sim at several ticks). Everything else a sim holds is derived and
 * built again by the load: the map's tiles (from `state.tiles`), the world's
 * indices and its spatial hash.
 *
 * A snapshot is JSON-safe, and the canonical hash (sim/hash.ts) of its state
 * is the same on both sides of a wire. It is not a save file: it holds no
 * map (it names the one it was taken on) and no content, and it is only as
 * old as its build — the state's fields grow; what plays on any machine and
 * any later build of the same content is a replay (sim/replay.ts: inputs).
 *
 * A server sends states made of these to its clients, each of which keeps a
 * never-stepped sim as its replica and loads them into it (docs/plan D1).
 */
import type { SimAction } from "./actions";
import type { SimState } from "./state";
import type { ModeOptions } from "./teams/mode-registry";

/** The snapshot format: raised when what is beside the state changes. */
export const SNAPSHOT_VERSION = 1;

export interface SimSnapshot {
  readonly version: number;
  /** The map it was taken on (its definition's id): a state loads only onto its own map. */
  readonly map: string;
  /** The seed the sim was made with (a reset starts from it again). */
  readonly seed: number;
  /** The mode's knobs it was made with (the mode's `setup` gets them again on a reset). */
  readonly modeOptions: ModeOptions;
  /** The whole state. */
  readonly state: SimState;
  /** Actions dispatched while the last tick ran: applied as the next one starts. */
  readonly queued: readonly SimAction[];
  /** The number the next event gets within the tick to come (`EventStamp.seq`): past 0 when actions since the last tick emitted some. */
  readonly seq: number;
}

/**
 * A copy of plain data (numbers, strings, booleans, null, arrays, plain objects), sharing nothing with it. An object
 * is copied whole and then its nested values replaced, so the copy has the original's shape (and an engine keeps
 * its fast path for it): a 5 v 5 state in about 0.02 ms, a tenth of a JSON round trip.
 */
export function clonePlain<T>(v: T): T {
  if (v === null || typeof v !== "object") return v;
  if (Array.isArray(v)) {
    const out = v.slice();
    for (let i = 0; i < out.length; i++) {
      const x: unknown = out[i];
      if (x !== null && typeof x === "object") out[i] = clonePlain(x);
    }
    return out as T;
  }
  const out = { ...v } as Record<string, unknown>;
  for (const k in out) {
    const x = out[k];
    if (x !== null && typeof x === "object") out[k] = clonePlain(x);
  }
  return out as T;
}

/** Are two lists of plain records the same, field for field (the tile changes of two states: mostly both empty)? */
export function samePlain(a: readonly unknown[], b: readonly unknown[]): boolean {
  if (a.length !== b.length) return false;
  return a.length === 0 || JSON.stringify(a) === JSON.stringify(b);
}

/** Are the keys `live` has the first of `whole`'s, in its order (so that assigning `whole` over it keeps `whole`'s order)? */
export function keysLead(live: object, whole: object): boolean {
  const want = Object.keys(whole);
  let i = 0;
  for (const k in live) if (want[i++] !== k) return false;
  return true;
}
