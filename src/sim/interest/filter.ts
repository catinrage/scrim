/**
 * A match's interest filter, as its server holds it (docs/plan principle 6; M7): every player's view and what that
 * player knows of the world it cannot see, kept from one tick to the next behind one question — `share`: what is
 * this player sent now? A server asks it for each of its clients after every tick (and after anything else that
 * changed the match), with the events since it last asked:
 *
 *   const interest = new Interest(sim);                              // as the match opens
 *   const { state, events } = interest.share(client, soldier, tickEvents);
 *
 * `client` is the server's own number for the client (its knowledge is kept under it); `soldier` the soldier its
 * player is now — it may change (a take-over), and -1 is one who watches; `ask`, how its client last asked to watch
 * while its player is down (sim/perception/watch.ts: judged by the match's rule, never taken on trust); `side`, the
 * side one who watches watches with.
 *
 * **One who watches** — no soldier — is sent what its mode lets a watcher know (sim/teams/modes.ts `watchers`):
 * everything, or what the side it watches with knows (as that side's dead watch, never its rivals:
 * sim/perception/player.ts `sideWatchView` — and never an owner's own fields of anybody). One with no side is a
 * spectator (CS's spectator team, where the match allows them: server/team-change.ts) and is sent everything, in
 * every mode — nobody's view; one whose side is no team of the match is sent what anyone may know, and no more (fail
 * closed). The first time a client is asked for, it knows the match as it opened and nothing since
 * (sim/interest/knowledge.ts); `forget` drops a client that has left.
 *
 * `interestFilter(sim)` is that question in the shape of a match server's send-side seam (server/seat.ts
 * `ShareFilter`: a seat and the whole in, the share out), with what the server calls when a client has left:
 *
 *   const filter = interestFilter();
 *   new MatchServer(recipe, { filter, left: filter.left });
 *
 * (The seam hands the filter the server's sim with every call: the `Interest` is made of it at the first — as the
 * match opens, before anything has happened in it — unless one is handed in.) A server may leave some seats their
 * whole (`exempt`: say, the one that runs the match in its own page, whose sandbox tools read everything):
 * `interestFilter(undefined, (seat) => seat.operator)`. Nobody is exempt unless it says so. A seat whose player is not
 * in the match yet (`waiting`: a client still loading) is sent what anyone may know of it, and no more
 * (sim/interest/lobby.ts): it is nobody's eyes, and no spectator.
 *
 * What a share holds is to be read, never written, and read now: what is everyone's is the sim's own state (the next
 * tick writes it), and what is cut for the player is the filter's — copies that every client sent the same shares
 * (sim/interest/pass.ts). Whoever keeps a share past the next one copies it (a server's shadow of what a seat was
 * sent, the snapshot a client loads).
 *
 * Not sim state: a filter writes nothing into the sim it reads.
 */
import type { SimWhole } from "../context";
import { newPlayerView, playerView, type PlayerView } from "../perception/player";
import { NO_ASK, type WatchAsk } from "../perception/watch";
import type { SimState } from "../state";
import { isTeam } from "../teams/teams";
import { NO_TEAM } from "../types";
import type { TickEvent } from "./events-for";
import { clientFrame } from "./frame";
import { copyKnowledge, createKnowledge, type Knowledge } from "./knowledge";
import { lobbyState } from "./lobby";
import { beginPass, newPass } from "./pass";

/** What a player is sent: the state it may have (everyone's public row in it), and what it may be told happened. */
export interface Share {
  readonly state: SimState;
  readonly events: TickEvent[];
}

interface Player {
  readonly knowledge: Knowledge;
  readonly view: PlayerView;
}

export class Interest {
  /** What a player who joins knows: the match as it opened (or as it opened again, after a restart). */
  private base: Knowledge;
  private readonly players = new Map<number, Player>();
  /** What is made once for every client of a pass (sim/interest/pass.ts), the tick it is of and the last client asked for in it. */
  private readonly pass = newPass();
  private tick = -1;
  private last = Number.POSITIVE_INFINITY;

  constructor(readonly ctx: SimWhole) {
    this.base = createKnowledge(ctx);
  }

  /**
   * What client `client`, whose player is soldier `soldier` (-1: it watches), is sent now; `events`: what happened
   * since it was last asked for.
   *
   * Ask for a moment's clients in the order of their numbers, with nothing written to the sim between two of them:
   * what does not depend on who looks is made once for them all (a pass). A new tick, a client asked for out of that
   * order — the first of the next round — or one that left begins a new pass.
   */
  share(client: number, soldier: number, events: readonly TickEvent[], ask: Readonly<WatchAsk> = NO_ASK, side: number = NO_TEAM): Share {
    const tick = this.ctx.state.tick;
    if (tick !== this.tick || client <= this.last) beginPass(this.pass);
    this.tick = tick;
    this.last = client;
    // A restart, or a round's world reset: whoever joins from now on knows the match as it opened again.
    if (events.some((e) => e.type === "reset" || e.type === "roundReset")) this.base = createKnowledge(this.ctx);
    let p = this.players.get(client);
    if (!p) {
      p = { knowledge: copyKnowledge(this.base), view: newPlayerView() };
      this.players.set(client, p);
    }
    const frame = clientFrame(this.ctx, playerView(this.ctx, soldier, p.view, ask, side), p.knowledge, events, this.pass);
    return { state: frame.state, events: frame.events };
  }

  /** What anyone may know of the match now, in it or not (sim/interest/lobby.ts): what a client is sent before its player is in it. */
  lobby(): SimState {
    return lobbyState(this.ctx, this.base);
  }

  /** Client `client` has left: what it knew is dropped. */
  forget(client: number): void {
    this.players.delete(client);
    // (Whoever is asked for next begins a new pass: the sim may have been written to meanwhile.)
    this.last = Number.POSITIVE_INFINITY;
  }

  /** What client `client` knows of the world it cannot see (undefined: it was never asked for). */
  knowledgeOf(client: number): Knowledge | undefined {
    return this.players.get(client)?.knowledge;
  }
}

/** A client as a server's seam hands it to its filter (server/seat.ts `SeatView`): the server's number for it, and the soldier its player is now. */
export interface SeatOf {
  readonly id: number;
  readonly soldier: number;
  /** Its player is not in the match yet: it is sent what anyone may know, and nothing a player's eyes would. Absent: it is in it (or watches it). */
  readonly waiting?: boolean;
  /** How its client last asked to watch while its player is down (sim/perception/watch.ts). Absent: nothing asked. */
  readonly watch?: Readonly<WatchAsk>;
  // appended (M8b: watchers — see the file's comment)
  /** It watches (no soldier): with side `side` (a team in play; -1: none). Absent or false: it plays. */
  readonly watcher?: boolean;
  readonly side?: number;
}

/** The whole a server's seam hands its filter: the sim's own state and the events since the seat was last sent anything. */
export interface WholeOf {
  readonly state?: Readonly<SimState>;
  readonly events: readonly TickEvent[];
}

/** A match's interest filter in the shape of a server's seam: the filter itself, what to call when a client has left, and the `Interest` behind both. */
export interface InterestFilter<S extends SeatOf = SeatOf> {
  (seat: S, whole: WholeOf, sim?: SimWhole): Share;
  /** Client `seat` has left (a server's `left`): what it knew is dropped. */
  readonly left: (seat: SeatOf) => void;
  /** The `Interest` behind it (null until the first share is asked for, when no sim was handed in). */
  readonly interest: Interest | null;
}

/**
 * A match's interest filter as a match server's send-side seam takes one (server/seat.ts `ShareFilter`): given a seat
 * and the events since it was last sent anything, what that client may have. One a match — `ctx`'s, or the sim the
 * seam hands it at its first call (see the file's comment for how a server is made with it). `exempt`: the seats that
 * are sent the whole as it is (none by default).
 */
export function interestFilter<S extends SeatOf = SeatOf>(ctx?: SimWhole, exempt?: (seat: S) => boolean): InterestFilter<S> {
  let interest: Interest | null = ctx ? new Interest(ctx) : null;
  const filter = (seat: S, whole: WholeOf, sim?: SimWhole): Share => {
    const from = interest ? null : (sim ?? null);
    if (!interest) {
      if (!from) throw new Error("interestFilter: no sim to filter — hand one in, or call it as a server's seam does (seat, whole, sim)");
      interest = new Interest(from);
    }
    // Not in the match yet: nobody's eyes, whoever it is.
    if (seat.waiting) return { state: interest.lobby(), events: [] };
    if (exempt?.(seat)) {
      const state = whole.state ?? sim?.state ?? ctx?.state;
      if (!state) throw new Error("interestFilter: an exempt seat is sent the whole, and none was handed in");
      return { state: state as SimState, events: whole.events as TickEvent[] };
    }
    // One who watches with a side that is no team of the match: nobody's eyes, and no spectator (fail closed). With no
    // side at all it is a spectator, sent everything (see the file's comment).
    const side = seat.watcher === true ? (seat.side ?? NO_TEAM) : NO_TEAM;
    if (side !== NO_TEAM && !isTeam(interest.ctx.state, side)) return { state: interest.lobby(), events: [] };
    return interest.share(seat.id, seat.soldier, whole.events, seat.watch, side);
  };
  return Object.defineProperties(filter, {
    interest: { get: () => interest },
    left: { value: (seat: SeatOf): void => interest?.forget(seat.id) },
  }) as InterestFilter<S>;
}
