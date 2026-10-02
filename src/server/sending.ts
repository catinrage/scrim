/**
 * What a match's server sends a client of the state (server/match-server.ts): the share the filter gave it
 * (server/seat.ts), whole — a snapshot its replica loads — or as a patch against what it was last sent (net/delta.ts),
 * with the events since, the answers to its actions, who it is when that changed, and how its commands have been
 * arriving. What a client is to hold is kept beside its seat (`Seat.shadow`): the next patch is made against it.
 */
import { diffInto, plainOf, shadowOf, type Shadow } from "../net/delta";
import { ticksBetween, type Plan } from "../net/delta-plan";
import { eventsAtPrecision, LEAD_PLACES } from "../net/event-precision";
import type { WireEvent } from "../net/protocol";
import { statePlan } from "../net/state-plan";
import type { Sim } from "../sim/sim";
import { clonePlain, SNAPSHOT_VERSION, type SimSnapshot } from "../sim/snapshot";
import type { SimState } from "../sim/state";
import type { ClientShare, Seat } from "./seat";
import type { ServerOptions } from "./server-options";

export class Sending {
  /** A state travels whole every time (`ServerOptions.states`), not as a patch after the first. */
  readonly whole: boolean;
  /** The state's plan as its clients are sent it (net/state-plan.ts), and whether that is anything but every field to the bit. */
  private readonly plan: Plan;
  private readonly known: boolean;
  private readonly precise: boolean;

  constructor(
    private readonly sim: Sim,
    options: Pick<ServerOptions, "states" | "known" | "precise">,
  ) {
    this.whole = options.states === "full";
    this.known = options.known === true;
    this.precise = options.precise === true;
    this.plan = statePlan({ known: this.known, precise: this.precise });
  }

  /**
   * A state as a snapshot a replica loads (sim/snapshot.ts): a copy; nothing of the server's own waits in it. The seed
   * the match's dice start from goes with the whole state alone: a client sent its share is sent none of the dice,
   * and not their start either.
   */
  snapshotOf(state: Readonly<SimState>, kept: Shadow | null): SimSnapshot {
    const seed = !this.known && state === this.sim.state ? this.sim.seed : 0;
    // (The state as the client is to hold it: what the shadow says, where the plan leaves anything out or rounds it.)
    const held = kept ? (plainOf(kept) as SimState) : (clonePlain(state) as SimState);
    return { version: SNAPSHOT_VERSION, map: this.sim.map.data.def.id, seed, modeOptions: { ...this.sim.modeOptions }, state: held, queued: [], seq: 0 };
  }

  /**
   * `seat` is about to be sent `state` whole: the shadow of what it will hold (null where a copy of the state is that
   * already — every field, to the bit — and no shadow is asked for), kept as the seat's own when `hold`.
   */
  keep(seat: Seat, state: Readonly<SimState>, hold: boolean): Shadow | null {
    const kept = hold || this.known || this.precise ? shadowOf(state, this.plan, seat) : null;
    seat.shadow = hold ? kept : null;
    seat.tick = state.tick;
    seat.viewed = seat.soldier;
    return kept;
  }

  /** What one send rounds, once for all its clients (at precision, an event is rounded once however many are sent it); null: nothing is rounded. */
  rounding(): Map<WireEvent, WireEvent> | null {
    return this.precise ? new Map<WireEvent, WireEvent>() : null;
  }

  /**
   * Client `seat` is sent `share` — the state of the sim's tick `tick`, the server's `step` — unless it has nothing
   * new to hear: the same state, no event, no answer, the same soldier.
   */
  state(seat: Seat, share: ClientShare, tick: number, step: number, rounded: Map<WireEvent, WireEvent> | null): void {
    const answers = seat.answers.length > 0 ? seat.answers : undefined;
    if (answers) seat.answers = [];
    // Who it is, when the server made it someone else (its player came in; a restart dealt the ids again).
    const you = seat.soldier === seat.told ? undefined : seat.soldier;
    seat.told = seat.soldier;
    // (Its own soldier is another now: what was rounded for it is its own, to the bit — the state whole again.)
    if (this.precise && seat.viewed !== seat.soldier) seat.shadow = null;
    // What moves by itself has taken its steps in the client's copy for every tick since its last state.
    const patch = seat.shadow === null ? null : diffInto(seat.shadow, share.state, ticksBetween(seat.tick, tick), seat);
    if (seat.shadow !== null && patch === null && share.events.length === 0 && !answers && you === undefined && seat.tick === tick) return;
    seat.tick = tick;
    // How its commands have been arriving, with every state it is sent (what it steers its clock by).
    const buffer = seat.commands;
    const arrived = buffer.report();
    const lead = arrived ? (rounded ? Math.round(arrived.lead * 2 ** LEAD_PLACES) / 2 ** LEAD_PLACES : arrived.lead) : 0;
    const timing = { step, ack: buffer.ack, held: buffer.held, ...(arrived ? { of: arrived.of, lead } : {}) };
    const told = rounded ? eventsAtPrecision(share.events, rounded) : share.events;
    const more = { ...(answers ? { answers } : {}), ...(you !== undefined ? { you } : {}) };
    if (seat.shadow === null) {
      const kept = this.keep(seat, share.state, !this.whole);
      seat.end.send({ t: "state", n: ++seat.sent, tick, ...timing, snapshot: this.snapshotOf(share.state, kept), events: told, ...more });
      return;
    }
    seat.end.send({ t: "state", n: ++seat.sent, tick, ...timing, patch, events: told, ...more });
  }
}
