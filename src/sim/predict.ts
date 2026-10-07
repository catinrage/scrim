/**
 * Prediction's seam (docs/plan D1; the network spike's answer 3): a client
 * takes its own soldier's step (sim/soldier-step.ts) on its replica — a
 * never-stepped sim loaded from the server's states — as soon as it has the
 * command, and does not wait a round trip to see its own body move.
 *
 * `InertContext` is the context that step runs in. It reads the replica — its
 * map, its soldiers, its entities — and keeps to itself everything the step
 * does besides writing the soldier:
 *
 * - **emit**: an event is kept in `events` (the client may show its own
 *   footstep or shot at once), never handed to the replica's listeners;
 * - **spawn**: its entity store is inert (sim/world/world.ts): what the
 *   hands would put into the world — a grenade thrown, a gun let go of — is
 *   made and dropped (`spawned` keeps what was made, for whoever shows a
 *   stand-in of it), and nothing is taken out;
 * - **damage**: every blow and every heal is cancelled by its own hooks, so
 *   a predicted round hurts nobody and scores nothing;
 * - **the dice and the counters**: its state is a copy of the replica's top
 *   level (the lists themselves are the replica's), so a draw, a new id or a
 *   new item uid moves nothing in the replica.
 *
 * The four above keep to the context what goes through it. The few places
 * that write another body or an entity directly ask the context instead
 * (`predicting`: the one soldier it may write; sim/context.ts `mayWrite`,
 * `isPrediction`) and do nothing in a prediction: what E acts on and a
 * weapon walked over (sim/world/interact.ts, sim/pickup.ts), a status dosed
 * on someone else (sim/damage/status.ts), a shove (a backblast's, a
 * shield's), a plate a round stops on (sim/melee/shield.ts), the hold a pair
 * of cuffs puts on its man, a hole carved through smoke
 * (sim/smoke-carve.ts), a detonator's charges (sim/items/detonate.ts). A new
 * item whose hands write the world some other way is caught by
 * tests/sim-predict.test.ts: it takes a busy player's every step on a
 * replica, and puts every item of the content into a predicted soldier's
 * hands in three scenes — nothing but the soldier may change.
 *
 * What is predicted, in the order the sim does it: the soldier's step
 * (`hands` false: aim, stance, movement, footstep, flashlight; true: its
 * hands too — their timers, switching, reloading, firing, throwing), then
 * its own statuses' tick (they slow and hold it).
 *
 * A prediction may be taken on a **copy** of the soldier (`refresh(standIn)`):
 * the context's roster then holds the copy in the soldier's place, and not
 * even the soldier is written in the replica — whoever predicts shows what it
 * likes of the copy (client/net/prediction.ts: the body, eased). And a tick
 * that brought no command is predicted as the sim takes one (`command` null:
 * its last command held a while, then idle — `rules.commandHold`).
 *
 * WHAT REMAINS outside a prediction, and comes with the server's states: a
 * blow it takes and its death and respawn; a status someone doses it with;
 * the separation pass (two bodies eased apart); what E did (a gun taken up,
 * a door, a seat); a seated soldier's whole tick (its command drives the
 * thing it mans); kills, assists and the mode's score. The events of a
 * predicted step carry no stamp: matching them with the server's (a shot
 * heard twice) is the hands' prediction's work (M8b).
 */
import { sanitizeCommand, type Command } from "./command";
import type { SimContext, SimWhole } from "./context";
import { regenOf } from "./damage/regen";
import { tickBearer } from "./damage/status-phase";
import type { SimEvent, SimEventMap } from "./events";
import type { GameMap } from "./game-map";
import { createHooks, type SimHooks } from "./hooks";
import { missingCommand, standStill, stepSoldier } from "./soldier-step";
import { endGuardOn } from "./spawn-guard";
import type { SimState, Soldier } from "./state";
import { isFrozen } from "./teams/modes";
import { TICK_DT } from "./types";
import type { Entity } from "./world/entity";
import { World } from "./world/world";

export class InertContext implements SimContext {
  /** The replica's top level, copied: its counters and dice are this context's own; its lists and records are the replica's. */
  readonly state: SimState;
  readonly map: GameMap;
  /** An inert store over the replica's entities: every query, no change. */
  readonly world: World;
  /** Hooks that cancel every blow and every heal. */
  readonly hooks: SimHooks = createHooks();
  /** What the predicted steps said, in order: the caller reads and empties it. */
  readonly events: SimEvent[] = [];
  /** What the predicted steps would have put into the world — made, and not kept (a grenade thrown, a gun let go of) —, in order: the caller reads and empties it. */
  readonly spawned: Entity[] = [];
  /** The soldier being predicted (`SimContext.predicting`): the one body this context writes; -1 between predictions. */
  predicting = -1;
  /** The replica's entities and soldiers as its world was last indexed, record by record (a null between the two lists). */
  private readonly indexed: (object | null)[] = [];

  constructor(private readonly replica: SimWhole) {
    this.state = { ...replica.state };
    this.map = replica.map;
    this.world = new World(this, true);
    this.hooks.damage.add(() => null);
    this.hooks.heal.add(() => 0);
  }

  /**
   * The replica loaded a state (or anything in it changed): take its top level again and index its world afresh.
   * `standIn`: a copy of one of its soldiers, which takes that soldier's place in this context's roster — a prediction
   * of it then writes the copy, and nothing of the replica at all.
   */
  refresh(standIn?: Soldier): void {
    Object.assign(this.state, this.replica.state);
    if (standIn) this.state.soldiers = this.replica.state.soldiers.map((s) => (s.id === standIn.id ? standIn : s));
    // The same records in the same places (a state that only moved them: most): the index follows their moves. Any
    // other — one came, went, or is another record now — and it is built again.
    if (this.sameRecords()) this.world.sync();
    else this.world.rebuild();
  }

  /** Are the replica's entities and soldiers the records they were when the world was last indexed? (They are remembered as they are now.) */
  private sameRecords(): boolean {
    const { entities, soldiers } = this.replica.state;
    const was = this.indexed;
    const n = entities.length + 1 + soldiers.length;
    let same = was.length === n;
    for (let i = 0; same && i < entities.length; i++) same = was[i] === entities[i];
    for (let i = 0; same && i < soldiers.length; i++) same = was[entities.length + 1 + i] === soldiers[i];
    if (same) return true;
    was.length = 0;
    for (const e of entities) was.push(e);
    was.push(null);
    for (const o of soldiers) was.push(o);
    return false;
  }

  /** The inert store made an entity it does not keep (sim/world/world.ts `WorldHost.made`). */
  made(e: Entity): void {
    this.spawned.push(e);
  }

  emit<K extends keyof SimEventMap>(type: K, payload: SimEventMap[K]): void {
    const e = { type, ...payload } as SimEvent;
    this.events.push(e);
    // Of the sim's own consumers (sim/sim.ts `emit`) the one that writes a soldier: its own shot ends its spawn
    // protection. (The bots' hearing is the server's.)
    if ((e as { soldierId?: number }).soldierId === this.predicting) endGuardOn(this, e);
  }
}

/**
 * Soldier `id`'s own step for tick `tick` under `command`, on the replica `ctx` reads: what the server will do with
 * that command, as far as the soldier's own step goes (see the header). `command` null: the tick brings none (it came
 * late, or never), and the soldier is given what the sim gives one then. `hands`: its hands too. False when there is
 * nothing to predict: no such soldier, or it is down, or seated (its command drives what it mans).
 */
export function predictSoldier(ctx: InertContext, id: number, command: Command | null, tick: number, hands = false): boolean {
  const s: Soldier | undefined = ctx.state.soldiers.find((o) => o.id === id);
  if (!s || !s.alive || s.seat >= 0) return false;
  const hold = ctx.state.rules.commandHold;
  const cmd = sanitizeCommand(command ?? missingCommand(s, hold));
  ctx.state.tick = tick;
  ctx.state.time = tick * TICK_DT;
  ctx.predicting = id;
  try {
    // As the sim does for a human given a command: it is the one held if the next goes missing (sim/sim.ts).
    if (command && !s.isBot && hold > 0) {
      s.lastCommand = cmd;
      s.missed = 0;
    }
    if (isFrozen(ctx)) standStill(ctx, s);
    else stepSoldier(ctx, s, cmd, hands);
    s.buttons = cmd.buttons;
    // Its statuses' tick (the status phase: sim/damage/status-phase.ts), which comes after every soldier's step.
    if (s.status.length > 0) tickBearer(ctx, s, s.aim);
    // Then its health coming back, where the rules say so (sim/damage/regen.ts).
    regenOf(ctx, s);
  } finally {
    ctx.predicting = -1;
  }
  return true;
}
