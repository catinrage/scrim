/**
 * A dedicated server's match (docs/plan principle 1, D1, D21; M8a): what a
 * headless process hosts (server/main.ts gives it sockets and a clock; a test
 * gives it loopback links and steps it). One `MatchServer`
 * (src/server/match-server.ts) on the match its configuration names, with:
 *
 * - **the interest filter on for every client** (principle 6: a client is
 *   sent what its player may know — src/sim/interest), its operator too;
 * - **the door** (src/server/door.ts): a link that opens says hello — its
 *   protocol, its content, a name — and is let in to wait, or told why not;
 * - **the seats** (src/server/seating.ts): the match is its recipe's bots; a
 *   client that is ready takes a bot's place — on the side its player asked
 *   for (the team pick), else on the smaller one — and one that leaves gives
 *   it back;
 * - **an empty server waits** (`config.idle`): while nobody plays, no tick
 *   is made — the match stands where it was and goes on with the first
 *   player who is in it — unless it is told to run on. It is the match's
 *   own clock that stands (its pace is 0, said to every client as any pause
 *   is): a client let in to wait keeps time with a server that stood still,
 *   however long it took to load and to pick its side;
 * - **the next match**: a mode that plays match after match begins the next
 *   by itself (sim/teams/match.ts); one that ends and stands (a heist) is
 *   started over after `restartAfter` seconds;
 * - **the operator**: nobody, unless the configuration names an admin token
 *   and a client's hello carries it;
 * - **a hosted game** (`config.hosted`: the desktop app's, for its player)
 *   ends with its host: whoever hosts this is told when the client that runs
 *   the match has left (`DedicatedOptions.hostLeft`).
 *
 * It logs who came, who was refused, who is in and who left, and when a match
 * ends and begins. No DOM, no client code, no clock and no socket of its own.
 *
 * A client's link may have a lane of its own for what may be lost (whoever
 * hosts this wraps it: server/udp-host.ts): the match then sends that client
 * its states as datagrams (src/server/sending.ts).
 */
import { mapById } from "../src/maps";
import type { Closing } from "../src/net/link";
import { PROTOCOL, type ClientMessage, type ServerInfo, type ServerMessage } from "../src/net/protocol";
import { knock, type DoorEnd } from "../src/server/door";
import { MatchServer } from "../src/server/match-server";
import type { SeatView } from "../src/server/seat";
import { Seating } from "../src/server/seating";
import { contentHash } from "../src/sim/content";
import { hashValue } from "../src/sim/hash";
import type { Sim } from "../src/sim/sim";
import { interestFilter } from "../src/sim/interest";
import type { LinkEnd } from "../src/net/link";
import { matchOf } from "../src/sim/teams/match";
import { isFrozen, modeById } from "../src/sim/teams/modes";
import { teamDef } from "../src/sim/teams/teams";
import { PRESET_WIND } from "../src/sim/weather-mix";
import { CLOSE } from "../src/net/ws-link";
import type { ServerConfig } from "./config";
import { oneLine } from "./log-line";

export interface DedicatedOptions {
  /** A line of the server's log. */
  log(line: string): void;
  /** The match's seed when the configuration names none (the host's clock gives one). */
  readonly seed?: number;
  /** The host's timer (a hello is waited for with it: src/server/door.ts): returns the way to call a wait off. Absent: no wait is timed. */
  readonly later?: (fn: () => void, ms: number) => () => void;
  /**
   * The host's clock, ms (`MatchServer`'s `now`): a command that arrives between two wakes of the loop is then known
   * to have arrived when it did, and its client stamps its commands no further ahead than its link needs (absent:
   * the server says the latest it may have come, and a client keeps up to a tick more lead).
   */
  readonly now?: () => number;
  /**
   * The host's dice (`MatchServer`'s `random`): a number nobody outside can foresee, 0 .. 2³² − 1 — a server process
   * hands in the system's. Absent: numbers a client could work out (a test).
   */
  readonly random?: () => number;
  /** A hosted game's host has left (`config.hosted`: the client that ran the match): the game is over — whoever hosts this ends it. Never called while it closes. */
  readonly hostLeft?: () => void;
}

/** What a server says of itself to whoever asks (the status page; a server browser, later). */
export interface ServerStatus {
  readonly name: string;
  readonly mode: string;
  readonly map: string;
  readonly protocol: number;
  /** The content its build holds, as the game's version line prints it. */
  readonly content: string;
  /** Players in the match, clients connected (some may still be loading), and the most there may be. */
  readonly players: number;
  readonly clients: number;
  readonly maxPlayers: number;
  readonly bots: number;
  readonly tick: number;
  /** Seconds of the match played. */
  readonly time: number;
  /** Nobody plays, and the match waits for its first player (`config.idle`). */
  readonly paused: boolean;
}

const hex = (n: number): string => (n >>> 0).toString(16).toUpperCase().padStart(8, "0");

/**
 * How long a guest that was let in may take to say it is ready — to load the match and to pick its side (ms). One
 * that never does would hold one of the server's places for as long as its link stays open: it is closed, and may
 * join again. Generous: a slow machine builds its programs for a minute or two, and a player reads the pick.
 */
export const READY_WAIT_MS = 5 * 60_000;

export class Dedicated {
  readonly match: MatchServer;
  private readonly seating: Seating;
  private readonly content = contentHash();
  private readonly mapHash: number;
  /** Each client's link, by the server's number for it: where it came from and why it closed once it has (for the log), and the way to call off the wait for its word that it is ready (null: none is timed). */
  private readonly links = new Map<number, { readonly from: string; why: Closing | null; awaited: (() => void) | null }>();
  /** Real seconds the match has stood over, in a mode that does not begin again by itself. */
  private stood = 0;
  /** The match waited at the last `advance` (the log says when it stops and when it goes on). */
  private waited = false;
  private closing = false;

  constructor(
    readonly config: ServerConfig,
    private readonly o: DedicatedOptions,
  ) {
    const map = mapById(config.map);
    this.mapHash = hashValue(map);
    this.seating = new Seating({ seats: config.bots, maxPlayers: config.maxPlayers });
    const filter = interestFilter<SeatView>();
    this.match = new MatchServer(
      {
        mode: config.mode,
        map,
        bots: config.bots,
        difficulty: config.difficulty,
        seed: config.seed ?? o.seed,
        options: {
          players: [],
          rules: config.rules,
          ...(Object.keys(config.modeOptions).length > 0 ? { modeOptions: config.modeOptions } : {}),
          ...(config.hour !== null ? { hour: config.hour } : {}),
          // (A preset brings its own wind, as picking it in the game does.)
          ...(config.weather !== null ? { weather: { weather: config.weather, windStrength: PRESET_WIND[config.weather] } } : {}),
        },
      },
      {
        filter,
        // Nobody is sent the server's own; what a client only watches travels at its precision unless told otherwise.
        known: true,
        precise: !config.exact,
        bases: config.bases,
        seated: (seat, sim, side) => this.seat(seat, sim, side),
        sides: (sim) => this.seating.sides(sim),
        left: (seat) => {
          filter.left(seat);
          this.leave(seat);
        },
        info: () => this.info(),
        ...(o.now ? { now: o.now } : {}),
        ...(o.random ? { random: o.random } : {}),
      },
    );
    this.match.sim.events.on("mode", (e) => this.o.log(e.what === "end" ? `match ${e.match} is over${this.winner(e.winner)}` : `match ${e.match} begins`));
    const mode = modeById(config.mode);
    this.o.log(`"${config.name}": ${mode.name} on ${map.name}, ${config.bots.join("v")} seats, ${config.maxPlayers} players at most${config.idle === "pause" ? ", waiting while nobody plays" : ""}; protocol ${PROTOCOL}, content ${hex(this.content)}`);
    const rules = Object.entries(config.matchRules);
    if (rules.length > 0) this.o.log(`rules: ${rules.map(([id, v]) => `${id} ${typeof v === "boolean" ? (v ? "on" : "off") : v}`).join(", ")}`);
    // (Nobody plays yet: a server that waits starts with its clock standing.)
    this.settle();
  }

  // ------------------------------------------------------------------ clients

  /** A link has opened (`from`: its client's address, for the log): the door, then — let in — a seat that waits. */
  open(end: DoorEnd, from = "?"): void {
    knock(
      end,
      { content: this.content, adminToken: this.config.adminToken, room: () => this.match.clients < this.config.maxPlayers, closing: () => this.closing || this.match.ended, ...(this.o.later ? { later: this.o.later } : {}) },
      (who) => {
        // (Heard before the match hears it: the log says why a client left as it says that it did.)
        const link = { from, why: null as Closing | null, awaited: null as (() => void) | null };
        end.onClose((why) => void (link.why = why));
        const seat = this.match.connect(end as LinkEnd<ServerMessage, ClientMessage>, { soldier: -1, operator: who.operator, waiting: true, name: who.name });
        this.links.set(seat.id, link);
        this.o.log(`join: "${who.name}" from ${oneLine(from)} (client ${seat.id})${who.operator ? ", the match's operator" : ""}; loading`);
        // (The operator is never put out of its own match: a hosted game goes with its host.)
        if (!who.operator) link.awaited = this.expectReady(seat, end);
      },
      (why) => this.o.log(`refused: ${oneLine(from)}: ${why.reason}`),
    );
  }

  /**
   * A guest that waits has `READY_WAIT_MS` to say it is ready: past that its link is closed, and its place is free
   * again. Timed by the host's timer (with none, nothing is); returns the way to call the wait off — its player is
   * seated, its link has closed.
   */
  private expectReady(seat: SeatView, end: DoorEnd): (() => void) | null {
    const cancel = this.o.later?.(() => {
      if (!end.open || seat.waiting !== true) return;
      this.o.log(`slow: "${seat.name}" (client ${seat.id}) did not say it was ready in ${READY_WAIT_MS / 1000} s: its place is free again`);
      end.close({ code: CLOSE.Silent, reason: "Not ready in time" });
    }, READY_WAIT_MS);
    if (!cancel) return null;
    end.onClose(cancel);
    return cancel;
  }

  /** A client is ready: its player takes a bot's place on the side it asked for, or on the smaller one (src/server/seating.ts). */
  private seat(seat: SeatView, sim: Sim, side: unknown): number | { readonly refused: string } {
    const seated = this.seating.join(sim, seat.id, seat.name ?? "", side);
    if (!seated) {
      // (It waits on, told why: a client that is ready is seated or refused, never left without a body in silence.)
      this.o.log(`ready: "${seat.name}" (client ${seat.id}) could not be put in the match`);
      return { refused: "The match has no room for another player." };
    }
    if (seated.refused !== undefined) {
      this.o.log(`ready: "${seat.name}" (client ${seat.id}) was not given the side it asked for (${seated.refused})`);
      return { refused: seated.message };
    }
    const plays = teamDef(sim.state, seated.team).name;
    this.o.log(`ready: "${seated.name}" (client ${seat.id}) plays for ${plays}${seated.replaced ? `, in ${seated.replaced}'s place` : ""}; ${this.seating.count} playing`);
    this.links.get(seat.id)?.awaited?.();
    // (The first player: the match goes on — its clock is told to run before the player's first state says who it is.)
    this.settle();
    return seated.soldier;
  }

  /** A client has left: its body is the bot's whose place it took, or goes and that bot is back, as its mode says (not once the match has ended). */
  private leave(seat: SeatView): void {
    const sim = this.match.sim;
    const back = this.match.ended ? null : this.seating.leave(sim, seat.id, seat.soldier);
    // (Its body stayed, the bot's from now on; or it went, and the bot came back.)
    const stays = back !== null && seat.soldier >= 0 && sim.soldier(seat.soldier) !== undefined;
    const why = this.links.get(seat.id)?.why;
    this.links.delete(seat.id);
    if (this.closing) return;
    // (The words a link closed with are its client's own: one line of the log, whatever they hold.)
    const said = why ? ` (${why.code}${why.reason ? `: ${oneLine(why.reason)}` : ""})` : "";
    this.o.log(`leave: "${seat.name}" (client ${seat.id})${said}${back ? (stays ? `; ${back} has its body` : `; ${back} is back`) : ""}; ${this.seating.count} playing`);
    // (The last player: the match waits.)
    this.settle();
    // A hosted game goes with its host.
    if (this.config.hosted && seat.operator) this.o.hostLeft?.();
  }

  private info(): ServerInfo {
    return { name: this.config.name, mapHash: this.mapHash, players: this.seating.count, maxPlayers: this.config.maxPlayers };
  }

  // ------------------------------------------------------------------ time

  /** Nobody plays, and the match waits for its first player (`config.idle`: not on a server told to run on). */
  get paused(): boolean {
    return this.config.idle === "pause" && this.seating.count === 0 && !this.match.ended;
  }

  /**
   * The match waits, or goes on, as its players come and go: its clock stands (pace 0) while nobody plays and runs
   * again with the first player in it — each said to every client, those that wait too (`MatchServer.pace`), so that
   * the time a client keeps of the server's clock (client/net/server-clock.ts) stands and runs with it. (Whatever
   * pace an operator had set is not kept through an empty match: the next player finds it at its own.)
   */
  private settle(): void {
    const paused = this.paused;
    if (paused === this.waited || this.match.ended) return;
    this.waited = paused;
    this.match.pace(paused ? 0 : 1);
    // (A server that starts empty says nothing: it has not begun.)
    if (this.match.steps > 0) this.o.log(paused ? "nobody is playing: the match waits" : "the match goes on");
  }

  /**
   * Real seconds have passed: the ticks due are made, and a match that stands over is started again in time — none
   * while the match waits for a player (that time is not made up for: it goes on from where it stood). Returns the
   * ticks made.
   */
  advance(realSeconds: number): number {
    this.settle();
    if (this.paused) return 0;
    const made = this.match.advance(realSeconds);
    const sim = this.match.sim;
    // (A mode that plays match after match begins the next by itself: its intermission is its own.)
    if (!isFrozen(sim) || matchOf(sim.state)) this.stood = 0;
    else {
      this.stood += realSeconds;
      if (this.stood >= this.config.restartAfter) {
        this.stood = 0;
        this.o.log("the match starts over");
        this.match.restart();
      }
    }
    return made;
  }

  // ------------------------------------------------------------------ what it says

  status(): ServerStatus {
    const sim = this.match.sim;
    return {
      name: this.config.name,
      mode: this.config.mode,
      map: this.config.map,
      protocol: PROTOCOL,
      content: hex(this.content),
      players: this.seating.count,
      clients: this.match.clients,
      maxPlayers: this.config.maxPlayers,
      bots: sim.state.soldiers.filter((s) => s.isBot && !s.summon).length,
      tick: sim.state.tick,
      time: Math.round(sim.state.time * 10) / 10,
      paused: this.paused,
    };
  }

  /** Who won, as the log says it: a team's name, a soldier's, or a draw. */
  private winner(winner: number): string {
    if (winner < 0) return ": a draw";
    const st = this.match.sim.state;
    const name = st.teams.length > 1 ? (st.teams[winner] ? teamDef(st, winner).name : undefined) : st.soldiers.find((s) => s.id === winner)?.name;
    return name ? `: ${name} won` : "";
  }

  /** The server is closing: nobody is let in from now on, and every client is told why as its link closes. */
  close(why: Closing): void {
    if (this.closing) return;
    this.closing = true;
    this.o.log(`closing: ${why.reason || "the match has ended"}`);
    this.match.close(why);
  }
}
