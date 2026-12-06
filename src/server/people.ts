import { control } from "../sim/hooks/control";
/**
 * Who is in a match, as its server keeps them (server/match-server.ts): the seats, and what becomes of one as its
 * client comes in, drops, comes back, watches or leaves (docs/plan M8.8; CS the yardstick).
 *
 * - **Ready** (`admit`): a client that waited is put in the match as the host says (`ServerOptions.seated`) — a
 *   soldier on the side it asked for; refused, in words its player can read (it waits on); or to watch: no soldier,
 *   a row among the roster's watchers (`SimState.watchers`), with the side it watches with. One that is to play when
 *   its mode lets it in (a late joiner: `GameModeDef.late`) is asked for again as time passes (`tend`).
 * - **Elsewhere** (`change`: the team menu — server/team-change.ts): a client that has its seat is put where it asks
 *   as the host says (`ServerOptions.switched`) — to watch, or to play for a side —, or told why not, as the ready
 *   step's are.
 * - **Dropped** (`farewell` with `lost`): where seats are held (server/holding.ts) and there is room to hold this one,
 *   the seat stays — marked away, its time counted down, nothing sent to it —, and its body is its mode's meanwhile
 *   (the `away` action: sim/presence.ts — a bot plays it, or it stands). Its client is back by `MatchServer.resume`.
 * - **Gone** (`release`): it said goodbye, it was not held, its time ran out, or the match started again. The seat is
 *   forgotten, its word void, and whoever keeps something for each client is told (`ServerOptions.left`: the host
 *   leaves its body to a bot, or takes it out — server/seating.ts).
 * - **A restart** (`letGo`): every seat held is let go first, while its body is still its own — the restart deals
 *   the soldiers' ids again; after it the watchers are on the roster again (`rewatch`).
 * - **Balance** (`tend`, by the `autoTeamBalance` rule — server/team-balance.ts): where a side has two players more
 *   than another, one of them who loses nothing by it is moved as the team menu moves it, and everyone is told.
 * - **Silence** (`tend`): a client that says nothing — no command, no answer to an echo — for `SILENT_MS` has lost its
 *   link whatever its socket says (a cable pulled sends no goodbye): its seat is held from then, and its link let go
 *   as stale.
 *
 * All of it between two ticks, by the sim's own actions: a server's replay holds who came and went.
 */
import { CLOSE } from "../net/ws-link";
import { NO_ASK } from "../sim/perception/watch";
import type { Sim } from "../sim/sim";
import { Holding } from "./holding";
import type { Latency } from "./latency";
import { Seat, watcherId } from "./seat";
import { SeatHoldLedger, resolveSeatHoldSeconds } from "./seat-hold";
import type { Seated, ServerOptions } from "./server-options";
import { askTeamChange, createServerHooks, type ServerHooks } from "./hooks";
import { balanceMove } from "./team-balance";
import { teamDef } from "../sim/teams/teams";

/**
 * A client that says nothing for this long has lost its link, whatever its socket says (ms): its seat is held from
 * then. Long enough for a page that stands still for seconds building a program (Windows' FXC: up to 9 s; D16), as
 * CS waits its own while before it says a player timed out.
 */
export const SILENT_MS = 15_000;
/** One who watches until its mode lets it in is asked for again this often (s of the host's real time). */
const LATER_EVERY_S = 0.25;

type PeopleOptions = Pick<ServerOptions, "hold" | "random" | "left" | "seated" | "sides" | "dropped" | "switched">;

/** What a change is answered where the host makes none (no `ServerOptions.switched`). */
export const NO_CHANGE = "This server does not change teams.";
/** What a change is answered past a guest's budget of asks (server/seat.ts `asks`). */
export const TOO_MANY = "Too many changes at once: wait a moment.";

export class People {
  /** The seats, in the order their clients came. */
  readonly seats = new Set<Seat>();
  /** The seats that outlive their links: their words and their bounds (null: a link that closes is gone at once). */
  readonly holding: Holding | null;
  /** Preserved score rows & Strike economy/inventory snapshots for currently held seats (server/seat-hold.ts). */
  readonly seatHold = new SeatHoldLedger();
  /** Real time since those who watch until they may play were last asked for (s). */
  private asked = 0;
  /** The server's own hook points (server/hooks.ts): a chat line, a command, a team change. */
  readonly hooks: ServerHooks = createServerHooks();

  constructor(
    private readonly sim: Sim,
    private readonly o: PeopleOptions,
    /** Has the match changed since its clients were last sent anything (`MatchServer.dirty`)? */
    private readonly dirty: () => boolean,
  ) {
    const dice = o.hold?.dice ?? o.random;
    if (o.hold) {
      // (A word a client could work out is no word: there is no holding without dice.)
      if (!dice) throw new Error("MatchServer: a seat is held by a word nobody can guess — hand in dice (`random`, or `hold.dice`) with `hold`");
      this.holding = new Holding(o.hold, dice, () => resolveSeatHoldSeconds(this.sim.state.rules));
    } else this.holding = null;
  }

  /** The seat whose word this is (server/holding.ts), when it has a place in the match to come back to (not one that waits); null: none. */
  claimed(word: unknown): Seat | null {
    const id = this.holding?.claim(word) ?? -1;
    for (const seat of this.seats) if (seat.id === id) return seat.waiting ? null : seat;
    return null;
  }

  /**
   * Seat `old`'s client is back on link `end` (from `from`): its record from now on — the same number, soldier, side
   * and watch, in its place among the seats (they are asked for in the order they came) — and the old link, if it
   * never closed, is closed: whoever holds the word is that client.
   */
  renew(old: Seat, end: Seat["end"], from: string): Seat {
    // (A body taken out of the match behind its back is nobody's to come back to: it has its seat, and no soldier.)
    const soldier = old.soldier >= 0 && !this.sim.soldier(old.soldier) ? -1 : old.soldier;
    const fresh = new Seat(old.id, end, { soldier, operator: old.operator, name: old.name, from, ...(old.watcher ? { watch: old.side } : {}) });
    fresh.waitsToPlay = old.waitsToPlay;
    fresh.watch = old.watch;
    const all = [...this.seats];
    this.seats.clear();
    for (const seat of all) this.seats.add(seat === old ? fresh : seat);
    if (old.end.open) old.end.close({ code: CLOSE.Replaced, reason: "Its client came back on another link" });
    return fresh;
  }

  /** Put an away seat's soldier back under human control and restore any benched/wiped score & Strike state. */
  bringBack(seat: Seat): void {
    const benched = seat.away && seat.soldier >= 0 && (this.sim.state.bench?.some((s) => s.id === seat.soldier) ?? false);
    if (seat.away && seat.soldier >= 0) {
      this.sim.dispatch({ type: "back", id: seat.soldier });
      const soldier = this.sim.soldier(seat.soldier);
      if (soldier) this.seatHold.restore(seat.id, soldier, benched);
    } else {
      this.seatHold.drop(seat.id);
    }
  }

  /** How many seats are held for clients whose links dropped. */
  get held(): number {
    let n = 0;
    for (const seat of this.seats) if (seat.away) n++;
    return n;
  }

  /**
   * A client's link closed. `lost`: it dropped — its seat is held for it while there is room to (server/holding.ts),
   * its body its mode's meanwhile; else, or with no room, the client is gone. True when that changed the match.
   */
  farewell(seat: Seat, lost: boolean): boolean {
    if (!this.seats.has(seat) || seat.away) return false;
    if (!lost || !this.holding?.room(this.seats, seat)) return this.release(seat);
    seat.away = true;
    seat.held = this.holding.seconds;
    if (seat.soldier >= 0) {
      const soldier = this.sim.soldier(seat.soldier);
      if (soldier) this.seatHold.capture(seat.id, soldier);
    }
    this.o.dropped?.(seat, this.sim);
    if (seat.soldier >= 0) this.sim.dispatch({ type: "away", id: seat.soldier });
    return this.dirty();
  }

  /** The client is gone for good: forgotten — its word void —, and whoever kept something for it told. True when that changed the match. */
  release(seat: Seat): boolean {
    if (!this.seats.delete(seat)) return false;
    this.holding?.drop(seat.id);
    this.seatHold.drop(seat.id);
    if (seat.watcher) this.sim.dispatch({ type: "unwatch", id: watcherId(seat.id) });
    this.o.left?.(seat, this.sim);
    return this.dirty();
  }

  /** Every seat held is let go (a restart: see the header). True when that changed the match. */
  letGo(): boolean {
    let changed = false;
    for (const seat of [...this.seats]) if (seat.away) changed = this.release(seat) || changed;
    return changed;
  }

  /** The match started again (its roster is made anew): whoever watches is on it again. */
  rewatch(): void {
    for (const seat of this.seats) if (seat.watcher) this.sim.dispatch({ type: "watch", id: watcherId(seat.id), name: seat.name, team: seat.side });
  }

  /**
   * Once a wake of the host, with the real time that passed: the seats held are counted down — one whose time is up
   * leaves —, a link that has gone silent is taken for lost (`latency`: who measures it; null: nobody), and whoever
   * watches until it may play is asked for again. True when any of it changed the match.
   */
  tend(realSeconds: number, latency: Latency | null): boolean {
    let changed = false;
    const passed = Math.max(0, realSeconds);
    this.asked += passed;
    const ask = this.asked >= LATER_EVERY_S;
    if (ask) this.asked = 0;
    for (const seat of [...this.seats]) {
      if (seat.away) {
        seat.held -= passed;
        if (seat.held <= 0) changed = this.release(seat) || changed;
      } else if (this.holding && latency && latency.silent(seat) >= SILENT_MS) {
        // (Its socket may never say so: a cable pulled sends no goodbye.)
        const end = seat.end;
        changed = this.farewell(seat, true) || changed;
        end.close({ code: CLOSE.Stale, reason: "No word from the client" });
      } else if (ask && seat.waitsToPlay) changed = this.admit(seat, seat.waitsToPlay.side, false) || changed;
    }
    if (ask) changed = this.balance() || changed;
    return changed;
  }

  /**
   * Auto team balance (server/team-balance.ts): one player moved, where the rule is on and the sides are uneven — by
   * the team menu's path, its hooks asked —, and everyone told who went where. True when there is something to send.
   */
  balance(): boolean {
    const move = balanceMove(this.sim, this.seats, this.o.sides?.(this.sim));
    if (!move || !this.o.switched) return false;
    const { seat, team } = move;
    const to = askTeamChange(this.sim, this.hooks, seat.id, seat.soldier, team, false);
    if (typeof to === "string" || to.watch || to.side !== team) return false;
    const got = this.o.switched(seat, this.sim, team, false);
    if (typeof got !== "number" && "refused" in got) return false;
    this.place(seat, got, team, false);
    const text = `${seat.name} was moved to ${teamDef(this.sim.state, team).name} to balance the teams.`;
    for (const s of this.seats) if (!s.waiting) s.end.send({ t: "say", n: ++s.sent, text });
    return true;
  }

  /**
   * A waiting client is ready — to play, or (`watch`) to watch — or one that watches until it may play is asked for
   * again (see the header): put in the match as the host says, it is sent the match whole as it may know it now, with
   * who it is. A side that is not given: it waits on, told why and how the sides stand. Nothing is said while one
   * that watches goes on watching as it did. True when there is something to send.
   */
  admit(seat: Seat, side: unknown, watch: boolean, now?: number): boolean {
    if (seat.waiting && !seat.operator && now !== undefined && !seat.asks.take(now)) return false;
    const wasWaiting = seat.waiting;
    const got: Seated = this.o.seated ? this.o.seated(seat, this.sim, side, watch) : watch ? { watches: typeof side === "number" ? side : -1 } : seat.soldier;
    const changed = this.place(seat, got, side, seat.waiting);
    if (wasWaiting && !seat.waiting && this.sim.hooks.clientReady.size) control(this.sim, "clientReady", { seatId: seat.id, soldierId: seat.soldier, watching: seat.watcher });
    return changed;
  }

  /**
   * A client that has its seat asks for its player to be elsewhere (the team menu: see the header) — to watch, or to
   * play for `side` —, as the host says: put there, it is sent who it is with its next state; refused, it is told why
   * (and how the sides stand) and nothing changed. A guest's asks are budgeted with its actions (server/seat.ts
   * `asks`); `now`: the server's time, ms. True when there is something to send.
   */
  change(seat: Seat, side: unknown, watch: boolean, now: number): boolean {
    if (!seat.operator && !seat.asks.take(now)) {
      this.tellSides(seat, TOO_MANY);
      return false;
    }
    // Its hooks may send it elsewhere, or refuse it (server/hooks.ts).
    const to = askTeamChange(this.sim, this.hooks, seat.id, seat.soldier, side, watch);
    if (typeof to === "string") return this.place(seat, { refused: to }, side, true);
    const got: Seated = this.o.switched ? this.o.switched(seat, this.sim, to.side, to.watch) : { refused: NO_CHANGE };
    // (One that is to play once its mode lets it in is asked for again for the side it watches with: the one it chose.)
    const later = typeof got !== "number" && "watches" in got && got.later === true ? got.watches : to.side;
    return this.place(seat, got, later, true);
  }

  /**
   * Put `seat`'s player where the host said (`got`, for side `side` as asked): a soldier, or one who watches — or,
   * refused, nowhere new (`tell`: it is told why). True when there is something to send.
   */
  private place(seat: Seat, got: Seated, side: unknown, tell: boolean): boolean {
    if (typeof got !== "number" && "refused" in got) {
      if (tell) this.tellSides(seat, got.refused);
      return this.dirty();
    }
    if (typeof got === "number") {
      if (seat.watcher) this.sim.dispatch({ type: "unwatch", id: watcherId(seat.id) });
      seat.watcher = false;
      seat.side = -1;
      seat.waitsToPlay = null;
      seat.watch = NO_ASK;
      seat.soldier = got;
    } else {
      seat.waitsToPlay = got.later ? { side } : null;
      if (seat.watcher && seat.side === got.watches && !seat.waiting) {
        // (Watching as it did: nothing to say — but to one that asked, whose answer this is.)
        if (tell) seat.told = Number.NaN;
        return tell || this.dirty();
      }
      if (seat.watcher) this.sim.dispatch({ type: "unwatch", id: watcherId(seat.id) });
      seat.watcher = true;
      seat.side = got.watches;
      seat.soldier = -1;
      this.sim.dispatch({ type: "watch", id: watcherId(seat.id), name: seat.name, team: got.watches });
    }
    seat.waiting = false;
    seat.shadow = null;
    // (Said with its state, whoever it is: the client's hello named nobody.)
    seat.told = Number.NaN;
    return true;
  }

  /**
   * Tell a client that waits how the sides stand now (`ServerOptions.sides`), when that is not what it was last told —
   * or, with `refused`, in any case: why the side it asked for was not given.
   */
  tellSides(seat: Seat, refused?: string): void {
    const sides = this.o.sides?.(this.sim);
    if (!sides) {
      if (refused !== undefined) seat.end.send({ t: "sides", n: ++seat.sent, pick: false, sides: [], refused });
      return;
    }
    const said = JSON.stringify(sides);
    if (refused === undefined && said === seat.sides) return;
    seat.sides = said;
    seat.end.send({ t: "sides", n: ++seat.sent, pick: sides.pick, sides: sides.sides, ...(refused !== undefined ? { refused } : {}) });
  }
}
