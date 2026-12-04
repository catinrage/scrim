import { refuseConnection } from "./script-connections";
import { control } from "../sim/hooks/control";
/**
 * A match's server (docs/plan principle 1, D1, D2): it owns the authoritative
 * sim — built by the match recipe (sim/recipe.ts) — and is the only thing
 * that steps it. Plain TypeScript: no DOM, no clock of its own, nothing of the
 * client. Single player runs one inside the page, behind a loopback link
 * (client/listen.ts); a headless process runs the same class (server/main.ts).
 *
 * - **Clients** join by a link's server end (`connect`: net/link.ts) and are
 *   sent the match whole (`hello`). Each sends its player's commands, every
 *   one stamped with the tick it is for, and actions (net/protocol.ts). One
 *   let in to **wait** (a server elsewhere: its client is still loading its
 *   map and its programs) is sent the match as anyone may know it and no
 *   soldier, and nothing more — but how the sides stand, as that changes
 *   (`ServerOptions.sides`: the team pick) — until it says it is ready: then
 *   its player is put in the match (`ServerOptions.seated`: on the side it
 *   asked for, or told why not — it waits on) and it is sent the match whole
 *   again, as that player may know it — or it watches (server/people.ts). A
 *   client that leaves is taken out between two ticks (`ServerOptions.left`).
 *   One whose link **drops** keeps its seat a while where the host says so
 *   (`ServerOptions.hold`: server/holding.ts): its body is its mode's
 *   meanwhile (sim/presence.ts), nothing is sent to it, and it has the seat
 *   again when it comes back with the word its hello gave it (`resume`) —
 *   else, its time up, it leaves as anyone does.
 * - **Ticks** are made at 64 Hz from the real time whoever hosts it feeds in
 *   (`advance`: sim/fixed-step.ts), and counted (`steps`: the clock both ends
 *   speak of). A tick takes, of every client, the commands stamped for it
 *   (server/command-buffer.ts: each tick's once, in order, however the
 *   messages came; none in time: the sim holds that soldier's last command a
 *   while — `rules.commandHold`), steps the sim, and sends.
 * - **After every tick**, and after anything else that changed the match (an
 *   action taken between two ticks), each client is sent the state it may
 *   have and the events since its last message, each with its stamp
 *   (`{tick, seq}`), in order. What a client may have is `stateFor(client)`:
 *   the one seam the per-client filter sits in (server/seat.ts `ShareFilter`;
 *   today everything). The state travels as a patch against what that client
 *   was last sent (net/delta.ts), or whole.
 * - **Actions** are taken as they arrive, between two ticks — where they take
 *   effect as the next tick starts, which is the same thing (sim/actions.ts) —
 *   from an operator alone: single player's one client runs its match (the
 *   sandbox panel, the debug harness), a guest does not — but for what is its
 *   own and harms nobody (the kit its soldier wears). The answer goes back
 *   with the state that shows it.
 * - **The clock** is the server's: slow motion and pause are requests it
 *   honours from an operator.
 * - **The team menu**: a client that has its seat may ask for its player to
 *   be elsewhere — to watch, or to play for a side (`team`: server/people.ts
 *   `change`, as the host says — server/team-change.ts).
 * - **Replays**: it records the match it steps (`record`: the tape, from its
 *   first tick — src/replay/recorder.ts), or plays one back (`playback`: the
 *   ticks take the replay's inputs, and clients only watch) — with a head
 *   that can be put anywhere (`seek`: sim/replay-seek.ts): the sim jumps, and
 *   every client is sent the world afresh, whole, with a `reset` to say so.
 *   A replay file a client asked for is sent to it a piece at a time
 *   (`files`: src/server/match-files.ts), between two ticks, within a share
 *   of the link.
 *
 * - **The server's console** (server/admin/): a client's line is handed to
 *   whoever hosts the console (`ServerOptions.console`), which judges it; its
 *   output goes back to that client (`print`), and what the server says to
 *   everyone goes to every client (`say`, `inform`). A client may be put out
 *   (`drop`: a kick).
 *
 * A message that arrives while a tick is made or a state is being sent waits
 * for that to end (a loopback's client answers inside the server's own send):
 * nothing nests, and every client hears every event in the order it happened.
 */
import { plainOf } from "../net/delta";
import type { LinkEnd } from "../net/link";
import { GOODBYE, type Closing } from "../net/link";
import { PROTOCOL, type ClientMessage, type ClockRequest, type ConsoleLine, type ServerMessage, type WireEvent } from "../net/protocol";
import { dropped } from "../net/ws-link";
import { REWIND_MOST, type Command } from "../sim/command";
import { FixedStep } from "../sim/fixed-step";
import { createMatch, type Match, type MatchRecipe } from "../sim/recipe";
import type { TapeStatus } from "../replay/recorder";
import type { Tape } from "../replay/tape";
import type { Replay } from "../sim/replay";
import { ReplayRun, type PlaybackInfo } from "../sim/replay-seek";
import type { Sim } from "../sim/sim";
import type { SimState } from "../sim/state";
import { TICK_DT } from "../sim/types";
import { freshSalt } from "../sim/random";
import type { SimAction } from "../sim/actions";
import { act, deal, mayAct, placesOf } from "./acting";
import type { Judging } from "./policy";
import { ANSWERS_MOST, isRecord } from "./checks";
import { consoleLine, queue, watchAs } from "./hearing";
import { consoleChat, relay } from "./chat";
import type { ServerHooks } from "./hooks";
import { stepsTaken } from "./command-buffer";
import { Latency, usualKeys } from "./latency";
import { People } from "./people";
import { Seat, SHARE_ALL, watcherId, type ClientShare, type SeatInit, type SeatView, type ShareFilter } from "./seat";
import { Sending } from "./sending";
import type { ServerOptions } from "./server-options";
import { MatchFiles } from "./match-files";
import { MatchTapes } from "./match-tapes";

export type { PlaybackInfo } from "../sim/replay-seek";
export type { ServerOptions } from "./server-options";

/** The fastest pace a client may ask for. */
const MAX_SCALE = 8;
/** Ticks one `advance` makes at most while a replay plays: 8× on a 60 Hz screen is some nine a frame. */
const REPLAY_STEPS = 16;
/** Past this many logged actions the server keeps the newest half (sim/sim.ts `actionLog`): a recorder keeps its own record. */
const LOG_CAP = 4096;
const NO_EVENTS: readonly WireEvent[] = [];
/** A tick, ms. */
const TICK_MS = TICK_DT * 1000;
/**
 * How far behind the newest state a client draws the others, at most, in ticks (client/net/tuning.ts: two states and
 * half of one to spare, one more on a link that loses): what a picture is older than its link's round trip.
 */
const PICTURE_TICKS = 4;
/** Steps of a jump made in one `advance` when the host has no clock to say when to stop (`ServerOptions.seekClock`): about a frame's worth of a five-a-side. */
const SEEK_STEPS = 64;
/** With a clock: steps made between two looks at it, and the time (ms) a jump may take of one `advance`. */
const SEEK_SLICE = 8;
const SEEK_MS = 9;
/** A client's link closed: what stands in the inbox for it, so that it leaves between two ticks like everything else it does. */
const GONE = { t: "gone" } as const;
/** It dropped — no goodbye, no cause of the server's (net/ws-link.ts `dropped`): its seat may be held for it. */
const LOST = { t: "lost" } as const;
type Taken = ClientMessage | typeof GONE | typeof LOST;
export { SILENT_MS } from "./people";

export class MatchServer {
  /** The authoritative sim. The server's to step: whoever else writes to it (a test, the debug harness) says so with `sync()`. */
  readonly sim: Sim;
  /** The players the match was made with, in their order (sim/recipe.ts). */
  readonly players: readonly number[];
  /** The match's clock: eight ticks a call at most — sixteen for a replay, which may be watched at 8× (`MAX_SCALE`) on a 60 Hz screen. */
  private readonly clock: FixedStep;
  /** Who is in it: the seats, and what becomes of one as its client comes, drops, comes back, watches or leaves (server/people.ts). */
  private readonly people: People;
  /** The server's own hook points (server/hooks.ts): chat, commands, team changes. The sim's are `sim.hooks`. */
  get hooks(): ServerHooks { return this.people.hooks; }
  private readonly seats: Set<Seat>;
  private readonly filter: ShareFilter;
  private readonly left: ServerOptions["left"];
  private readonly resumed: ServerOptions["resumed"];
  private readonly info: ServerOptions["info"];
  private readonly sides: ServerOptions["sides"];
  private readonly consoled: ServerOptions["console"];
  private readonly chatted: ServerOptions["chatted"];
  private readonly cheats: ServerOptions["cheats"];
  /** Its operator is the debug harness of the page it is stepped in (`ServerOptions.harness`). */
  private readonly harness: boolean;
  /** What a client is sent of the state, and what it is held to have (server/sending.ts). */
  private readonly out: Sending;
  private readonly compensate: boolean;
  /** Events handed out by the sim and not sent yet, in order. */
  private pending: WireEvent[] = [];
  /** Messages that arrived while a tick was made or a state sent: taken once that ends. */
  private readonly inbox: [Seat, Taken][] = [];
  /** A tick is being made, a state sent or a message taken: nothing nests in it. */
  private busy = false;
  private closed = false;
  /** The match's tapes (src/server/match-tapes.ts): one, or one a match where the host asks (`tapeEnds`). */
  private recorder: MatchTapes | null = null;
  /** The replay it plays (sim/replay-seek.ts); null: a match that is played. */
  private readonly playing: ReplayRun | null = null;
  /** The clock a jump in a replay is budgeted by (`ServerOptions.seekClock`). */
  private readonly seekClock: (() => number) | undefined;
  /** A jump is being run: what the sim says on the way is told to nobody. */
  private jumping = false;
  /** The last entry of the sim's action log a send has covered (`dirty`). */
  private logged: unknown;
  private nextSeat = 1;
  private readonly commands = new Map<number, Command>();
  /** The soldiers a client is at the controls of, this tick (reused). */
  private readonly driven = new Set<number>();
  /** Ticks made so far: the clock both ends speak of (net/protocol.ts). It never goes back. */
  private made = 0;
  private readonly now: (() => number) | undefined;
  /** Every client's round trip, measured and told (server/latency.ts); null: the host has no clock to measure by. */
  private readonly latency: Latency | null;
  /** The host's clock at the last `advance` (`ServerOptions.now`), and the ticks' worth of time that call covered. */
  private advancedAt = 0;
  private span = 0;
  private readonly off: () => void;
  /** Replay files on their way to the clients that asked (src/server/match-files.ts): `sendFile` is `files.send`. */
  readonly files = new MatchFiles<Seat>({
    own: (seat) => this.own(seat),
    send: (seat, piece) => seat.end.send({ n: ++seat.sent, ...piece }),
    alive: (seat) => this.seats.has(seat),
    ready: () => !this.closed && !this.busy,
  });

  constructor(match: Match | MatchRecipe, options: ServerOptions = {}) {
    // A host with dice of its own keys its match's spread with them (sim/random.ts `spreadJitter`): its record has it.
    const salt = !("sim" in match) && options.random && !options.playback && match.salt === undefined ? freshSalt(options.random) : null;
    const made = "sim" in match ? match : createMatch(salt ? { ...match, salt } : match);
    this.clock = new FixedStep(TICK_DT, options.playback ? REPLAY_STEPS : 8);
    this.sim = made.sim;
    this.players = made.players;
    this.filter = options.filter ?? SHARE_ALL;
    this.left = options.left;
    this.resumed = options.resumed;
    // (A client gone for good: the replay files on their way to it go too, then whoever kept something for it is told.)
    const left = options.left;
    this.people = new People(this.sim, { ...options, left: (seat, sim) => (this.files.drop(seat as Seat), left?.(seat, sim)) }, () => this.dirty);
    this.seats = this.people.seats;
    this.info = options.info;
    this.sides = options.sides;
    this.consoled = options.console;
    this.chatted = options.chatted;
    this.cheats = options.cheats;
    this.harness = options.harness === true;
    this.out = new Sending(this.sim, options);
    this.compensate = options.compensate !== false;
    this.now = options.now;
    this.latency = options.now ? new Latency(options.now, options.random ?? usualKeys()) : null;
    this.advancedAt = this.now?.() ?? 0;
    this.seekClock = options.seekClock;
    // (Right after the match is made: what is logged from here on is recorded — a tape a match, each keyed afresh, where asked.)
    if (options.record) this.recorder = new MatchTapes(this.sim, salt ? { ...options.record, salt } : options.record, options.tapeLimits, options.tapeEnds, salt ? options.random : undefined);
    if (options.playback) this.playing = new ReplayRun(options.playback, this.sim);
    this.logged = this.sim.actionLog.at(-1);
    // Every event the sim hands out, with its stamp, for the next send; a body taken over takes its player's seat along.
    this.off = this.sim.events.onAny((type, payload, stamp) => {
      // (On the way of a jump in a replay nothing is told: the world is sent afresh where it lands.)
      if (!this.jumping) this.pending.push({ type, tick: stamp.tick, seq: stamp.seq, payload });
      if (type === "control") this.follow(payload as { soldierId: number; fromId: number });
    });
  }

  // ------------------------------------------------------------------ clients

  /** A client joins by the server's end of its link: it is sent the match whole, at once. */
  connect(end: LinkEnd<ServerMessage, ClientMessage>, init: SeatInit = {}): SeatView {
    if (this.closed) throw new Error("MatchServer.connect: the match has ended");
    // (Its hello is the match between two ticks: whole, with nothing half-told.)
    if (this.busy) throw new Error("MatchServer.connect while a tick is made or a state is sent: a client joins between two");
    // What happened before it joined is the others' to hear, not its.
    this.sync();
    if (!this.playing && refuseConnection(this.sim, end, init)) return new Seat(-1, end, init);
    const seat = new Seat(this.nextSeat++, end, init);
    this.seats.add(seat);
    if (seat.watcher) this.sim.dispatch({ type: "watch", id: watcherId(seat.id), name: seat.name, team: seat.side });
    this.greet(seat, false);
    if (!seat.waiting && !this.playing && this.sim.hooks.clientReady.size) control(this.sim, "clientReady", { seatId: seat.id, soldierId: seat.soldier, watching: seat.watcher });
    return seat;
  }

  /** `seat`'s hello, on its link: who it is and the match whole — and, where seats are held, the word to come back with. */
  private greet(seat: Seat, resumed: boolean): void {
    const end = seat.end;
    // (Whatever the client has said already waits until it has its hello: the first thing it is sent.)
    this.busy = true;
    try {
      end.onClose((why) => this.leave(seat, why));
      end.receive((message) => this.receive(seat, message));
      const share = this.stateFor(seat);
      // (One that waits is sent the match whole again once its player is in it.)
      const kept = this.out.keep(seat, share.state, !this.out.whole && !seat.waiting);
      seat.scale = this.clock.timeScale;
      const info = this.info?.();
      // (One that waits is told how the sides stand: its player may ask for one.)
      const sides = seat.waiting ? this.sides?.(this.sim) : undefined;
      if (sides) seat.sides = JSON.stringify(sides);
      // (Where seats are held, the word to come back with: its seat's, for as long as the seat is.)
      const holding = this.people.holding;
      const word = holding && holding.gives(seat) ? holding.wordOf(seat.id) : undefined;
      const again = { ...(word !== undefined ? { resume: word, hold: holding!.seconds } : {}), ...(resumed ? { resumed: true as const } : {}), ...(seat.watcher ? { watch: seat.side } : {}) };
      const more = { ...(seat.waiting ? { waiting: true } : {}), ...(info ? { server: info } : {}), ...(sides ? { sides } : {}), ...again };
      end.send({ t: "hello", n: ++seat.sent, protocol: PROTOCOL, you: seat.soldier, operator: seat.operator, scale: seat.scale, snapshot: this.out.snapshotOf(share.state, kept), step: this.made, ...more });
    } finally {
      this.busy = false;
    }
    this.drain();
  }

  /**
   * The client whose word this is comes back on another link (`end`; `from`: where it comes from): it has its seat
   * again — the same soldier, as its mode kept it (sim/presence.ts), or the same place among those who watch — and is
   * sent its hello there: the match whole as it may know it, and its word again. Its old link, if it never closed, is
   * closed: whoever holds the word is that client. Null, with nothing done: the word is nobody's — never given, its
   * seat's time up, or the match started again since.
   */
  resume(word: unknown, end: LinkEnd<ServerMessage, ClientMessage>, from = ""): SeatView | null {
    if (this.closed) throw new Error("MatchServer.resume: the match has ended");
    if (this.busy) throw new Error("MatchServer.resume while a tick is made or a state is sent: a client comes back between two");
    const old = this.people.claimed(word);
    if (!old) return null;
    // Its body is its player's again: the others hear it; the client itself is sent the match whole.
    if (old.away && old.soldier >= 0) this.sim.dispatch({ type: "back", id: old.soldier });
    this.sync();
    const fresh = this.people.renew(old, end, from);
    // (What was on its way to the old link stops there: it asks again on this one.)
    this.files.drop(old);
    this.greet(fresh, true);
    this.resumed?.(fresh, old, this.sim);
    return fresh;
  }

  /** How many seats are held for clients whose links dropped. */
  get held(): number {
    return this.people.held;
  }

  /** How a client's commands have been arriving (server/command-buffer.ts: tests, a net graph on the server's side); undefined: no such client. */
  commandsOf(seat: SeatView): Pick<Seat["commands"], "ack" | "held" | "waited" | "late" | "dropped" | "copies" | "refused" | "depth" | "pending"> | undefined {
    return this.seats.has(seat as Seat) ? (seat as Seat).commands : undefined;
  }

  /** How many clients are joined. */
  get clients(): number {
    return this.seats.size;
  }

  /** The clients joined, in the order they came. */
  get joined(): readonly SeatView[] {
    return [...this.seats];
  }

  /**
   * What client `seat` may have of the match now: the state, and of `events` those it may hear. The one seam the
   * per-client filter sits in (server/seat.ts): everything today.
   */
  stateFor(seat: SeatView, events: readonly WireEvent[] = NO_EVENTS): ClientShare {
    return this.filter(seat, { state: this.sim.state, events }, this.sim);
  }

  /** The state as the server holds that client `seat` has it (tests: its replica is this, tick by tick); undefined: no such client, or none kept. */
  heldBy(seat: SeatView): SimState | undefined {
    const shadow = this.seats.has(seat as Seat) ? (seat as Seat).shadow : null;
    return shadow ? (plainOf(shadow) as SimState) : undefined;
  }

  /** A client's link closed: it leaves — or, its link dropped, is held — once nothing is under way: between two ticks, where its soldier may be taken out. */
  private leave(seat: Seat, why: Closing): void {
    // (The link of a seat held already, or of one whose client is back on another: nobody's leaving.)
    if (this.closed || !this.seats.has(seat) || seat.away) return;
    this.inbox.push([seat, dropped(why.code) ? LOST : GONE]);
    this.drain();
  }

  private follow(e: { soldierId: number; fromId: number }): void {
    // (Its `control` event tells the client: nothing more to say of it.)
    for (const seat of this.seats) if (seat.soldier === e.fromId) seat.soldier = seat.told = e.soldierId;
  }

  // ------------------------------------------------------------------ time

  /**
   * `realSeconds` have passed: the ticks now due are made (sim/fixed-step.ts: none while paused, fewer in slow motion,
   * eight at most). `beforeTick` is called before each one: where a client in the same process hands in the commands
   * of exactly that tick (client/replica-driver.ts). Returns the ticks made.
   */
  advance(realSeconds: number, beforeTick?: () => void): number {
    if (this.closed) return 0;
    // (The host's clock as the time passed is counted — before the ticks' own work, which takes a moment of it.)
    if (this.now) this.advancedAt = this.now();
    // A jump in a replay under way: it runs on, a share at a time, and the clock's own ticks wait for it to land.
    if (this.playing?.seeking) {
      this.jump();
      return 0;
    }
    const due = this.clock.advance(realSeconds);
    let made = 0;
    for (; made < due && !this.over; made++) {
      beforeTick?.();
      // (What ran before the tick may have ended the match.)
      if (this.closed) break;
      this.step();
    }
    // While a match is recorded the log is trimmed only once a step has been made: the recorder took what was logged
    // up to it, and has yet to see what was dispatched since.
    const log = this.sim.actionLog;
    if (log.length > LOG_CAP && (made > 0 || !this.recorder)) log.splice(0, log.length - LOG_CAP / 2);
    this.span = (Math.max(0, realSeconds) * this.clock.timeScale) / this.clock.dt;
    // Who came and went (on real time: a match that stands still holds no seat the longer for it).
    if (this.people.tend(realSeconds, this.latency)) this.sync();
    // Every client's round trip: the echoes now due, and — about once a second — the figures that changed.
    this.latency?.beat(this.seats);
    // The replay files asked for: their next pieces, as the link's shares allow.
    this.files.pump(realSeconds);
    return made;
  }

  /** The server's time, ms: the host's clock, else the ticks made (what a client's budgets are kept by: src/server/budget.ts). */
  get clockMs(): number {
    return this.now ? this.now() : this.made * TICK_MS;
  }

  /** Ticks made so far (see the header): a state is of that tick, a command is for one to come. */
  get steps(): number {
    return this.made;
  }

  /**
   * The server's time in ticks: those made, and how far the next one is — as of the last `advance`, or of now for a
   * host with a clock (`ServerOptions.now`). The tick `steps + 1` is made as this reaches it.
   */
  get time(): number {
    let ahead = this.clock.alpha;
    if (this.now) ahead += (Math.max(0, this.now() - this.advancedAt) / 1000 / this.clock.dt) * this.clock.timeScale;
    return this.made + Math.min(ahead, 1);
  }

  /**
   * The latest a message handed over now may have arrived, in ticks: `time` for a host with a clock; for one without,
   * as late as the last `advance` covered — a host that wakes once a tick cannot say when between two wakes a command
   * came, and a client told it came earlier than it did would cut its lead too fine. (A host that feeds time in small
   * steps loses nothing by it.)
   */
  private get arrival(): number {
    return this.now ? this.time : this.made + Math.min(this.clock.alpha + this.span, 1);
  }

  /** One tick, now: the clients' commands (or a replay's inputs), the step, the send. */
  step(): void {
    if (this.closed) return;
    if (this.busy) throw new Error("MatchServer.step while a tick is made or a state is sent: a client reads, it never steps");
    this.busy = true;
    try {
      const playing = this.playing;
      if (playing) {
        if (playing.step(this.sim)) this.made++;
      } else {
        // (A match that began since the last tick has a tape of its own from here: src/server/match-tapes.ts.)
        this.recorder?.beforeStep();
        const commands = this.gather(this.made + 1);
        this.sim.step(commands);
        this.made++;
        this.recorder?.record(commands);
      }
      this.send();
    } finally {
      this.busy = false;
    }
    this.drain();
  }

  /**
   * The commands tick `tick` takes: of each client, those of its ticks it runs now (server/command-buffer.ts: its own,
   * on time — or late ones as they come, several in a tick; none while its soldier waits for them). A client drives
   * its own soldier; an operator's may name any other that no client is at the controls of (a debug puppet, a human
   * body left idle).
   */
  private gather(tick: number): Map<number, Command> {
    const out = this.commands;
    out.clear();
    const driven = this.driven;
    driven.clear();
    // (A seat that is held drives nothing: its body is its mode's until its client is back.)
    for (const seat of this.seats) if (seat.soldier >= 0 && !seat.away) driven.add(seat.soldier);
    // Its own soldier's are judged by the picture each was given by — no older than its link makes one (late or not) —;
    // whatever else it may drive, at the present. (A client that watches drives nobody.)
    for (const seat of this.seats) if (!seat.away) stepsTaken(seat.commands.take(tick), tick, seat.soldier, seat.operator, driven, seat.drives, out, { cap: this.rewindCap(seat), exists: this.exists });
    return out;
  }

  /** Is there a soldier `id` in the match? */
  private readonly exists = (id: number): boolean => this.sim.soldier(id) !== undefined;

  /**
   * The oldest picture `seat`'s commands are judged by (ticks: sim/rewind.ts): its link's measured delay — its median
   * round trip with bounded jitter (server/latency.ts), and the ticks its client draws behind the newest state —, the
   * sim's own cap at most. A client that says its picture was older gains nothing past its own link's delay; one not
   * measured yet is judged at the present. A host with no clock measures nothing: the sim's cap alone.
   */
  private rewindCap(seat: Seat): number {
    if (!this.latency || !this.now) return REWIND_MOST;
    const ms = seat.echoes.bound(this.now());
    return ms === null ? 0 : Math.min(REWIND_MOST, Math.ceil(ms / TICK_MS) + PICTURE_TICKS);
  }

  /** How far the frame stands between the last tick and the next, 0..1 (1 once a replay is over: the world stands). */
  get alpha(): number {
    return this.over ? 1 : this.clock.alpha;
  }

  /** Game time per real second: 1, slow motion's ½ or ¼, 0 while paused. */
  get timeScale(): number {
    return this.clock.timeScale;
  }

  /** Set the match's pace (the host's own word: a client asks with a `clock` message), and tell the clients. */
  pace(scale: number): void {
    if (!Number.isFinite(scale)) return;
    this.clock.timeScale = Math.min(MAX_SCALE, Math.max(0, scale));
    for (const seat of this.seats) this.tellPace(seat);
  }

  private tellPace(seat: Seat): void {
    const scale = this.clock.timeScale;
    if (seat.scale === scale || seat.away) return;
    seat.scale = scale;
    seat.end.send({ t: "clock", n: ++seat.sent, scale });
  }

  // ------------------------------------------------------------------ replays

  /** The match so far as a replay, when it is being recorded (`ServerOptions.record`) and can be replayed; else null. */
  replay(): Replay | null {
    return this.recorder?.replay() ?? null;
  }

  /** The match's tape so far (src/replay/tape.ts: what a file is made of), when it is being recorded and can be replayed; else null. */
  tape(): Tape | null {
    return this.recorder?.tape() ?? null;
  }

  /** How the tape stands — its length, whether it is full, why the match cannot be replayed from it —; null: the match is not recorded. */
  get taping(): TapeStatus | null {
    return this.recorder?.status ?? null;
  }

  /**
   * The match can no longer be replayed from its inputs (`why`, in a sentence): its state was written by hand — the
   * debug API's (client/replica-driver.ts `authority`). There is no tape of it from here on, and its recorder says so.
   */
  spoil(why: string): void {
    this.recorder?.spoil(why);
  }

  /** How the replay being played stands (`ServerOptions.playback`); null: a match that is played. */
  get playback(): PlaybackInfo | null {
    return this.playing?.info ?? null;
  }

  private get over(): boolean {
    return this.playing?.over === true;
  }

  /**
   * Put the head of the replay being played at recorded step `step` (nothing for a match that is played): the sim
   * jumps there by its keyframes (sim/replay-seek.ts) — at once when that is a short way; else a share of the way now
   * and the rest with the `advance`s to come, the clients' picture standing meanwhile — and every client is then sent
   * the world as it is there, whole, after a `reset`: what happened on the way is told to nobody. Asked again before
   * it has landed, it goes to the step asked for last.
   */
  seek(step: number): void {
    const playing = this.playing;
    if (!playing || this.closed || this.busy || !Number.isFinite(step)) return;
    // (Where it stands already: nothing to do, and nothing to send.)
    const to = Math.max(0, Math.min(playing.replay.steps, Math.floor(step)));
    if (!playing.seeking && to === playing.inputs.step) return;
    this.jump(to);
  }

  /** A share of a jump (`seek`): on toward `step` — or toward the step it is already on its way to — and, landed, the world afresh for every client. */
  private jump(step?: number): void {
    const playing = this.playing;
    if (!playing) return;
    this.busy = true;
    this.jumping = true;
    let landed = false;
    try {
      const clock = this.seekClock;
      if (!clock) landed = playing.seek(this.sim, step, SEEK_STEPS);
      else {
        const until = clock() + SEEK_MS;
        landed = playing.seek(this.sim, step, SEEK_SLICE);
        while (!landed && clock() < until) landed = playing.seek(this.sim, undefined, SEEK_SLICE);
      }
      if (landed) this.afresh();
    } finally {
      this.jumping = false;
      this.busy = false;
    }
    this.drain();
  }

  /** The sim stands somewhere a client's copy cannot be patched to (a jump in a replay): every client is sent it whole, after a `reset`. */
  private afresh(): void {
    this.pending = [{ type: "reset", tick: this.sim.state.tick, seq: 0, payload: { seed: this.sim.seed } }];
    for (const seat of this.seats) seat.shadow = null;
    this.clock.reset();
    this.send();
  }

  // ------------------------------------------------------------------ what clients say

  private receive(seat: Seat, message: ClientMessage): void {
    if (this.closed) return;
    // (Whatever it says, its link carries it: a page whose frames are slow answers its echoes late, and is there.)
    this.latency?.heard(seat);
    this.inbox.push([seat, message]);
    this.drain();
  }

  /** Take what waits in the inbox, and send what came of it. */
  private drain(): void {
    if (this.busy) return;
    this.busy = true;
    try {
      while (this.inbox.length > 0 && !this.closed) {
        let changed = false;
        for (const [seat, message] of this.inbox.splice(0)) changed = this.take(seat, message) || changed;
        if (changed) this.send();
        else this.answer();
      }
    } finally {
      this.busy = false;
    }
  }

  /** How a client's action is judged now (server/policy.ts). */
  private get judging(): Judging {
    return { playing: this.playing !== null, cheats: this.cheats?.() === true, harness: this.harness };
  }

  /** One message of a client's (never trusted: a malformed one is dropped). True when there is something to send for it. */
  private take(seat: Seat, taken: Taken): boolean {
    if (taken === GONE || taken === LOST) return this.people.farewell(seat, taken === LOST);
    const message = taken as ClientMessage;
    if (!isRecord(message) || !this.seats.has(seat) || seat.away) return false;
    // One that waits has one thing to say: that it is ready (to play, or to watch).
    if (seat.waiting) return message.t === "ready" ? this.people.admit(seat, message.side, message.watch === true, this.clockMs) : false;
    // One that watches commands nobody: what it holds of its states is taken, its commands are not (its actions are
    // judged as anyone's: server/policy.ts — a guest's name no soldier of its own).
    if (seat.watcher && message.t === "cmd" && (!Array.isArray(message.commands) || message.commands.length > 0)) {
      seat.refused++;
      return false;
    }
    if (message.t === "cmd") queue(seat, message, { out: this.out, playing: this.playing !== null, compensate: this.compensate, arrival: this.arrival });
    else if (message.t === "act") {
      // (A restart deals the soldiers' ids again: whoever is away is let go first, while its body is still its own.)
      const reset = isRecord(message.action) && message.action.type === "reset" && mayAct(seat, message.action as SimAction, this.sim.state, this.judging);
      if (reset) this.people.letGo();
      const acted = act(this.sim, this.seats, seat, message, this.judging, this.clockMs);
      if (reset) this.people.rewatch();
      if (acted.now || seat.answers.length < ANSWERS_MOST) seat.answers.push(acted.answer);
      // (Refused, nothing changed: its answer goes to it alone — or, past its budget, with its next state.)
      if (!acted.done && acted.now) seat.owed = true;
      return acted.done;
    } else if (message.t === "clock") this.setClock(seat, message);
    else if (message.t === "echoed") this.latency?.answered(seat, message.key);
    else if (message.t === "watch") return watchAs(seat, message, this.clockMs, this.playing ? undefined : this.sim);
    // Its team menu (server/team-change.ts): to watch, or to play for a side — not while a replay plays.
    else if (message.t === "team") return this.playing === null && this.people.change(seat, message.side, message.watch === true, this.clockMs);
    else if (message.t === "console") {
      const line = this.consoled ? consoleLine(seat, message, this.clockMs, (lines) => this.print(seat, message.seq, lines)) : null;
      if (line) this.consoled!(seat, line);
    }
    // Chat (server/chat.ts): relayed to whoever may hear it — real time, nothing of the match's (not while a replay plays).
    else if (message.t === "chat" && this.playing === null) {
      const said = relay(seat, message, { seats: this.seats, state: this.sim.state, now: this.clockMs, send: (to, line) => to.end.send({ ...line, n: ++to.sent }), sim: this.sim, hooks: this.hooks });
      if (said) this.chatted?.(seat, said);
    }
    return false;
  }

  // ------------------------------------------------------------------ the server's console

  /** What the server's console printed for client `seat`'s line `seq` goes back to it (nothing for a client that has gone). */
  print(seat: SeatView, seq: number, lines: readonly ConsoleLine[]): void {
    const own = this.own(seat);
    if (own && !this.closed) own.end.send({ t: "console", n: ++own.sent, seq, lines });
  }

  /** The server speaks to every client (its console's `say`, what it does to the match): a line of their HUD's feed. */
  say(text: string): void {
    if (this.closed) return;
    for (const seat of this.seats) seat.end.send({ t: "say", n: ++seat.sent, text });
  }

  /** The server's console speaks in every client's chat (its `say`): "Console: …". */
  sayInChat(text: string): void {
    if (this.closed) return;
    const line = consoleChat(text);
    if (line.text === "") return;
    for (const seat of this.seats) if (!seat.waiting && !seat.away) seat.end.send({ ...line, n: ++seat.sent });
  }

  /** What the server says of itself changed (its name, its cheats): every client is told it anew. */
  inform(): void {
    const server = this.info?.();
    if (!server || this.closed) return;
    for (const seat of this.seats) seat.end.send({ t: "server", n: ++seat.sent, server });
  }

  /** Put client `seat` out (a kick): its link is closed with `why`, and it leaves between two ticks. False: no such client. */
  drop(seat: SeatView, why: Closing): boolean {
    const own = this.own(seat);
    if (!own || this.closed) return false;
    own.end.close(why);
    return true;
  }

  /** Client `seat`'s round trip as the server measured it (ms; null: none — not measured yet, or the host has no clock). */
  pingOf(seat: SeatView): number | null {
    const own = this.own(seat);
    return own && this.now ? own.echoes.figure(this.now()) : null;
  }

  /** The share of the states sent to client `seat` as datagrams that it said never came (0 .. 1; 0 on a link of one stream). */
  lossOf(seat: SeatView): number {
    return this.own(seat)?.loss ?? 0;
  }

  /** The server's own record of a client, when it is one of this match's. */
  private own(seat: SeatView): Seat | null {
    return this.seats.has(seat as Seat) ? (seat as Seat) : null;
  }

  /**
   * The match again, from its first tick (the sim's `reset`: the same roster, rules and seed), on the host's own word
   * — a mode that ends and does not begin again by itself (server/dedicated.ts). Every client's player keeps its
   * place in the roster.
   */
  restart(): void {
    if (this.closed || this.busy || this.playing) return;
    // (Whoever is away is let go first, while its body is still its own: the restart deals the ids again.)
    this.people.letGo();
    const places = placesOf(this.sim, this.seats);
    this.sim.dispatch({ type: "reset" });
    deal(this.sim, places);
    this.people.rewatch();
    this.sync();
  }

  private setClock(seat: Seat, message: ClockRequest): void {
    if (!seat.operator) return;
    if (message.resync === true) this.clock.reset();
    if (message.scale !== undefined) this.pace(message.scale);
  }

  // ------------------------------------------------------------------ what clients are sent

  /**
   * Has the sim been written to behind the server's back since the last send — an action dispatched straight to it,
   * an event emitted on it (a test, the debug harness)? A field written by hand does not show here: `sync()` finds it.
   */
  get dirty(): boolean {
    return this.pending.length > 0 || this.sim.actionLog.at(-1) !== this.logged;
  }

  /** Send every client what changed since its last message, now (nothing while a tick is being made: its own send follows). */
  sync(): void {
    if (this.busy || this.closed) return;
    this.busy = true;
    try {
      this.send();
    } finally {
      this.busy = false;
    }
    this.drain();
  }

  /** Nothing changed, but answers are owed (actions refused): each client owed one is sent its state, with them. */
  private answer(): void {
    if (this.pending.length > 0) return this.send();
    const tick = this.sim.state.tick;
    for (const seat of this.seats) {
      if (!seat.owed || this.closed) continue;
      seat.owed = false;
      if (!seat.waiting) this.out.state(seat, this.stateFor(seat, NO_EVENTS), tick, this.made, this.out.rounding());
    }
  }

  private send(): void {
    const events = this.pending.length > 0 ? this.pending : NO_EVENTS;
    if (events.length > 0) this.pending = [];
    this.logged = this.sim.actionLog.at(-1);
    const tick = this.sim.state.tick;
    const step = this.made;
    const rounded = this.out.rounding();
    for (const seat of this.seats) {
      if (this.closed) return;
      seat.owed = false;
      // (One that waits was sent what anyone may know, and hears no more until its player is in the match — but how the
      // sides stand, when somebody came or went.)
      if (seat.waiting) this.people.tellSides(seat);
      // (One whose link is down is sent nothing: it has the match whole when it is back.)
      else if (!seat.away) this.out.state(seat, this.stateFor(seat, events), tick, step, rounded);
    }
  }

  // ------------------------------------------------------------------ the end

  /** The match is over: every link is closed (`why`: what its clients are told), every listener on the sim let go (whoever subscribed). */
  close(why: Closing = GOODBYE): void {
    if (this.closed) return;
    if (!this.playing && this.sim.hooks.serverStopping.size) control(this.sim, "serverStopping", { reason: why.reason });
    this.closed = true;
    this.off();
    this.sim.events.clear();
    for (const seat of [...this.seats]) {
      seat.end.close(why);
      if (this.seats.delete(seat)) this.left?.(seat, this.sim);
    }
    this.seats.clear();
    this.inbox.length = 0;
    this.pending = [];
    this.recorder = null;
  }

  /** Has it been closed? */
  get ended(): boolean {
    return this.closed;
  }
}
