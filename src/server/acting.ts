/**
 * A client's actions as its match's server takes them (server/match-server.ts): who may ask for what (server/policy.ts),
 * how often a guest may ask, the answer that goes back with the state that shows it, and each client's place in the
 * roster through a restart.
 */
import type { ActionAnswer, ActionMessage } from "../net/protocol";
import { refused, type SimAction } from "../sim/actions";
import type { Sim } from "../sim/sim";
import { players } from "../sim/summons/bond";
import { isRecord } from "./checks";
import { isGuestTool, mayAct, type Judging } from "./policy";
import type { Seat } from "./seat";

export { mayAct } from "./policy";

/**
 * What became of an action: its answer; whether anything was done (every client is owed the state that shows it); and,
 * refused, whether its answer goes back at once (`now`) or — past the guest's budget — with its next state.
 */
export interface Acted {
  readonly answer: ActionAnswer;
  readonly done: boolean;
  readonly now: boolean;
}

/**
 * `seat`'s action, taken on `sim` now — between two ticks — and what it answered; `seats`: every client of the match;
 * `now`: the server's time, ms. A guest's asks are budgeted (server/seat.ts `asks`: so many a second, so many at once),
 * and its sandbox tools under `sv.cheats` more tightly (`tools`): past either an action is refused unseen — a guest
 * cannot fill the match with vehicles, nor have every client sent a state for every message it sends. An action the
 * server's policy refuses (server/policy.ts) is answered so, and nothing is done.
 */
export function act(sim: Sim, seats: Iterable<Seat>, seat: Seat, message: ActionMessage, judging: Judging, now = 0): Acted {
  const seq = typeof message.seq === "number" && Number.isSafeInteger(message.seq) ? message.seq : -1;
  const no = (at: boolean): Acted => ({ answer: { seq, result: refused(message.action) }, done: false, now: at });
  if (!seat.operator && !seat.asks.take(now)) return no(false);
  if (!mayAct(seat, message.action, sim.state, judging)) return no(true);
  if (!seat.operator && isGuestTool(message.action) && !seat.tools.take(now)) return no(true);
  // A restart deals the soldiers' ids again: each client's player is where it was in the roster.
  const places = isRecord(message.action) && message.action.type === "reset" ? placesOf(sim, seats) : null;
  try {
    return { answer: { seq, result: sim.dispatch(message.action as SimAction) }, done: true, now: true };
  } catch (err) {
    // (A debug operation may throw half way: what it did before that happened, and goes out with the state.)
    return { answer: { seq, error: err instanceof Error ? err.message : String(err) }, done: true, now: true };
  } finally {
    if (places) deal(sim, places);
  }
}

/** Where each client's player stands in the roster (-1: it has none). */
export function placesOf(sim: Sim, seats: Iterable<Seat>): Map<Seat, number> {
  const roster = players(sim.state);
  const out = new Map<Seat, number>();
  for (const seat of seats) out.set(seat, seat.soldier < 0 ? -1 : roster.findIndex((s) => s.id === seat.soldier));
  return out;
}

/** After a restart: each client's player is the soldier at its place in the roster (its next state says so, if that is another). */
export function deal(sim: Sim, places: ReadonlyMap<Seat, number>): void {
  const roster = players(sim.state);
  for (const [seat, place] of places) if (place >= 0) seat.soldier = roster[place]?.id ?? -1;
}
