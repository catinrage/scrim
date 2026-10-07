/**
 * What a match's server sends a client of the state (server/match-server.ts): the share the filter gave it
 * (server/seat.ts), whole — a snapshot its replica loads — or as a patch against a state it holds (net/delta.ts),
 * with the events since, the answers to its actions, who it is when that changed, and how its commands have been
 * arriving. What a client is to hold is kept beside its seat (`Seat.shadow`): the next patch is made against it.
 *
 * **On a stream** (a link with one: single player's loopback, a WebSocket) every state arrives, in order: each is a
 * patch against the one before, with the events since, and nothing more is said.
 *
 * **As datagrams** (a link whose unreliable lane is one of its own: net/protocol.ts "States as datagrams"), a state
 * may be lost, and the next must not wait for it:
 *
 * - each state has its number, and its patch is against a state the client holds as it arrives, gathered from the
 *   shadow's stamps (net/delta-since.ts): the server keeps no state but the newest, and the stamps are what it needs
 *   of the older ones. Which state is the server's choice (`ServerOptions.bases`):
 *   - **what the client is expected to hold** (the default): the state before, on a link that has lost nothing — a
 *     state then costs what it costs on a stream — and a few states further back on one that loses (`Seat.spare`,
 *     `SPARE_MOST` at most): as many as make a run of losses that long rare at the share the link has been losing
 *     (`spareFor`), and one more each time the client had to wait all the same. Every change then travels that many
 *     times more, and a state lost holds nothing up. A client that waits says so, and is sent the next against what
 *     it said it holds; a link that has lost nothing for `CALM_AFTER` states is trusted with one state fewer;
 *   - **what the client acknowledged**: always the newest state it said it holds (`Seat.have`), or was sent on the
 *     reliable lane since (`Seat.sure`). Nothing ever waits; every change is said again until the client's word is
 *     back, so a state costs more the longer the round trip;
 * - an event travels with the state of its tick, and with the ones that follow as often as a change does
 *   (`Seat.spare`; twice against what was acknowledged), and waits in `Seat.unheard` until the client says it heard
 *   it; one that is known to be lost — the client holds a state newer than the last that carried it, and still waits
 *   for it — goes again, with everything after it;
 * - a state that must arrive goes on the reliable lane, with every event not known to be heard, and what follows
 *   stands to it: a whole state, one with an answer or with who the client is, and — the bound on all of the above —
 *   one for a client that has said nothing of what it holds for `RELY_AFTER` states, or has too many events unheard.
 *
 * A datagram that would not fit the path is the link's business, not this module's: it sends such a state on its
 * stream, where it is one more that may come late (net/lane.ts).
 */
import { diffInto, plainOf, shadowOf, type Shadow } from "../net/delta";
import { ticksBetween, type Plan } from "../net/delta-plan";
import { since } from "../net/delta-since";
import { eventsAtPrecision, LEAD_PLACES } from "../net/event-precision";
import type { WireEvent } from "../net/protocol";
import { statePlan } from "../net/state-plan";
import type { Sim } from "../sim/sim";
import { clonePlain, SNAPSHOT_VERSION, type SimSnapshot } from "../sim/snapshot";
import type { SimState } from "../sim/state";
import type { ClientShare, Seat } from "./seat";
import type { ServerOptions } from "./server-options";

/** The most states that carry an event as datagrams before the server waits to hear of it (see the header). */
export const EVENT_SENDS = 2;
/** The most states back a patch is made against for a link that loses (`Seat.spare`): every change then travels that many times and once more. */
export const SPARE_MOST = 3;
/** States without a loss after which a link is trusted with one state fewer to spare: ten seconds. */
export const CALM_AFTER = 640;
/** The states a link's share of losses is taken over (an average that fades: sixteen seconds' worth). */
const LOSS_OVER = 1024;
/**
 * The states to spare for a link that loses share `loss` of them (see the header): the fewest that make a run of
 * losses one longer — which would make the client wait a round trip — come less than once in some ten minutes.
 */
export function spareFor(loss: number): number {
  if (!(loss > 0.0002)) return 0;
  let spare = 1;
  for (let run = loss * loss; run > 3e-5 && spare < SPARE_MOST; run *= loss) spare++;
  return spare;
}
/**
 * A client this many states behind what it is being sent — by what it said it holds — is sent the state on the
 * reliable lane (see the header): well under the ticks a patch may bridge with steps (net/delta-plan.ts
 * `TICKS_MOST`), and more than a round trip of half a second.
 */
export const RELY_AFTER = 40;
/** The most events kept to be sent again; with more unheard, the next state takes them all on the reliable lane. */
export const UNHEARD_MOST = 512;

export class Sending {
  /** A state travels whole every time (`ServerOptions.states`), not as a patch after the first. */
  readonly whole: boolean;
  /** The state's plan as its clients are sent it (net/state-plan.ts), and whether that is anything but every field to the bit. */
  private readonly plan: Plan;
  private readonly known: boolean;
  private readonly precise: boolean;
  /** A datagram's state is made against what its client acknowledged, whatever its link (`ServerOptions.bases`). */
  private readonly acknowledged: boolean;
  /** The number of the first event the last call of `events` answered (`StateMessage.said`). */
  private first = 0;

  constructor(
    private readonly sim: Sim,
    options: Pick<ServerOptions, "states" | "known" | "precise" | "bases">,
  ) {
    this.whole = options.states === "full";
    this.known = options.known === true;
    this.precise = options.precise === true;
    this.acknowledged = options.bases === "acknowledged";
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
   * A client's word of how its link has been losing its states (`CommandsMessage.lost`, `waits`, as they came: never
   * trusted — the most it gets a client is states made further back, for itself): one more state to spare each time
   * it has to wait, no fewer than one while it loses at all.
   */
  told(seat: Seat, lost: unknown, waits: boolean): void {
    if (waits && !seat.stuck) {
      seat.spare = Math.min(SPARE_MOST, seat.spare + 1);
      seat.calm = seat.states + CALM_AFTER;
    }
    seat.stuck = waits;
    // The share of its states that never came, of late: of those it has told of since its last word.
    const gone = typeof lost === "number" && Number.isSafeInteger(lost) && lost > seat.lost ? Math.min(lost - seat.lost, RELY_AFTER) : 0;
    const told = seat.have + seat.lost + gone - seat.accounted;
    if (told <= 0) return;
    seat.accounted += told;
    seat.lost += gone;
    const fade = Math.min(1, told / LOSS_OVER);
    seat.loss += (gone / told - seat.loss) * fade;
    if (gone === 0) return;
    // It loses: as many to spare as its share of losses asks, for a while yet.
    seat.spare = Math.max(seat.spare, spareFor(seat.loss));
    seat.calm = seat.states + CALM_AFTER;
  }

  /**
   * The events a state for `seat` carries (see the header): `fresh`, those since its last state, and — as a datagram
   * (`datagram`: the state's number is `count`) — those still to be sent again, or on the reliable lane all that are
   * not known to be heard. `this.first` is the number of the first of them.
   */
  private events(seat: Seat, fresh: readonly WireEvent[], datagram: boolean, count: number): readonly WireEvent[] {
    const log = seat.unheard;
    // (What it has heard is let go.)
    const heard = seat.heard - (seat.said - log.length);
    if (heard > 0) log.splice(0, Math.min(log.length, heard));
    const from = seat.said - log.length;
    seat.said += fresh.length;
    if (!datagram) {
      this.first = from;
      if (log.length === 0) return fresh;
      const all = log.map((sent) => sent.event).concat(fresh);
      log.length = 0;
      return all;
    }
    for (const event of fresh) log.push({ event, sends: 0, last: 0 });
    // From the oldest when that one is known to be lost, or the client waits (whatever it has not heard goes with the
    // state that sets it going again); else from the first not sent often enough.
    const sends = this.acknowledged ? EVENT_SENDS : Math.min(EVENT_SENDS, 1 + seat.spare);
    let at = 0;
    const oldest = log[0];
    if (!(seat.stuck || (oldest && oldest.sends >= sends && seat.have >= oldest.last))) while (at < log.length && log[at]!.sends >= sends) at++;
    this.first = from + at;
    if (at === log.length) return fresh.length === 0 ? fresh : [];
    const out: WireEvent[] = [];
    for (let i = at; i < log.length; i++) {
      const sent = log[i]!;
      sent.sends++;
      sent.last = count;
      out.push(sent.event);
    }
    return out;
  }

  /** `seat` is sent `share` whole, whatever it holds (see `state`). */
  private again(seat: Seat, share: ClientShare, tick: number, step: number, rounded: Map<WireEvent, WireEvent> | null): void {
    seat.shadow = null;
    this.state(seat, share, tick, step, rounded);
  }

  /**
   * Client `seat` is sent `share` — the state of the sim's tick `tick`, the server's `step` — unless it has nothing
   * new to hear: the same state, no event, no answer, the same soldier.
   */
  state(seat: Seat, share: ClientShare, tick: number, step: number, rounded: Map<WireEvent, WireEvent> | null): void {
    const answers = seat.answers.length > 0 ? seat.answers : undefined;
    // Who it is, when the server made it someone else (its player came in; a restart dealt the ids again).
    const you = seat.soldier === seat.told ? undefined : seat.soldier;
    // (Its own soldier is another now: what was rounded for it is its own, to the bit — the state whole again.)
    if (this.precise && seat.viewed !== seat.soldier) seat.shadow = null;
    const count = seat.states + 1;
    // The newest state it is sure to hold as this one arrives; and whether this one may be lost (see the header).
    const held = Math.max(seat.have, seat.sure);
    const fresh = share.events;
    const datagram = seat.end.datagrams === true && seat.shadow !== null && !answers && you === undefined && count - held <= RELY_AFTER && seat.unheard.length + fresh.length <= UNHEARD_MOST;
    // (A link that has lost nothing for a while is trusted with one state fewer to spare — no fewer than its losses ask.)
    if (seat.spare > 0 && count > seat.calm) {
      seat.spare = Math.max(spareFor(seat.loss), seat.spare - 1);
      seat.calm = count + CALM_AFTER;
    }
    // What this one is made against: what it holds for sure — or, as a datagram, what it is expected to hold by now.
    const base = !datagram || this.acknowledged || seat.stuck ? held : Math.max(held, count - 1 - seat.spare);
    const behind = base < count - 1;
    // The sim's tick went back (the match started over): a client that is some states behind cannot be told how many
    // steps its copy is short of — the state goes whole, and everything after stands to it.
    if (seat.shadow !== null && tick < seat.tick && (datagram || behind)) return this.again(seat, share, tick, step, rounded);
    // What moves by itself has taken its steps in the client's copy for every tick since its last state. (Stamps are
    // kept only where a state may be made against an older one than the last: a stream pays nothing for them.)
    const next = seat.shadow === null ? null : diffInto(seat.shadow, share.state, ticksBetween(seat.tick, tick), seat, datagram || behind ? count : 0, base);
    if (seat.shadow !== null && next === null && fresh.length === 0 && !answers && you === undefined && seat.tick === tick) return;
    if (answers) seat.answers = [];
    seat.told = seat.soldier;
    seat.tick = tick;
    // How its commands have been arriving, with every state it is sent (what it steers its clock by).
    const buffer = seat.commands;
    const arrived = buffer.report();
    const lead = arrived ? (rounded ? Math.round(arrived.lead * 2 ** LEAD_PLACES) / 2 ** LEAD_PLACES : arrived.lead) : 0;
    const pending = buffer.pending;
    const timing = { step, ack: buffer.ack, held: buffer.held, ...(arrived ? { of: arrived.of, lead } : {}), ...(pending > 0 ? { pending } : {}) };
    const events = this.events(seat, rounded ? eventsAtPrecision(fresh, rounded) : fresh, datagram, count);
    // Its number, and its events': said where the client's own count may not be the server's (a state before it was lost).
    const numbers = datagram || !seat.counted ? { count, said: this.first } : {};
    // (Who it is — and, one that watches from now on, with which side.)
    const more = { ...(answers ? { answers } : {}), ...(you !== undefined ? { you } : {}), ...(you !== undefined && seat.watcher ? { watch: seat.side } : {}), ...numbers };
    seat.states = count;
    seat.counted = !datagram;
    if (!datagram) seat.sure = count;
    if (seat.shadow === null) {
      const kept = this.keep(seat, share.state, !this.whole);
      seat.end.send({ t: "state", n: ++seat.sent, tick, ...timing, snapshot: this.snapshotOf(share.state, kept), events, ...more });
      return;
    }
    const patch = datagram || behind ? since(seat.shadow, base) : next;
    const against = behind ? { from: base } : {};
    if (datagram) seat.end.send({ t: "state", n: 0, tick, ...timing, patch, events, ...more, ...against }, "unreliable");
    else seat.end.send({ t: "state", n: ++seat.sent, tick, ...timing, patch, events, ...more, ...against });
  }
}
