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
 * - `watch` (reliable): how its player, down, asks to watch — whom it
 *   follows, or its free camera (sim/perception/watch.ts). Said when that
 *   changes; the server judges it by the match's rule and sends that view.
 * - `team` (reliable), from a client that has its seat: its player's team
 *   menu (CS's `jointeam` and `spectate`) — to watch, or to play for a side
 *   (below: "Watching").
 *
 * **Server → client**, on the reliable lane, numbered per client from 1
 * (`n`: a client that is handed one out of turn knows its link is broken) —
 * but a state that travels as a datagram (below):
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
 * **States as datagrams** (M8b). On a link whose unreliable lane is one of
 * its own (net/link.ts `datagrams`) a state travels there, and one lost or
 * late holds nothing up:
 *
 * - every state a client is sent has its number (`count`), and a client's
 *   commands say the newest it holds (`have`). The server makes each state's
 *   patch against a state the client holds (`from`: net/delta-since.ts) — the
 *   one it said, or a later one it is expected to have by now, a few states
 *   back for as long as its link loses (server/sending.ts) — so a client may
 *   take it whatever it holds since; one it cannot take yet — its base is
 *   still on its way, or was lost — waits (net/chain.ts), the client says so
 *   (`waits`, and `lost`: how many states never came), and the next state is
 *   made against what it does hold; an older one than it holds is dropped;
 * - a state's events travel with the states that follow too, until the
 *   client says it has heard them (`heard`; each a few times, then again
 *   only when one is known to be lost): every event has its number among
 *   those the client is sent (`said`: the first of a state's), and a client
 *   hears each once, in order;
 * - what must arrive goes on the reliable lane as before — the hello, a
 *   whole state, a state with an action's answer or with who the client is,
 *   one a client has fallen too far behind for — and every state after it
 *   stands to it: nothing overtakes it.
 *
 * On a link with one stream nothing of this is said: each state is the one
 * after the last, against the one before, and both ends count for themselves.
 *
 * **The team pick** (M9) is part of the ready step: the server's hello to a
 * client that waits says how the sides stand (`sides`: the people and the
 * bots on each, and the room it has), and `ready` may name the side to play
 * for — none named, the server chooses (server/seating.ts: the side with
 * fewer people, then fewer bodies). A side that is full, or a pick in a match
 * with no sides, is refused in words the player can read: the client waits
 * on, and says `ready` again.
 *
 * **The server's console** (M9: server/admin/). A client may send its
 * server a line of the console (`console`): the server runs it as that
 * client may — its operator anything, a guest `status` and `help` — or,
 * with an `rcon` word, as whoever knows the server's admin token (judged
 * there, a few tries a minute) — and answers with the lines it printed
 * (`console`, under the line's `seq`). The server speaks to everyone in
 * `say` (its console's `say`, and what it does to the match: a restart
 * coming, a pause), and says what it says of itself again when that
 * changes (`server`: its name, its cheats). A hello may carry the server's
 * password (`JoinMessage.password`): a server that has one refuses a client
 * without it, as it refuses an address its operator banned.
 *
 * **Replays fetched from the server** (docs/plan D23): a server that records
 * its matches says so (`ServerInfo.replays`), and a client asks for one by a
 * line of its console (`replay_get`: server/admin/runs-replays.ts). The file
 * comes back as `tape` messages on the reliable lane, a piece at a time
 * (`TAPE_PIECE` bytes at most, as base64), as fast as the server lets it
 * (src/server/tape-send.ts: a client's share and everyone's, between two
 * ticks, never holding one up) — or one message that says why it does not
 * come (`refused`).
 *
 * **A seat outlives its link** (M8b: server/holding.ts). Where the server
 * holds seats, its hello gives the client a word (`resume`) and says how long
 * its seat is kept once its link drops (`hold`, s). A client that comes back
 * says its `hello` with that word: refused (`resume`: its place was not kept)
 * or let back into its seat — the server's `hello` follows as to anyone, the
 * match whole as its player may know it, who it is, `resumed`, and its word
 * again. A word names one seat of one match, and is never written to a log.
 *
 * **Watching** (D23). A `ready` may ask to watch instead of to play
 * (`watch`), with the side to watch with where the mode's watchers know what
 * a side knows (sim/teams/modes.ts `watchers`: the client has the mode too).
 * One who comes late into a mode whose late joiners watch is put there too,
 * with the side it will play for, and plays when the mode lets it in. A
 * watcher has no soldier (`you` −1) and is told that it watches, and with
 * which side (`watch`: the hello's, or a state's beside `you`). One with no
 * side is a spectator — where the match allows them (`rules.allowSpectators`:
 * CS's mp_allowspectators) — and is sent the whole match, in every mode.
 *
 * **The team menu** (CS's; server/team-change.ts). A client that has its
 * seat may ask to be elsewhere (`team`): to watch, or to play for a side —
 * none named, the server's choice. The server judges it as it judges a
 * `ready`: refused, it says why in a `sides` message (`refused`, with how the
 * sides stand) and nothing changes; taken, the player leaves its place as a
 * leaver does (its mode's `gone`: a bot keeps it, or it goes — on another
 * side its soldier falls first, nobody's kill) and the next state says who
 * it is now (`you`, `watch`): a soldier, or one who watches — with a side
 * when its mode holds a newcomer back until it lets it in.
 *
 * **Chat** (CS's; server/chat.ts). A client says a line to everyone, or to
 * its side (`chat`, `team`): the server cleans it (no control characters, at
 * most `CHAT_TEXT_MOST` characters), holds it to the client's budget and
 * relays it (`chat`) to whoever may hear it by the match's rule
 * (`rules.deadTalk`: CS's sv_deadtalk) — with who said it, its side, and
 * whether it was dead, a spectator, or said to a side. The server's console
 * speaks there too (its `say`: `from` "console"), and tells a client alone
 * what became of a line it sent (`from` "notice"). Real time, beside the
 * match: never the sim's, never in a state, a replay or a hash.
 */
import type { ClientIntegrityClaim } from "../core/integrity";
import type { ActionResult, SimAction } from "../sim/actions";
import type { Command } from "../sim/command";
import type { SimEventMap, SimEventType } from "../sim/events";
import type { SimSnapshot } from "../sim/snapshot";
import type { StatePatch } from "./delta";

/**
 * Raised when a message's shape changes, or what a patch means. (2: ticks counted by the server, commands for a tick
 * and repeated, how they arrive. 3: joining a server elsewhere — a client's `hello`, `ready`, `you`. 4: the team
 * pick — a `ready` names a side, `sides`. 5: every player's round trip — `echo`, `echoed`, `latency`. 6: a patch says
 * which of its fields rest, and several ticks are stepped one by one — net/delta.ts. 7: states as datagrams — a
 * state's `count`, `from` and `said`; a command's `have`, `heard`, `lost` and `waits`. 8: the dead's `watch`. 9: the
 * server's console — `console` both ways, `say`, `server`; a hello's `password`. 10: late commands are run, not
 * dropped — a state's `pending`. 11: replays fetched from the server — `tape`, and what a server says of itself:
 * `replays`. 12: a seat that outlives its link — a hello's `resume`, `hold` and `resumed`, a client's `resume` — and
 * watchers: a `ready` that watches, `watch`. 13: the team menu — a seated client's `team`, a refusal's `sides` to it
 * — and a spectator with no side sent the whole match in every mode. 14: chat — `chat` both ways.
 * 15: hash-addressed map downloads advertised in the server's hello.
 * 16: compressed `.scrimpack` custom game addon bundles advertised in `ServerInfo.pack`.
 * 17: end-of-match map & mode vote — `voteStart`, `voteCast`, `voteState`.
 * 18: client install integrity claim in `JoinMessage.integrity` and `"integrity"` refusal for `sv.pure`.)
 */
export const PROTOCOL = 18;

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
  // appended (M8b: states as datagrams)
  /**
   * The newest state the client holds (`StateMessage.count`: taken, if not shown yet — not the instant `seen`, which
   * is what its picture shows): what the server makes its next states against. Absent: it says nothing of it (its
   * states come on the reliable lane).
   */
  readonly have?: number;
  /** The events it has taken so far (`StateMessage.said`: the number of the next it waits for). */
  readonly heard?: number;
  /** The states it never took, so far — lost, or late (net/chain.ts): how its link has been losing. */
  readonly lost?: number;
  /** A state waits that it cannot take (the one it stands to never came): the server makes the next against what the client holds. */
  readonly waits?: true;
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
  // appended (M8b: watching — see the header)
  /** Its player asks to watch, not to play (`side`: the side to watch with, where the mode's watchers know a side's alone). */
  readonly watch?: true;
}

/** The answer to the server's `echo` (see the header): the key it brought, sent back at once. */
export interface EchoedMessage {
  readonly t: "echoed";
  readonly key: number;
}

// appended (spectating: sim/perception/watch.ts)
/** How the client's player, down, asks to watch (see the header): soldier `follow` (-1: nobody named), or its free camera. */
export interface WatchMessage {
  readonly t: "watch";
  readonly follow: number;
  readonly free: boolean;
}

// appended (the team menu — see the header)
/**
 * A client that has its seat asks for its player to be elsewhere in the match (see the header: "The team menu"): to
 * watch (`watch`: a spectator — or, where the mode's watchers know a side's alone, with side `side`), or to play for
 * side `side` (absent: the server's choice).
 */
export interface TeamMessage {
  readonly t: "team";
  readonly side?: number;
  readonly watch?: true;
}


// appended (M9: the server's console — see the header)
/**
 * A line for the server's console, as it was typed (see the header): run as this client may, or — `rcon`, the word it
 * was given — as the server's operator, when that is its admin token. Its output comes back under `seq`.
 */
export interface ConsoleRequest {
  readonly t: "console";
  /** The client's number for it: the answer's. */
  readonly seq: number;
  readonly line: string;
  readonly rcon?: string;
}

/** The longest line a console request carries (characters): more is no line of the console. */
export const CONSOLE_LINE_MOST = 512;

// appended (chat — see the header)
/** A line of chat, as it was typed: to everyone, or (`team`) to the player's side alone. */
export interface ChatRequest {
  readonly t: "chat";
  readonly text: string;
  readonly team?: true;
}

/** The most characters a line of chat keeps (CS's 127, near enough): the rest is cut off. */
export const CHAT_TEXT_MOST = 128;

// appended (Zero-VPS Networking: end-of-match map & mode vote — server/map-vote.ts)
/** Most candidates offered in one end-of-match map/mode vote. */
export const VOTE_CANDIDATES_MAX = 4;

/** Client → server: cast or change vote for candidate `choice` in vote round `id`. */
export interface VoteCastMessage {
  readonly t: "voteCast";
  readonly id: number;
  readonly choice: number;
}

export type ClientMessage = CommandsMessage | ActionMessage | ClockRequest | ReadyMessage | EchoedMessage | WatchMessage | ConsoleRequest | TeamMessage | ChatRequest | VoteCastMessage;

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
  // appended (M9: the server's console — `sv.password`)
  /** The server's password, on a server that has one (its operator's `sv.password`): without it a client is refused. */
  readonly password?: string;
  // appended (M8b: a seat that outlives its link — see the header)
  /** The word the server's hello gave it (`HelloMessage.resume`): it asks for the seat it had, not for a new one. */
  readonly resume?: string;
  // appended (client install integrity check — `sv.pure`)
  /** Verified desktop install claim (verified flag + bundle SHA-256) checked when `sv.pure` is enabled. */
  readonly integrity?: ClientIntegrityClaim;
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
  | "closing"
  // appended (M9: the server's console)
  /** The server has a password, and the client gave none, or another (`sv.password`). */
  | "password"
  /** Its address is banned from the server (`ban`). */
  | "banned"
  /** Its address sent too many wrong words (a token, a password) of late: refused a while. */
  | "locked"
  // appended (M8b: a seat that outlives its link)
  /** The seat it asks for again was not kept: its time ran out, the match started again, or the word is nobody's. */
  | "resume"
  // appended (client install integrity check — `sv.pure`)
  /** Server enforces `sv.pure` and client files are unverified or do not match the expected build hash. */
  | "integrity";

/** A server's door would not let the client in: why, in words the player can read. The link closes after it. */
export interface RefusedMessage {
  readonly t: "refused";
  readonly reason: RefusalReason;
  readonly message: string;
}

/** Compressed client-safe addon package advertised by a server running a Custom Game package. */
export interface ServerPackInfo {
  readonly id: string;
  readonly title: string;
  readonly version: string;
  /** Lowercase 64-char SHA-256 hex digest of the compressed `.scrimpack` served at `/packs/<hash>.scrimpack`. */
  readonly hash: string;
  /** Compressed byte length of the `.scrimpack` archive. */
  readonly size: number;
}

/** What a server says of itself as it lets a client in. */
export interface ServerInfo {
  /** Its name, as its operator gave it. */
  readonly name: string;
  /** Its map's hash (sim/hash.ts `hashValue` of the map's definition): a client whose own copy differs holds another version of it. */
  readonly mapHash: number;
  /** The exact map definition is served as JSON at /maps/<mapHash in hexadecimal>.json on this server's HTTP(S) origin. */
  readonly mapDownload?: boolean;
  /** Players in it now, and at most. */
  readonly players: number;
  readonly maxPlayers: number;
  // appended (M9: the server's console — `sv.cheats`)
  /** The sandbox's tools are everyone's, where the match's mode has them (`sv.cheats`); absent: only its operator's. */
  readonly cheats?: boolean;
  // appended (replays fetched from the server — see the header)
  /** It records its matches: a player may fetch the one it plays (`replay_get`). Absent: it keeps no replays. */
  readonly replays?: boolean;
  // appended (Dota-style Custom Game addon packages — `/packs/<hash>.scrimpack`)
  /** Compressed client-safe `.scrimpack` bundle served on this server's HTTP(S) origin; absent for non-addon matches. */
  readonly pack?: ServerPackInfo;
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
  // appended (M8b: a seat that outlives its link, watchers — see the header)
  /** The word to come back with should the link drop (absent: the server holds no seat for this client — a link that drops is gone). */
  readonly resume?: string;
  /** How long the seat is kept for a client whose link dropped (s): as long as it is worth trying again. */
  readonly hold?: number;
  /** The client has the seat it had: this is its match again, whole, after a link that dropped. */
  readonly resumed?: true;
  /** It watches (`you` −1), with this side (-1: none — it may know what anyone who watches may). Absent: it does not. */
  readonly watch?: number;
}

/** The match after a tick, or after something else changed it (see the header). */
export interface StateMessage {
  readonly t: "state";
  /** Its number among the messages of the reliable lane; 0: it travelled as a datagram, and has none. */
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
  // appended (M8b: states as datagrams — see the header)
  /** Its number among the states the client is sent (the hello's is 0). Absent: the one after the last. */
  readonly count?: number;
  /** The state its patch is against: the client may hold that one, or any since. Absent: the one before it. */
  readonly from?: number;
  /** The events the client was sent before the first of `events`: that one's number. Absent: they follow the last state's. */
  readonly said?: number;
  // appended (late commands are run, not dropped: server/command-buffer.ts)
  /**
   * How many of the ticks up to this state's the client's commands have not run for yet: its soldier waits for them,
   * and they are run as they come (its own prediction replays them from there: client/net/prediction.ts). Absent: 0.
   */
  readonly pending?: number;
  // appended (M8b: watchers — see the header)
  /** With `you`: the client watches from now on (`you` −1), with this side (-1: none). Absent: it plays, or nothing changed. */
  readonly watch?: number;
}

/** The match's pace changed. */
export interface ClockMessage {
  readonly t: "clock";
  readonly n: number;
  readonly scale: number;
}

/**
 * How the sides stand now, to a client that waits: sent when that changed since it was last told, and — with
 * `refused` — when the side it asked for was not given (why, in words its player can read): it waits on. To a client
 * that has its seat, with `refused` alone: what its team menu asked was not done (see the header).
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

// appended (M9: the server's console — see the header)
/** One line of a console's output: what it is (how a console prints it), its text, and — a row — the name before it. */
export interface ConsoleLine {
  readonly kind: "say" | "row" | "head" | "warn" | "error";
  readonly text: string;
  readonly name?: string;
}

/** What the server's console answered a client's line (`ConsoleRequest.seq`): the lines it printed, in order. */
export interface ConsoleMessage {
  readonly t: "console";
  readonly n: number;
  readonly seq: number;
  readonly lines: readonly ConsoleLine[];
}

/** The server speaks to everyone: its console's `say`, or what it does to the match (a restart coming, a pause) — a line of the HUD's feed. */
export interface SayMessage {
  readonly t: "say";
  readonly n: number;
  readonly text: string;
}

/** What the server says of itself has changed (its name, its cheats): this, from now on. */
export interface InfoMessage {
  readonly t: "server";
  readonly n: number;
  readonly server: ServerInfo;
}

// appended (replays fetched from the server — see the header)
/** The most bytes of a replay file one `tape` message carries (before base64). */
export const TAPE_PIECE = 8 * 1024;

/**
 * A piece of a replay file the client asked for (see the header): transfer `id` (the server's own number for it, for
 * this client) of the file `name` — a name a store makes (src/replay/header.ts `isTapeName`) — `size` bytes in all;
 * this piece begins at byte `at` and is `data` (base64). The pieces come in order, and the last ends at `size`. With
 * `refused`, there is nothing to send: why, in words the player can read.
 */
export interface TapeMessage {
  readonly t: "tape";
  readonly n: number;
  readonly id: number;
  readonly name: string;
  readonly size: number;
  readonly at: number;
  readonly data: string;
  readonly refused?: string;
}

// appended (chat — see the header)
/**
 * A line of chat (see the header): a player's — its `name`, its `side` (a team in play, the colour its name is
 * printed in; -1: none), whether it said it to its side (`team`), was dead (`dead`) or a spectator (`spec`) as it said
 * it —, the server's console's (`say`), or a word to this client alone of a line it sent (`notice`: too many at once).
 */
export interface ChatMessage {
  readonly t: "chat";
  readonly n: number;
  readonly from: "player" | "console" | "notice";
  readonly name: string;
  readonly side: number;
  readonly text: string;
  readonly team?: true;
  readonly dead?: true;
  readonly spec?: true;
}

// appended (Zero-VPS Networking: end-of-match map & mode vote — server/map-vote.ts)
/** One map/mode option in an end-of-match vote. */
export interface VoteCandidate {
  readonly id: number;
  readonly map: string;
  readonly mapName: string;
  readonly mode: string;
  readonly modeName: string;
  /** True when this option replays the map & mode just played. */
  readonly replay?: true;
}

/** Server → client: end-of-match map & mode vote opened (public to active seats). */
export interface VoteStartMessage {
  readonly t: "voteStart";
  readonly n: number;
  readonly id: number;
  readonly seconds: number;
  readonly candidates: readonly VoteCandidate[];
}

/** Server → client: live vote tallies, countdown, per-client own pick, and winner once finalized (owner-filtered). */
export interface VoteStateMessage {
  readonly t: "voteState";
  readonly n: number;
  readonly id: number;
  readonly tallies: readonly number[];
  readonly left: number;
  /** This client's own current choice (-1 if not yet voted). */
  readonly yours: number;
  /** Total eligible connected human voters. */
  readonly voters: number;
  /** Winning candidate index once finalized; absent while vote is open. */
  readonly winner?: number;
}

export type ServerMessage = HelloMessage | StateMessage | ClockMessage | SidesMessage | EchoMessage | LatencyMessage | ConsoleMessage | SayMessage | InfoMessage | TapeMessage | ChatMessage | VoteStartMessage | VoteStateMessage;

/** Per-client delivery classification for server protocol messages (public broadcast vs owner-specific projection). */
export type MessageFilterClass = "public" | "owner";

export const SERVER_MESSAGE_CLASS: Readonly<Record<ServerMessage["t"], MessageFilterClass>> = {
  hello: "owner",
  state: "owner",
  clock: "public",
  sides: "owner",
  echo: "owner",
  latency: "public",
  console: "owner",
  say: "public",
  server: "public",
  tape: "owner",
  chat: "owner",
  voteStart: "public",
  voteState: "owner",
};
