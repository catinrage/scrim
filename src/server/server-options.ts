/**
 * What a match's server is made with (server/match-server.ts `MatchServer`): what each client is sent and how, what
 * happens as one comes in or leaves, a replay recorded or played, the host's clock, lag compensation.
 */
import type { ConsoleRequest, ServerInfo, SidesInfo } from "../net/protocol";
import type { TapeLimits } from "../replay/recorder";
import type { Tape } from "../replay/tape";
import type { TapeEnd } from "./match-tapes";
import type { Replay, ReplayRecipe } from "../sim/replay";
import type { Sim } from "../sim/sim";
import type { SeatView, ShareFilter } from "./seat";

export interface ServerOptions {
  /** What each client is sent of the whole (server/seat.ts); default: everything. */
  readonly filter?: ShareFilter;
  /**
   * A client has left (its link closed, or the match ended): whoever keeps something for each client — a filter's
   * memory of what its player knows — lets it go. Called between two ticks: it may take the client's soldier out of
   * the match by actions on `sim` (not once the match has ended: `ended`).
   */
  readonly left?: (seat: SeatView, sim: Sim) => void;
  // appended (M8a: joining a server elsewhere)
  /**
   * A client that waited says it is ready (`SeatInit.waiting`): put its player in the match — by actions on `sim`,
   * between two ticks — and answer the soldier it is from now on (-1: none). Absent: a ready client keeps the soldier
   * its seat was made with. `side`: the side it asked for (net/protocol.ts `ReadyMessage.side`, as it came: a
   * client's own word); one that is not given is answered `{ refused }` — why, in words its player can read — with
   * nothing done: the client waits on, and is told.
   */
  readonly seated?: (seat: SeatView, sim: Sim, side?: unknown) => number | { readonly refused: string };
  /** What the server says of itself in its hello (a server elsewhere: its name, its map's hash, its players). */
  readonly info?: () => ServerInfo;
  /** How a state travels after the first: a patch against the last one sent (the default), or whole every time. */
  readonly states?: "delta" | "full";
  // appended (M9: the team pick)
  /**
   * How the match's sides stand (net/protocol.ts `SidesInfo`): what a client that waits is told in its hello, and
   * again whenever it has changed since. Absent: nothing is said of them.
   */
  readonly sides?: (sim: Sim) => SidesInfo;
  // appended (M8a: the wire)
  /**
   * What a client is sent is the state as a client may know it (sim/known.ts): the server's own fields — a bot's
   * mind, the dice — are not walked and not sent, whatever the filter handed over, and are at rest in the client's
   * copy (net/state-plan.ts). Default: the share as it is, to the last field (tests and tools that hold a replica
   * against the server's own state).
   */
  readonly known?: boolean;
  /**
   * Fields that declare a precision (sim/field-precision.ts) travel at it — another's body, a thing in the world —
   * while a client's own soldier stays to the bit. For a server elsewhere: it is what brings a client's share under
   * its budget. Default: everything to the bit.
   */
  readonly precise?: boolean;
  /** Record the match as it is stepped (sim/replay.ts): the recipe it was made from, its map by id. `replay()` gives the replay so far. */
  readonly record?: ReplayRecipe;
  /** Play this replay: every tick takes its recorded inputs, and no client commands or acts. */
  readonly playback?: Replay;
  // appended (replays kept and watched: src/replay/, sim/replay-seek.ts)
  /** How much the tape of a recorded match holds before it is full (default `TAPE_LIMITS`: an hour). */
  readonly tapeLimits?: TapeLimits;
  /**
   * A clock, ms, for a jump in a replay (`MatchServer.seek`): each `advance` runs it for a few milliseconds and no
   * longer, so a page that hosts it keeps its frames. Absent: a fixed number of steps a call (a test's, the same
   * every run).
   */
  readonly seekClock?: () => number;
  /**
   * Real time, ms, for a host that has a clock (a server process: `performance.now`). The server never steps by it —
   * `advance` is told the time that passed — but with it a command that arrives between two calls of `advance` is
   * known to have arrived then, not at the last call (`time`: what a client steers its clock by). And with it every
   * client's round trip is measured and told (server/latency.ts: the scoreboard's PING).
   */
  readonly now?: () => number;
  // appended (M8b: states as datagrams)
  /**
   * What a state sent as a datagram is made against (server/sending.ts): `"expected"` (the default) — a state the
   * client is expected to hold by now, no further back than its link's losses ask for, and what it said it holds
   * when it says it is waiting; `"acknowledged"` — always the newest state it said it holds: nothing ever waits, and
   * every change is said again until the client's word of it is back (a round trip's worth of states).
   */
  readonly bases?: "expected" | "acknowledged";
  /**
   * The host's dice: a number nobody outside can foresee, 0 .. 2³² − 1 — for what a client must not work out
   * beforehand (the key of an echo: server/latency.ts; the match's spread key, drawn as a recipe's match is made:
   * sim/random.ts `spreadJitter`). A server process hands in the system's; absent: numbers a client could work out (a
   * test, a match in its player's own page: nothing rides on them there), and no spread key.
   */
  readonly random?: () => number;
  /**
   * Lag compensation (sim/rewind.ts): a player's round or blade is judged against the others as its picture showed
   * them — its commands are given to the sim with how old that picture was, from what its client says it saw
   * (`CommandsMessage.seen`); the sim holds that to its cap. Default: on. False: every shot is judged at the present.
   */
  readonly compensate?: boolean;
  // appended (M9: the server's console — server/admin/)
  /**
   * A client sent a line for the server's console (net/protocol.ts `ConsoleRequest`; its shape checked, nothing more:
   * whoever hosts the console judges who may run what). Heard between two ticks, inside the match's own turn: it is
   * run once that is over (a line may restart the match, or close it). Absent: a line is dropped.
   */
  readonly console?: (seat: SeatView, request: ConsoleRequest) => void;
  /** The server's cheats are on (`sv.cheats`): a guest may use the sandbox's tools too, where the mode has them (server/acting.ts). Absent: never. */
  readonly cheats?: () => boolean;
  // appended (M8b: hardening — server/policy.ts)
  /**
   * Its operator is the debug harness of the page that steps it (client/listen.ts, in a dev or check build alone:
   * src/core/debug-gate.ts): it may ask for anything — a debug operation, the tools in a mode that has none. Absent: the
   * operator is held to the mode's tools and rules as everyone is, and nobody's debug operation is taken.
   */
  readonly harness?: boolean;
  // appended (docs/plan D23: a tape a match — src/server/match-tapes.ts)
  /**
   * A tape a match (with `record`): as a match begins — by its mode's word, by a restart — or the tape is full, the
   * tape so far ends and is handed here (`why`), and the next begins at the sim as it stands (between two ticks). Absent:
   * one tape for the server's life, which stops when it is full.
   */
  readonly tapeEnds?: (tape: Tape, why: TapeEnd) => void;
}
