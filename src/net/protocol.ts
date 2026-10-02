/**
 * What a match's server and its clients say to each other (docs/plan D1, D2):
 * plain data, every message — it survives a JSON round trip or a structured
 * clone (net/link.ts), so the same messages go over the loopback today and a
 * socket later. Not a wire format: a binary codec packs these (M8).
 *
 * **Ticks are counted by the server** (`step`: how many it has made, which
 * never goes back — not the sim's own tick, which a restart starts again).
 * That count is the one clock both ends speak of: a state says which tick it
 * is of, and a command says which tick it is for.
 *
 * **Client → server.** A client says what its player does:
 *
 * - `cmd` (unreliable lane): the commands for one tick, stamped with that
 *   tick — its own soldier's; an operator's may name any soldier (a debug
 *   puppet, a human body nobody is at the controls of) — and, repeated, those
 *   of the few ticks before it (`back`), so that one message lost loses no
 *   command. The server takes a tick's commands as it makes that tick, and
 *   no other (server/command-buffer.ts); a tick whose commands have not come
 *   holds the soldier's last (`rules.commandHold`).
 * - `act` (reliable): an action asked of the match (sim/actions.ts), numbered
 *   by the client; its answer comes back under that number.
 * - `clock` (reliable): the match's pace — slow motion, pause — and a fresh
 *   start of its tick count's remainder. A server honours it from an operator
 *   (single player's one client), and from nobody else.
 *
 * **Server → client**, all on the reliable lane, numbered per client from 1
 * (`n`: a client that is handed one out of turn knows its link is broken):
 *
 * - `hello`, once: who the client is, and the match whole.
 * - `state`, after every tick and after anything else that changed the match
 *   (an action taken between two ticks): the state the client may have — a
 *   patch against the one it was last sent (net/delta.ts), or the whole state
 *   again — the events since the last message, each with its stamp, and the
 *   answers to the client's actions. With it, how the client's commands have
 *   been arriving (`ack`, `of` and `lead`, `held`): what the client steers
 *   its own clock by (client/net/).
 * - `clock`: the match's pace changed.
 */
import type { ActionResult, SimAction } from "../sim/actions";
import type { Command } from "../sim/command";
import type { SimEventMap, SimEventType } from "../sim/events";
import type { SimSnapshot } from "../sim/snapshot";
import type { StatePatch } from "./delta";

/** Raised when a message's shape changes. (2: ticks counted by the server, commands for a tick and repeated, how they arrive.) */
export const PROTOCOL = 2;

/** An event as it travels: its type, its fields as they were emitted, and its stamp — the tick it happened in and its number within it (core/events.ts `EventStamp`: an event on the wire is its own stamp). */
export interface WireEvent<K extends SimEventType = SimEventType> {
  readonly type: K;
  readonly tick: number;
  readonly seq: number;
  readonly payload: SimEventMap[K];
}

/** A tick's commands, by soldier id. */
export type TickCommands = readonly (readonly [id: number, command: Command])[];

/** The commands for one tick (see the header). */
export interface CommandsMessage {
  readonly t: "cmd";
  /** The server's tick they are for (its `step` count): the tick that takes them. */
  readonly tick: number;
  readonly commands: TickCommands;
  /** The commands of the ticks before it, the newest first (`tick` − 1, `tick` − 2 …), sent again: at most `REPEATS_MOST`. */
  readonly back?: readonly TickCommands[];
}

/** The most ticks' commands a message may repeat (`CommandsMessage.back`): more are not looked at. */
export const REPEATS_MOST = 7;

/** An action asked of the match. `seq`: the client's number for it. */
export interface ActionMessage {
  readonly t: "act";
  readonly tick: number;
  readonly seq: number;
  readonly action: SimAction;
}

/** The match's clock: its pace from now on (`scale`: 1, slow motion's ½ and ¼, 0 paused), and/or `resync`: no fraction of a tick left over. */
export interface ClockRequest {
  readonly t: "clock";
  readonly tick: number;
  readonly scale?: number;
  readonly resync?: boolean;
}

export type ClientMessage = CommandsMessage | ActionMessage | ClockRequest;

/** What an action did (sim/actions.ts `ActionResults`; absent: nothing to say yet — it waits for the next tick), or why it could not be taken. */
export interface ActionAnswer {
  readonly seq: number;
  readonly result?: ActionResult;
  readonly error?: string;
}

/** Who the client is and the match as it stands. */
export interface HelloMessage {
  readonly t: "hello";
  readonly n: number;
  readonly protocol: number;
  /** The soldier the client's player is (-1: it only watches). */
  readonly you: number;
  /** The client runs the match: its actions are taken, its commands may drive any soldier, the clock is its to set. */
  readonly operator: boolean;
  /** The match's pace now. */
  readonly scale: number;
  /** The state the client may have, whole, as a snapshot its replica loads (sim/snapshot.ts): it names the map and the mode. */
  readonly snapshot: SimSnapshot;
  /** The ticks the server has made so far (see the header): the state is of that tick. */
  readonly step: number;
}

/** The match after a tick, or after something else changed it (see the header). */
export interface StateMessage {
  readonly t: "state";
  readonly n: number;
  /** The sim's tick the state is of (a restart starts it again). */
  readonly tick: number;
  /** The ticks the server has made so far (see the header): the state is of that tick. */
  readonly step: number;
  /** The tick of the last commands of the client's that a tick took (-1: none yet). */
  readonly ack: number;
  /**
   * How the client's commands arrived since its last state (server/command-buffer.ts): of those newly learnt, the one
   * that came the latest — the tick it was for (`of`) and how many ticks before that tick was due it came (`lead`, on
   * the server's tick time; under 0: after it, and the tick held the soldier's last command). Absent: none came.
   */
  readonly of?: number;
  readonly lead?: number;
  /** Ticks made so far with none of the client's commands, since its first came: each held its soldier's last. */
  readonly held: number;
  /** What changed in the state since the client's last (absent or null: nothing; `snapshot` instead: the whole state again). */
  readonly patch?: StatePatch | null;
  readonly snapshot?: SimSnapshot;
  /** The events since the last message, in the order they happened. */
  readonly events: readonly WireEvent[];
  /** Answers to the client's own actions. */
  readonly answers?: readonly ActionAnswer[];
}

/** The match's pace changed. */
export interface ClockMessage {
  readonly t: "clock";
  readonly n: number;
  readonly scale: number;
}

export type ServerMessage = HelloMessage | StateMessage | ClockMessage;
