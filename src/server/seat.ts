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
import type { ActionAnswer, ClientMessage, ServerMessage, WireEvent } from "../net/protocol";
import type { SimWhole } from "../sim/context";
import { NO_ASK, type WatchAsk } from "../sim/perception/watch";
import type { SimState } from "../sim/state";
import { Budget } from "./budget";
import { CommandBuffer } from "./command-buffer";
import { Echoes } from "./latency";

/** A guest's sandbox tools under `sv.cheats`, a second and at once (server/acting.ts). */
export const GUEST_TOOLS_PER_SECOND = 2;
export const GUEST_TOOLS_BURST = 6;
/** What a guest may ask of the match — actions, and changes of how it watches —, a second and at once (server/acting.ts). */
export const GUEST_ASKS_PER_SECOND = 8;
export const GUEST_ASKS_BURST = 24;
/** Console lines a client may send the server, a second and at once. */
export const CONSOLE_PER_SECOND = 4;
export const CONSOLE_BURST = 8;
/** Lines of chat a client may send, a second and at once (CS's flood guard: a few in a breath, then one a second or so). */
export const CHAT_PER_SECOND = 1;
export const CHAT_BURST = 4;
/** Map-vote updates a client may send, a second and at once (anti-flood guard). */
export const VOTE_PER_SECOND = 4;
export const VOTE_BURST = 8;
/** Panorama custom UI events a client may send to server scripts (`!__ui`), a second and at once. */
export const UI_EVENTS_PER_SECOND = 15;
export const UI_EVENTS_BURST = 30;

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
  // appended (spectating: sim/perception/watch.ts)
  /** How its client last asked to watch while its player is down (`watch`: net/protocol.ts) — the filter judges it by the rule. */
  readonly watch?: Readonly<WatchAsk>;
  // appended (M8b: seats that outlive a link, watchers — server/people.ts)
  /** Its link is down and its seat is held for it (server/holding.ts): nothing is sent to it. Absent or false: it is linked. */
  readonly away?: boolean;
  /** While it is away: how long its seat is held yet (s of the host's real time). */
  readonly held?: number;
  /** It watches: no soldier (`soldier` −1), no commands — on the roster as a watcher. Absent or false: it plays, or waits. */
  readonly watcher?: boolean;
  /** The side a watcher watches with (a team in play; -1: none): what it may know where the mode's watchers know a side's alone. */
  readonly side?: number;
  /** It watches until its mode lets it play (a late joiner: `GameModeDef.late`). */
  readonly later?: boolean;
  /** Where its link comes from, as the host knows it (an address; "": nowhere named). */
  readonly from?: string;
}

/** A watcher's number on the roster (`SimState.watchers`): below every soldier's and below −1 ("nobody"), one for each client. */
export const watcherId = (client: number): number => -1 - client;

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
export type ShareFilter = (seat: SeatView, whole: ClientShare, sim: SimWhole) => ClientShare;

/** Everything: the whole state and every event. */
export const SHARE_ALL: ShareFilter = (_seat, whole) => whole;

/** An event a client was sent as a datagram: how often so far, and the state that last carried it. */
export interface SentEvent {
  readonly event: WireEvent;
  sends: number;
  last: number;
}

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
  // appended (M8b: seats that outlive a link, watchers)
  /** Where its link comes from (an address: seats are held for no more than a few of one — server/holding.ts). */
  readonly from?: string;
  /** It watches, with this side (-1: none): a seat taken up again as it was. Absent: it does not. */
  readonly watch?: number;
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
  /** The sim's tick of that state: what moves by itself has taken its steps in the client's copy for every tick since (net/delta-plan.ts). */
  tick = 0;
  /** The soldier that state was made for (net/delta-plan.ts `View`: a player's own soldier is kept to the bit). */
  viewed = -1;
  /** Its commands that wait for their ticks, and how they have been arriving (server/command-buffer.ts). */
  readonly commands = new CommandBuffer();
  /** The soldiers its last commands that ran named: a tick of its that brought none, or a wait, is theirs (server/command-buffer.ts `stepsTaken`). */
  readonly drives = new Set<number>();
  /** Answers to its actions, not sent yet. */
  answers: ActionAnswer[] = [];
  /** The pace it was last told. */
  scale = Number.NaN;
  /** Messages sent to it on the reliable lane (each is numbered). */
  sent = 0;
  /** States sent to it (each has its number: net/protocol.ts `StateMessage.count`; its hello's is 0). */
  states = 0;
  /** The newest of them it said it holds (`CommandsMessage.have`), and the newest sent on the reliable lane: it holds that before anything sent after it. */
  have = 0;
  sure = 0;
  /** Its own count of the states is the server's: every one so far went on the reliable lane, or the last one said its number. */
  counted = true;
  /**
   * How its link has been losing its states (server/sending.ts): the states it said never came (`lost`) and the share
   * of late that is (`loss`, of the `accounted` states it has told of); whether one waits there that it cannot take
   * (`stuck`); how many states back a patch is made against so that one lost holds nothing up (`spare`), and the state
   * after which that may be one fewer (`calm`).
   */
  lost = 0;
  loss = 0;
  accounted = 0;
  stuck = false;
  spare = 0;
  calm = 0;
  /** Events it has been sent (each has its number), and those it said it has heard. */
  said = 0;
  heard = 0;
  /** The events sent as datagrams and not known to have arrived, the oldest first: the last of them is number `said` − 1 (server/sending.ts). */
  readonly unheard: SentEvent[] = [];
  /** While it waits: how the sides stood as it was last told (net/protocol.ts `SidesInfo`, as JSON); null: it was told nothing of them. */
  sides: string | null = null;
  /** Its round trips, as the server measures them, and what it was told of everyone's (server/latency.ts). */
  readonly echoes = new Echoes();
  /** Its link is down and its seat is held for it: nothing is sent to it, and its row says so. */
  away = false;
  /** How its client last asked to watch while its player is down (nothing asked yet: the first it may follow). */
  watch: Readonly<WatchAsk> = NO_ASK;
  /** What a guest may ask of the match at all (server/acting.ts GUEST_ASKS): past it, an action is refused unseen. */
  readonly asks = new Budget(GUEST_ASKS_PER_SECOND, GUEST_ASKS_BURST);
  /** It is owed its answers at once: actions of its were refused, and nothing changed for a state to carry them. */
  owed = false;
  /** What a guest may ask of the sandbox's tools under `sv.cheats` (server/acting.ts GUEST_TOOLS). */
  readonly tools = new Budget(GUEST_TOOLS_PER_SECOND, GUEST_TOOLS_BURST);
  /** What it may send the server's console (server/admin/remote.ts): its lines past it are dropped, said once. */
  readonly lines = new Budget(CONSOLE_PER_SECOND, CONSOLE_BURST);
  /** Lines of its were dropped, and it was told so (it is told again only after one has passed). */
  linesDropped = false;
  /** What it may say in chat (server/chat.ts): its lines past it are dropped, and it is told so once. */
  readonly chat = new Budget(CHAT_PER_SECOND, CHAT_BURST);
  /** Map-vote cast/change budget (server/map-vote.ts). */
  readonly votes = new Budget(VOTE_PER_SECOND, VOTE_BURST);
  /** Custom UI client -> server event budget (`!__ui`, server/chat.ts). */
  readonly uiEvents = new Budget(UI_EVENTS_PER_SECOND, UI_EVENTS_BURST);
  /** Lines of its chat were dropped, and it was told so (it is told again only after one has passed). */
  chatDropped = false;
  /** While it is away: how long its seat is held yet (s of the host's real time). */
  held = 0;
  readonly from: string;
  /** It watches, with side `side` (see `SeatView`). */
  watcher: boolean;
  side: number;
  /**
   * It watches until its mode lets it in (a late joiner: `GameModeDef.late`): the side it asked to play for, as it said
   * it (`undefined`: none asked for). Null: it is not waiting to play.
   */
  waitsToPlay: { readonly side: unknown } | null = null;
  /** What a watcher sent that a watcher may not (it is not taken: tests, a host's log). */
  refused = 0;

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
    this.from = init.from ?? "";
    this.watcher = init.watch !== undefined;
    this.side = init.watch ?? -1;
  }

  /** It watches until its mode lets it play (`SeatView.later`). */
  get later(): boolean {
    return this.waitsToPlay !== null;
  }

  /** Whose state it is sent (net/delta-plan.ts `View`). */
  get you(): number {
    return this.soldier;
  }

  /**
   * Its client counts its states and their events from the start again (a hello does that: whoever gives a seat a new
   * link, and a new hello, calls this): it is sent the state whole next, and nothing of what was sent before waits.
   */
  renumber(): void {
    this.shadow = null;
    this.states = this.have = this.sure = 0;
    this.counted = true;
    this.said = this.heard = 0;
    this.unheard.length = 0;
    this.lost = this.accounted = 0;
    this.stuck = false;
  }
}
