/**
 * A client's actions as its match's server takes them (server/match-server.ts): who may ask for what, the answer that
 * goes back with the state that shows it, and each client's place in the roster through a restart.
 */
import type { ActionAnswer, ActionMessage } from "../net/protocol";
import { OWN_ACTIONS, refused, TOOL_ACTIONS, type ActionType, type SimAction } from "../sim/actions";
import type { Sim } from "../sim/sim";
import { players } from "../sim/summons/bond";
import { isRecord } from "./checks";
import type { Seat } from "./seat";

/**
 * May `seat` ask for `action`? An operator, anything; a guest, only what is its own and harms nobody (sim/actions.ts
 * OWN_ACTIONS: the kit its soldier wears, what it buys with its own money) — and, where the server's cheats are on
 * (`cheats`: `sv.cheats`, in a mode with the sandbox's tools), the tools (TOOL_ACTIONS) — and only of its own soldier
 * where the action names one. Nobody while a replay is played (`playing`): its inputs are the recorded ones.
 */
export function mayAct(seat: Seat, action: SimAction, playing: boolean, cheats = false): boolean {
  if (playing) return false;
  if (seat.operator) return true;
  if (!isRecord(action) || typeof action.type !== "string") return false;
  const type = action.type as ActionType;
  const tool = cheats && TOOL_ACTIONS.has(type);
  if (!OWN_ACTIONS.has(type) && !tool) return false;
  const id = (action as { id?: unknown }).id;
  if (tool && id === undefined) return true;
  return seat.soldier >= 0 && id === seat.soldier;
}

/** Is `action` one of the sandbox's tools? */
const isTool = (action: unknown): boolean => isRecord(action) && typeof action.type === "string" && TOOL_ACTIONS.has(action.type as ActionType);

/**
 * `seat`'s action, taken on `sim` now — between two ticks — and what it answered; `seats`: every client of the match;
 * `now`: the server's time, ms. A guest's sandbox tools under `sv.cheats` are budgeted (server/seat.ts `tools`: so
 * many a second, so many at once): past it they are refused — a guest cannot fill the match with vehicles.
 */
export function act(sim: Sim, seats: Iterable<Seat>, seat: Seat, message: ActionMessage, playing: boolean, cheats = false, now = 0): ActionAnswer {
  const seq = typeof message.seq === "number" ? message.seq : -1;
  if (!mayAct(seat, message.action, playing, cheats)) return { seq, result: refused(message.action) };
  if (!seat.operator && isTool(message.action) && !seat.tools.take(now)) return { seq, result: refused(message.action) };
  // A restart deals the soldiers' ids again: each client's player is where it was in the roster.
  const places = isRecord(message.action) && message.action.type === "reset" ? placesOf(sim, seats) : null;
  try {
    return { seq, result: sim.dispatch(message.action) };
  } catch (err) {
    // (A debug operation may throw half way: what it did before that happened, and goes out with the state.)
    return { seq, error: err instanceof Error ? err.message : String(err) };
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
