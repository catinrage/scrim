/**
 * A client as its match's server knows it (server/match-server.ts): the
 * player it is, what it may do, what it was last sent — and the seam the
 * per-client filter sits in.
 *
 * **The filter** (docs/plan principle 6: the server only sends a client what
 * its player may know) is one function on the send side, `ShareFilter`: given
 * the seat and the whole — the server's own state and the events since the
 * last send — it answers the share that client is sent. Today's is
 * `SHARE_ALL`: everything. The filter to come cuts the state down with the
 * field groups (sim/field-groups.ts `projectState`: public, presence, owner,
 * server) and the perception service, and drops or thins the events a player
 * could not have perceived; nothing else on either end changes, because the
 * share is diffed against what the seat was last sent whatever it holds.
 *
 * It is asked once a client a send — after every tick, after anything else
 * that changed the match, and as the client joins (no events then) — so a
 * filter that remembers what a player has seen is moved on every tick. What
 * it keeps for a client it keeps under `seat.id`, and drops when the server
 * says the client has left (`ServerOptions.left`).
 */
import type { Shadow } from "../net/delta";
import type { LinkEnd } from "../net/link";
import type { ActionAnswer, ClientMessage, CommandsMessage, ServerMessage, WireEvent } from "../net/protocol";
import type { SimRead } from "../sim/context";
import type { SimState } from "../sim/state";

/** A client as the filter sees it: whose eyes it has. */
export interface SeatView {
  /** The server's number for it. */
  readonly id: number;
  /** The soldier its player is now (-1: none — it watches); it follows the player through a take-over (`control`). */
  readonly soldier: number;
  /** It runs the match (single player's client, a host): its actions are taken, its commands may drive any soldier, the clock is its to set. */
  readonly operator: boolean;
  // appended (M8a: joining a server elsewhere)
  /**
   * Its player is not in the match yet (the ready step: it is still loading its map and its programs): it is sent what
   * anyone may know of the match, once, and nothing more until it says it is ready. Absent: it has its seat.
   */
  readonly waiting?: boolean;
  /** Its player's name, where it gave one (a server's door asks: server/door.ts). */
  readonly name?: string;
}

/** What a client is sent of a match: the state it may have, and the events it may hear, in order. */
export interface ClientShare {
  /** A state, or a cut of one: never written to by whoever is handed it (the whole is the sim's own). */
  readonly state: Readonly<SimState>;
  readonly events: readonly WireEvent[];
}

/**
 * What of the whole a client may be sent (see the header). `whole.state` is the sim's own state: read it, never write
 * it — a cut is a copy (`projectState`); `sim` answers what the cut needs (who sees whom).
 */
export type ShareFilter = (seat: SeatView, whole: ClientShare, sim: SimRead) => ClientShare;

/** Everything: the whole state and every event. */
export const SHARE_ALL: ShareFilter = (_seat, whole) => whole;

/** What a seat is made with. */
export interface SeatInit {
  /** The soldier the client's player is (default -1: it watches). */
  readonly soldier?: number;
  /** It runs the match (default false). */
  readonly operator?: boolean;
  /** Its player comes into the match only once it says it is ready (`SeatView.waiting`; default false: it is in it now). */
  readonly waiting?: boolean;
  /** Its player's name. */
  readonly name?: string;
}

/** The server's own record of a client. */
export class Seat implements SeatView {
  soldier: number;
  readonly operator: boolean;
  waiting: boolean;
  readonly name: string;
  /** The soldier it was last told it is (its hello, a state's `you`): another now is said with its next state. */
  told: number;
  /** The state as the client last had it (net/delta.ts: what the next patch is made against); null: it is sent whole next. */
  shadow: Shadow | null = null;
  /** Its commands that no tick has taken yet, oldest first. */
  readonly commands: CommandsMessage[] = [];
  /** The client's tick of the last commands a tick took (-1: none yet), and of the last it sent. */
  ack = -1;
  newest = -1;
  /** Answers to its actions, not sent yet. */
  answers: ActionAnswer[] = [];
  /** The pace it was last told. */
  scale = Number.NaN;
  /** Messages sent to it (each is numbered). */
  sent = 0;

  constructor(
    readonly id: number,
    readonly end: LinkEnd<ServerMessage, ClientMessage>,
    init: SeatInit,
  ) {
    this.soldier = init.soldier ?? -1;
    this.operator = init.operator === true;
    this.waiting = init.waiting === true;
    this.name = init.name ?? "";
    this.told = this.soldier;
  }
}
