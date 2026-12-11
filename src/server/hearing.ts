import { control } from "../sim/hooks/control";
import type { Sim } from "../sim/sim";
/**
 * What a client says, as its match's server hears it (server/match-server.ts `take`): its commands — kept under the
 * tick each is for, with what it says it holds of its states —, how it asks to watch, and a line for the server's
 * console. Each is checked for its shape and held to the client's budgets before anything is kept; nothing here is
 * trusted that came over a link.
 */
import { CONSOLE_LINE_MOST, REPEATS_MOST, type CommandsMessage, type ConsoleLine, type ConsoleRequest, type TickCommands, type WatchMessage } from "../net/protocol";
import { cleanAsk } from "../sim/perception/watch";
import { isCommands } from "./checks";
import type { Seat } from "./seat";
import type { Sending } from "./sending";

const NO_REPEATS: readonly TickCommands[] = [];

/** What hearing a client's commands takes of its server. */
export interface Queueing {
  /** What a client is sent of the state, and what it is held to have. */
  readonly out: Sending;
  /** A replay is played: nobody's commands wait. */
  readonly playing: boolean;
  /** Lag compensation is on (`ServerOptions.compensate`). */
  readonly compensate: boolean;
  /** The latest the message may have arrived, in ticks (`MatchServer.arrival`). */
  readonly arrival: number;
}

/** `seat`'s commands for a tick: what it says it holds of its states, then the commands, kept under their ticks (server/command-buffer.ts). */
export function queue(seat: Seat, message: CommandsMessage, o: Queueing): void {
  if (!Number.isSafeInteger(message.tick) || message.tick < 0 || !isCommands(message.commands)) return;
  const back = message.back;
  if (back !== undefined && (!Array.isArray(back) || back.length > REPEATS_MOST || !back.every(isCommands))) return;
  // What it says it holds of its states and their events (server/sending.ts): never more than it was sent, and
  // never less than it said before (a message may come late).
  const { have, heard } = message;
  if (Number.isSafeInteger(have) && have! >= seat.have && have! <= seat.states) {
    // (The newest word of it: with how its link has been losing — server/sending.ts.)
    seat.have = have!;
    o.out.told(seat, message.lost, message.waits === true);
  }
  if (Number.isSafeInteger(heard) && heard! > seat.heard && heard! <= seat.said) seat.heard = heard!;
  // (A replay's inputs are the recorded ones: nobody's commands wait.)
  if (o.playing) return;
  // How old its picture of the others was as it gave them (lag compensation: sim/rewind.ts), when it says.
  const seen = message.seen;
  const age = o.compensate && typeof seen === "number" && Number.isFinite(seen) ? message.tick - seen : Number.NaN;
  // Kept under the tick each is stamped for, and taken as that tick is made (server/command-buffer.ts).
  seat.commands.put(message.tick, message.commands, back ?? NO_REPEATS, o.arrival, age);
}

/**
 * How `seat`'s player asks to watch — down, or watching with no soldier (judged by the rule as its share is made): true
 * when that changed, so that a held match shows it. A guest's changes are budgeted with its actions (server/seat.ts
 * `asks`); `now`: the server's time, ms.
 */
export function watchAs(seat: Seat, message: WatchMessage, now: number, sim?: Sim): boolean {
  let ask = cleanAsk(message);
  if (!ask || (ask.follow === seat.watch.follow && ask.free === seat.watch.free)) return false;
  if (!seat.operator && !seat.asks.take(now)) return false;
  if (sim?.hooks.spectatorTargetChange.size) {
    const p = control(sim, "spectatorTargetChange", { seatId: seat.id, soldierId: seat.soldier, follow: ask.follow, free: ask.free });
    if (!p) return false;
    ask = cleanAsk({ follow: p.follow, free: p.free });
    if (!ask) return false;
  }
  seat.watch = ask;
  return true;
}

/**
 * A line for the server's console: its shape held to, and its client's budget (server/seat.ts `lines`: a few a second
 * — past it a line is dropped, and the client told so once, by `print`); the request to hand whoever hosts the
 * console (`ServerOptions.console`), or null: none.
 */
export function consoleLine(seat: Seat, message: ConsoleRequest, now: number, print: (lines: readonly ConsoleLine[]) => void): ConsoleRequest | null {
  const { seq, line, rcon } = message;
  if (!Number.isSafeInteger(seq) || typeof line !== "string" || line.length > CONSOLE_LINE_MOST) return null;
  if (rcon !== undefined && (typeof rcon !== "string" || rcon.length > CONSOLE_LINE_MOST)) return null;
  if (!seat.lines.take(now)) {
    if (!seat.linesDropped) print([{ kind: "error", text: "Too many console lines at once: the rest are dropped for a moment." }]);
    seat.linesDropped = true;
    return null;
  }
  seat.linesDropped = false;
  return { t: "console", seq, line, ...(rcon !== undefined ? { rcon } : {}) };
}
