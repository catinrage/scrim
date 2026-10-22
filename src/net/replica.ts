import { installScriptContent } from "../sim/script-content";
/**
 * A client's replica (docs/plan D1; the network spike's recommendation 1): a
 * `Sim` that is never stepped. Its state is its server's, loaded as it
 * arrives — whole (`Sim.loadState`), or patched in place (net/delta.ts) — and
 * everything derived from the state follows: the map's tiles, the world's
 * indices. Behind the client's read-only view (sim/view.ts) it is the sim
 * every client system, the UI and the audio read, unchanged.
 *
 * It takes nothing itself. Stepping one is an error; an action handed to it
 * is handed on to its server (`ask`: the driver's way there), so the sim's
 * mutators by name — `addSoldier`, `give`, `reset` … — ask the server too.
 * Writing into its state gets nowhere: the server's next word overwrites it,
 * or leaves it wrong.
 */
import type { ActionResult, Dispatch, SimAction } from "../sim/actions";
import type { SimEventMap, SimEventType } from "../sim/events";
import { Sim } from "../sim/sim";
import type { SimSnapshot } from "../sim/snapshot";
import { applyPatch, rosterChanged, type ObjectPatch, type StatePatch } from "./delta";
import { ticksBetween } from "./delta-plan";
import { forget } from "./delta-steps";
import { stepsPlan } from "./state-plan";
import type { WireEvent } from "./protocol";

export class ReplicaSim extends Sim {
  /** The way to the server (client/replica-driver.ts `dispatch`); null: not linked, or the link has closed. */
  ask: Dispatch | null = null;

  /** An action for the match: the server's to take. Its answer when that comes at once (a server in this process); `undefined` when it is not known yet. */
  override dispatch<A extends SimAction>(action: A): ActionResult<A> | undefined {
    return this.ask ? this.ask(action) : undefined;
  }

  override step(): void {
    throw new Error("A replica is never stepped: its states are its server's (client/replica-driver.ts)");
  }
}

/**
 * The server's state, whole: the replica goes on from it, and keeps the snapshot (nobody else holds it). Its records
 * are other objects from here on: what was known of the steps the old ones took by themselves (net/delta-steps.ts) is
 * forgotten, and found again with the next patch — a whole state may come in the middle of a match (a replay's head
 * put elsewhere: server/match-server.ts `seek`).
 */
export function loadWhole(replica: Sim, snapshot: SimSnapshot): void {
  replica.loadState(snapshot, true);
  forget(replica.state);
}

/**
 * What changed in the server's state, applied to the replica in place: every record that stays is the object it was.
 * `tick`: the sim's tick the state is of — what moves by itself (sim/field-steps.ts) takes its steps for every tick
 * since the replica's own, as the server reckoned when it left those fields out of the patch (null: nothing else
 * changed). What is derived from the state is built again only when its part of the state changed — the map's tiles,
 * and the world's indices when a soldier or an entity came or went (the spatial hash follows moves by itself, as it
 * does in a sim that is stepped: sim/world/world.ts).
 */
export function applyState(replica: Sim, patch: StatePatch | null, tick: number): void {
  const state = replica.state;
  const gone = ticksBetween(state.tick, tick);
  if (patch === null && gone === 0) return;
  applyPatch(state, patch, stepsPlan(), gone);
  if (patch === null) return;
  const o = (patch as Partial<ObjectPatch>).o;
  if(!o || o.scripts !== undefined)installScriptContent(state);
  if (!o || o.tiles !== undefined) replica.map.applyTiles(state.tiles);
  if (!o || rosterChanged(o.entities) || rosterChanged(o.soldiers)) replica.world.rebuild();
}

/**
 * Hand the replica's listeners the server's events, in order, each with the stamp the server gave it — as the sim
 * hands out a tick's: each listener isolated, and what one threw thrown again here once all have heard everything.
 * The events also stand in the replica's per-step log (`fresh`: a new tick's — the log starts again).
 */
export function hearEvents(replica: Sim, events: readonly WireEvent[], fresh: boolean): void {
  const log = replica.log;
  if (fresh) log.length = 0;
  const publish = replica.events.publish.bind(replica.events) as (type: SimEventType, payload: SimEventMap[SimEventType], stamp: WireEvent) => void;
  for (const e of events) {
    log.push({ type: e.type, ...e.payload } as (typeof log)[number]);
    // (An event on the wire is its own stamp: its tick and its number within it.)
    publish(e.type, e.payload, e);
  }
  replica.events.rethrow();
}
