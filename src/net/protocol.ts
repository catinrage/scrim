/**
 * What a match's server and its clients say to each other (docs/plan D1, D2):
 * plain data, every message — it survives a JSON round trip or a structured
 * clone (net/link.ts), so the same messages go over the loopback today and a
 * socket later. Not a wire format: a binary codec packs these (M8).
 *
 * **Joining a server elsewhere** (M8a; a server in the page needs none of it:
 * its one client is made with its seat). A client first says who it is —
 * `hello` (`JoinMessage`: its protocol, the content its build holds, its
 * player's name) — and the server's door (server/door.ts) answers `refused`,
 * with words the player can read, and closes; or it lets the client in: the
 * server's own `hello` follows, with the match as anyone may know it and no
 * soldier yet (`waiting`). The client loads the map and its programs, then
 * says `ready`: its player is put in the match, and the next `state` brings
 * the match whole as that player may know it, and who it is (`you`).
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
 * - `ready` (reliable), from a client that was let in `waiting`: once, or
 *   again after the side it asked for was not given (`sides`, `refused`).
 * - `echoed` (unreliable): the answer to the server's `echo`, at once, with
 *   the key it brought — by which the server times the round trip.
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
 * - `sides`, to a client that waits: how the match's sides stand — when
 *   that changes, and when the side it asked for was not given, with why.
 * - `echo`, a few times a second where the server has a clock: a key to send
 *   back (`echoed`); and `latency`, about once a second: every player's round
 *   trip as the server measured it, by soldier, what changed (the
 *   scoreboard's PING column: server/latency.ts). Real time, beside the
 *   roster: never in a state, a replay or a hash.
 *
 * **The team pick** (M9) is part of the ready step: the server's hello to a
 * client that waits says how the sides stand (`sides`: the people and the
 * bots on each, and the room it has), and `ready` may name the side to play
 * for — none named, the server chooses (server/seating.ts: the side with
 * fewer people, then fewer bodies). A side that is full, or a pick in a match
 * with no sides, is refused in words the player can read: the client waits
 * on, and says `ready` again.
 */
import type { ActionResult, SimAction } from "../sim/actions";
import type { Command } from "../sim/command";
import type { SimEventMap, SimEventType } from "../sim/events";
import type { SimSnapshot } from "../sim/snapshot";
import type { StatePatch } from "./delta";

/**
 * Raised when a message's shape changes, or what a patch means. (2: ticks counted by the server, commands for a tick
 * and repeated, how they arrive. 3: joining a server elsewhere — a client's `hello`, `ready`, `you`. 4: the team
 * pick — a `ready` names a side, `sides`. 5: every player's round trip — `echo`, `echoed`, `latency`. 6: a patch says
 * which of its fields rest, and several ticks are stepped one by one — net/delta.ts.)
 */
export const PROTOCOL = 6;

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
  /**
   * The instant of the match the player's picture showed of the others as these commands were sampled, in the server's
   * ticks (a fraction with it: client/net/playout.ts): what lag compensation will rewind the others to, so that a
   * round lands on what the player aimed at (M8b). Nothing reads it yet.
   */
  readonly seen?: number;
}

/** The most ticks' commands a message may repeat (`CommandsMessage.back`): more are not looked at. */
export const REPEATS_MOST = 7;
/** The most soldiers a tick's commands may name (an operator's puppets): more is no tick's commands. */
export const COMMANDS_MOST = 256;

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

/** The client's map and programs are loaded: its player may be put in the match (see the header). */
export interface ReadyMessage {
  readonly t: "ready";
  // appended (M9: the team pick)
  /**
   * The side its player asks to play for (a team in play: its index in the state's teams). Absent: the server's
   * choice — the side with fewer people, then fewer bodies.
   */
  readonly side?: number;
}

/** The answer to the server's `echo` (see the header): the key it brought, sent back at once. */
export interface EchoedMessage {
  readonly t: "echoed";
  readonly key: number;
}

export type ClientMessage = CommandsMessage | ActionMessage | ClockRequest | ReadyMessage | EchoedMessage;

/** The longest name a player joins under (characters). */
export const PLAYER_NAME_MAX = 24;

/** A client says who it is, before anything else, to a server elsewhere (see the header). */
export interface JoinMessage {
  readonly t: "hello";
  /** The protocol it speaks (`PROTOCOL`): another's is refused. */
  readonly protocol: number;
  /** The content its build holds (sim/content `contentHash`): another's is refused. */
  readonly content: number;
  /** Its player's name. */
  readonly name: string;
  /** The word that makes it the match's operator, on a server that has one (its config's admin token). */
  readonly token?: string;
}

/** Why a server would not let a client in. */
export type RefusalReason =
  /** Another protocol: one of the two is another build's. */
  | "protocol"
  /** Other content (definitions): one of the two is another build's. */
  | "content"
  /** No room for another player. */
  | "full"
  /** What it said first was no hello. */
  | "hello"
  /** The server is closing. */
  | "closing";

/** A server's door would not let the client in: why, in words the player can read. The link closes after it. */
export interface RefusedMessage {
  readonly t: "refused";
  readonly reason: RefusalReason;
  readonly message: string;
}

/** What a server says of itself as it lets a client in. */
export interface ServerInfo {
  /** Its name, as its operator gave it. */
  readonly name: string;
  /** Its map's hash (sim/hash.ts `hashValue` of the map's definition): a client whose own copy differs holds another version of it. */
  readonly mapHash: number;
  /** Players in it now, and at most. */
  readonly players: number;
  readonly maxPlayers: number;
}

/** How a side of a match stands, as a client that waits is told it (the team pick: see the header). */
export interface SideCount {
  /** The team (its index in the state's teams). */
  readonly team: number;
  /** The people on it, and the bots. */
  readonly people: number;
  readonly bots: number;
  /** The most people it takes: it is full once `people` is that many. */
  readonly seats: number;
}

/** The sides of a match, for the ready step. */
export interface SidesInfo {
  /** A side may be asked for (`ReadyMessage.side`): the match has more than one. False: the server seats whoever is ready (a free-for-all). */
  readonly pick: boolean;
  readonly sides: readonly SideCount[];
}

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
  /**
   * The client's player is not in the match yet (a server elsewhere: see the header): `snapshot` is the match as anyone
   * may know it, and nothing more is sent until the client says `ready`. Absent: it has its seat already.
   */
  readonly waiting?: boolean;
  /** The server itself, when it is one elsewhere. */
  readonly server?: ServerInfo;
  // appended (M9: the team pick)
  /** How the match's sides stand, to a client that waits (see the header); absent: the server says nothing of them — it seats whoever is ready. */
  readonly sides?: SidesInfo;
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
  /**
   * The soldier the client's player is from now on (-1: none), when the server put it there itself — its player came
   * into the match (`ready`), a restart dealt the ids again. (A take-over is told by its `control` event.)
   */
  readonly you?: number;
}

/** The match's pace changed. */
export interface ClockMessage {
  readonly t: "clock";
  readonly n: number;
  readonly scale: number;
}

/**
 * How the sides stand now, to a client that waits: sent when that changed since it was last told, and — with
 * `refused` — when the side it asked for was not given (why, in words its player can read): it waits on.
 */
export interface SidesMessage extends SidesInfo {
  readonly t: "sides";
  readonly n: number;
  readonly refused?: string;
}

/** The server times the client's round trip (server/latency.ts): `key` is sent back at once, as it came (`echoed`). */
export interface EchoMessage {
  readonly t: "echo";
  readonly n: number;
  /** A number the client could not foresee (0 .. 2³² − 1). */
  readonly key: number;
}

/** The most a round trip is said to be (ms): slower reads as this. */
export const LATENCY_MOST = 999;
/** In place of a round trip: the player's link is down and its seat is held for it (server/match-server.ts). */
export const LATENCY_AWAY = -1;
/** In place of a round trip: there is none to say any more — its player has left, or is no longer measured. */
export const LATENCY_NONE = -2;

/**
 * Every player's round trip as the server measured it (see the header): by soldier, in whole milliseconds
 * (0 .. `LATENCY_MOST`; `LATENCY_AWAY`, `LATENCY_NONE`) — those that changed since this client was last told.
 */
export interface LatencyMessage {
  readonly t: "latency";
  readonly n: number;
  readonly of: readonly (readonly [id: number, ms: number])[];
}

export type ServerMessage = HelloMessage | StateMessage | ClockMessage | SidesMessage | EchoMessage | LatencyMessage;
