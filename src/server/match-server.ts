/**
 * A match's server (docs/plan principle 1, D1, D2): it owns the authoritative
 * sim — built by the match recipe (sim/recipe.ts) — and is the only thing
 * that steps it. Plain TypeScript: no DOM, no clock of its own, nothing of the
 * client. Single player runs one inside the page, behind a loopback link
 * (client/listen.ts); a headless process will run the same class.
 *
 * - **Clients** join by a link's server end (`connect`: net/link.ts) and are
 *   sent the match whole (`hello`). Each sends its player's commands, every
 *   one stamped with the tick it is for, and actions (net/protocol.ts).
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
 *   sandbox panel, the debug harness), a guest does not. The answer goes back
 *   with the state that shows it.
 * - **The clock** is the server's: slow motion and pause are requests it
 *   honours from an operator.
 * - **Replays**: it records the match it steps (`record`), or plays one back
 *   (`playback`: the ticks take the replay's inputs, and clients only watch).
 *
 * A message that arrives while a tick is made or a state is being sent waits
 * for that to end (a loopback's client answers inside the server's own send):
 * nothing nests, and every client hears every event in the order it happened.
 */
import { diffInto, shadowOf } from "../net/delta";
import type { LinkEnd } from "../net/link";
import { PROTOCOL, REPEATS_MOST, type ActionAnswer, type ActionMessage, type ClientMessage, type ClockRequest, type CommandsMessage, type ServerMessage, type TickCommands, type WireEvent } from "../net/protocol";
import { refused } from "../sim/actions";
import type { Command } from "../sim/command";
import { FixedStep } from "../sim/fixed-step";
import { createMatch, type Match, type MatchRecipe } from "../sim/recipe";
import { ReplayPlayback, ReplayRecorder, replayProblems, type Replay, type ReplayRecipe } from "../sim/replay";
import type { Sim } from "../sim/sim";
import { clonePlain, SNAPSHOT_VERSION, type SimSnapshot } from "../sim/snapshot";
import type { SimState } from "../sim/state";
import { Seat, SHARE_ALL, type ClientShare, type SeatInit, type SeatView, type ShareFilter } from "./seat";

export interface ServerOptions {
  /** What each client is sent of the whole (server/seat.ts); default: everything. */
  readonly filter?: ShareFilter;
  /** A client has left (its link closed, or the match ended): whoever keeps something for each client — a filter's memory of what its player knows — lets it go. */
  readonly left?: (seat: SeatView) => void;
  /** How a state travels after the first: a patch against the last one sent (the default), or whole every time. */
  readonly states?: "delta" | "full";
  /** Record the match as it is stepped (sim/replay.ts): the recipe it was made from, its map by id. `replay()` gives the replay so far. */
  readonly record?: ReplayRecipe;
  /** Play this replay: every tick takes its recorded inputs, and no client commands or acts. */
  readonly playback?: Replay;
  /**
   * Real time, ms, for a host that has a clock (a server process: `performance.now`). The server never steps by it —
   * `advance` is told the time that passed — but with it a command that arrives between two calls of `advance` is
   * known to have arrived then, not at the last call (`time`: what a client steers its clock by).
   */
  readonly now?: () => number;
}

/** How a replay being played stands. */
export interface PlaybackInfo {
  /** Steps played so far, of `steps`. */
  readonly step: number;
  readonly steps: number;
  /** Every recorded step has been played: the world stands still. */
  readonly over: boolean;
  /** The first step after which the state's hash was not the recorded one (-1: none so far). */
  readonly differsAt: number;
  /** Why it may not play as it was recorded (another build's, other content's); none: []. */
  readonly problems: readonly string[];
}

/** The fastest pace a client may ask for. */
const MAX_SCALE = 8;
/** Past this many logged actions the server keeps the newest half (sim/sim.ts `actionLog`): a recorder keeps its own record. */
const LOG_CAP = 4096;
const NO_EVENTS: readonly WireEvent[] = [];
const NO_REPEATS: readonly TickCommands[] = [];

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** Is `v` a tick's commands as a message carries them: pairs of a soldier's id and a record? (What the record holds is the sim's to check.) */
function isCommands(v: unknown): v is TickCommands {
  if (!Array.isArray(v)) return false;
  for (const pair of v) if (!Array.isArray(pair) || !Number.isInteger(pair[0]) || !isRecord(pair[1])) return false;
  return true;
}

export class MatchServer {
  /** The authoritative sim. The server's to step: whoever else writes to it (a test, the debug harness) says so with `sync()`. */
  readonly sim: Sim;
  /** The players the match was made with, in their order (sim/recipe.ts). */
  readonly players: readonly number[];
  private readonly clock = new FixedStep();
  private readonly seats = new Set<Seat>();
  private readonly filter: ShareFilter;
  private readonly left: ((seat: SeatView) => void) | undefined;
  private readonly whole: boolean;
  /** Events handed out by the sim and not sent yet, in order. */
  private pending: WireEvent[] = [];
  /** Messages that arrived while a tick was made or a state sent: taken once that ends. */
  private readonly inbox: [Seat, ClientMessage][] = [];
  /** A tick is being made, a state sent or a message taken: nothing nests in it. */
  private busy = false;
  private closed = false;
  private recorder: ReplayRecorder | null = null;
  private readonly player: ReplayPlayback | null = null;
  private readonly problems: readonly string[] = [];
  private differsAt = -1;
  /** The last entry of the sim's action log a send has covered (`dirty`). */
  private logged: unknown;
  private nextSeat = 1;
  private readonly commands = new Map<number, Command>();
  /** The soldiers a client is at the controls of, this tick (reused). */
  private readonly driven = new Set<number>();
  /** Ticks made so far: the clock both ends speak of (net/protocol.ts). It never goes back. */
  private made = 0;
  private readonly now: (() => number) | undefined;
  /** The host's clock at the last `advance` (`ServerOptions.now`). */
  private advancedAt = 0;
  private readonly off: () => void;

  constructor(match: Match | MatchRecipe, options: ServerOptions = {}) {
    const made = "sim" in match ? match : createMatch(match);
    this.sim = made.sim;
    this.players = made.players;
    this.filter = options.filter ?? SHARE_ALL;
    this.left = options.left;
    this.whole = options.states === "full";
    this.now = options.now;
    this.advancedAt = this.now?.() ?? 0;
    // (Right after the match is made: what is logged from here on is recorded.)
    if (options.record) this.recorder = new ReplayRecorder(this.sim, options.record);
    if (options.playback) {
      this.player = new ReplayPlayback(options.playback);
      this.problems = replayProblems(options.playback);
    }
    this.logged = this.sim.actionLog.at(-1);
    // Every event the sim hands out, with its stamp, for the next send; a body taken over takes its player's seat along.
    this.off = this.sim.events.onAny((type, payload, stamp) => {
      this.pending.push({ type, tick: stamp.tick, seq: stamp.seq, payload });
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
    const seat = new Seat(this.nextSeat++, end, init);
    this.seats.add(seat);
    end.onClose(() => this.leave(seat));
    end.receive((message) => this.receive(seat, message));
    const share = this.stateFor(seat);
    seat.shadow = this.whole ? null : shadowOf(share.state);
    seat.scale = this.clock.timeScale;
    end.send({ t: "hello", n: ++seat.sent, protocol: PROTOCOL, you: seat.soldier, operator: seat.operator, scale: seat.scale, snapshot: this.snapshotOf(share.state), step: this.made });
    return seat;
  }

  /** How a client's commands have been arriving (server/command-buffer.ts: tests, a net graph on the server's side); undefined: no such client. */
  commandsOf(seat: SeatView): Pick<Seat["commands"], "ack" | "held" | "late" | "copies" | "refused" | "depth"> | undefined {
    return this.seats.has(seat as Seat) ? (seat as Seat).commands : undefined;
  }

  /** How many clients are joined. */
  get clients(): number {
    return this.seats.size;
  }

  /**
   * What client `seat` may have of the match now: the state, and of `events` those it may hear. The one seam the
   * per-client filter sits in (server/seat.ts): everything today.
   */
  stateFor(seat: SeatView, events: readonly WireEvent[] = NO_EVENTS): ClientShare {
    return this.filter(seat, { state: this.sim.state, events }, this.sim);
  }

  /** A state as a snapshot a replica loads (sim/snapshot.ts): a copy; nothing of the server's own waits in it. */
  private snapshotOf(state: Readonly<SimState>): SimSnapshot {
    return { version: SNAPSHOT_VERSION, map: this.sim.map.data.def.id, seed: this.sim.seed, modeOptions: { ...this.sim.modeOptions }, state: clonePlain(state) as SimState, queued: [], seq: 0 };
  }

  private leave(seat: Seat): void {
    if (this.seats.delete(seat)) this.left?.(seat);
  }

  private follow(e: { soldierId: number; fromId: number }): void {
    for (const seat of this.seats) if (seat.soldier === e.fromId) seat.soldier = e.soldierId;
  }

  // ------------------------------------------------------------------ time

  /**
   * `realSeconds` have passed: the ticks now due are made (sim/fixed-step.ts: none while paused, fewer in slow motion,
   * eight at most). `beforeTick` is called before each one: where a client in the same process hands in the commands
   * of exactly that tick (client/replica-driver.ts). Returns the ticks made.
   */
  advance(realSeconds: number, beforeTick?: () => void): number {
    if (this.closed) return 0;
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
    if (this.now) this.advancedAt = this.now();
    return made;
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

  /** One tick, now: the clients' commands (or a replay's inputs), the step, the send. */
  step(): void {
    if (this.closed) return;
    if (this.busy) throw new Error("MatchServer.step while a tick is made or a state is sent: a client reads, it never steps");
    this.busy = true;
    try {
      const player = this.player;
      if (player) {
        const inputs = player.next();
        if (inputs) {
          this.sim.step(inputs.commands, inputs.actions);
          this.made++;
          // What was done after the last step (a rule changed while it stood paused) comes with it: the end is the recorded one.
          if (player.done) for (const action of player.trailing()) this.sim.dispatch(action);
          this.check(player);
        }
      } else {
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
   * The commands tick `tick` takes: of each client, those it stamped for that tick. A client drives its own soldier;
   * an operator's may name any other that no client is at the controls of (a debug puppet, a human body left idle).
   */
  private gather(tick: number): Map<number, Command> {
    const out = this.commands;
    out.clear();
    const driven = this.driven;
    driven.clear();
    for (const seat of this.seats) if (seat.soldier >= 0) driven.add(seat.soldier);
    for (const seat of this.seats) {
      const commands = seat.commands.take(tick);
      if (!commands) continue;
      for (const [id, command] of commands) if (id === seat.soldier || (seat.operator && !driven.has(id))) out.set(id, command);
    }
    return out;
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
    if (seat.scale === scale) return;
    seat.scale = scale;
    seat.end.send({ t: "clock", n: ++seat.sent, scale });
  }

  // ------------------------------------------------------------------ replays

  /** The match so far as a replay, when it is being recorded (`ServerOptions.record`); else null. */
  replay(): Replay | null {
    return this.recorder?.replay() ?? null;
  }

  /** How the replay being played stands (`ServerOptions.playback`); null: a match that is played. */
  get playback(): PlaybackInfo | null {
    const p = this.player;
    return p ? { step: p.step, steps: p.replay.steps, over: p.done, differsAt: this.differsAt, problems: this.problems } : null;
  }

  private get over(): boolean {
    return this.player?.done === true;
  }

  private check(player: ReplayPlayback): void {
    if (this.differsAt >= 0) return;
    const { hashEvery, hashes, steps, final } = player.replay;
    const step = player.step;
    if (step % hashEvery === 0 && this.sim.stateHash() !== hashes[step / hashEvery - 1]) this.differsAt = step;
    else if (step === steps && this.sim.stateHash() !== final) this.differsAt = step;
  }

  // ------------------------------------------------------------------ what clients say

  private receive(seat: Seat, message: ClientMessage): void {
    if (this.closed) return;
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
      }
    } finally {
      this.busy = false;
    }
  }

  /** One message of a client's (never trusted: a malformed one is dropped). True when there is something to send for it. */
  private take(seat: Seat, message: ClientMessage): boolean {
    if (!isRecord(message) || !this.seats.has(seat)) return false;
    if (message.t === "cmd") this.queue(seat, message);
    else if (message.t === "act") {
      seat.answers.push(this.act(seat, message));
      return true;
    } else if (message.t === "clock") this.setClock(seat, message);
    return false;
  }

  private queue(seat: Seat, message: CommandsMessage): void {
    // (A replay's inputs are the recorded ones: nobody's commands wait.)
    if (this.player || !Number.isSafeInteger(message.tick) || !isCommands(message.commands)) return;
    const back = message.back;
    if (back !== undefined && (!Array.isArray(back) || back.length > REPEATS_MOST || !back.every(isCommands))) return;
    // Kept under the tick each is stamped for, and taken as that tick is made (server/command-buffer.ts).
    seat.commands.put(message.tick, message.commands, back ?? NO_REPEATS, this.time);
  }

  private act(seat: Seat, message: ActionMessage): ActionAnswer {
    const seq = typeof message.seq === "number" ? message.seq : -1;
    // A replay's inputs are the recorded ones, and a guest does not run the match.
    if (!seat.operator || this.player) return { seq, result: refused(message.action) };
    try {
      return { seq, result: this.sim.dispatch(message.action) };
    } catch (err) {
      // (A debug operation may throw half way: what it did before that happened, and goes out with the state.)
      return { seq, error: err instanceof Error ? err.message : String(err) };
    }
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

  private send(): void {
    const events = this.pending.length > 0 ? this.pending : NO_EVENTS;
    if (events.length > 0) this.pending = [];
    this.logged = this.sim.actionLog.at(-1);
    const tick = this.sim.state.tick;
    const step = this.made;
    for (const seat of this.seats) {
      if (this.closed) return;
      const share = this.stateFor(seat, events);
      const answers = seat.answers.length > 0 ? seat.answers : undefined;
      if (answers) seat.answers = [];
      const patch = seat.shadow === null ? null : diffInto(seat.shadow, share.state);
      if (seat.shadow !== null && patch === null && share.events.length === 0 && !answers) continue;
      // How its commands have been arriving, with every state it is sent (what it steers its clock by).
      const buffer = seat.commands;
      const arrived = buffer.report();
      const timing = { step, ack: buffer.ack, held: buffer.held, ...(arrived ? { of: arrived.of, lead: arrived.lead } : {}) };
      if (seat.shadow === null) {
        if (!this.whole) seat.shadow = shadowOf(share.state);
        seat.end.send({ t: "state", n: ++seat.sent, tick, ...timing, snapshot: this.snapshotOf(share.state), events: share.events, ...(answers ? { answers } : {}) });
        continue;
      }
      seat.end.send({ t: "state", n: ++seat.sent, tick, ...timing, patch, events: share.events, ...(answers ? { answers } : {}) });
    }
  }

  // ------------------------------------------------------------------ the end

  /** The match is over: every link is closed, every listener on the sim let go (whoever subscribed). */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.off();
    this.sim.events.clear();
    for (const seat of [...this.seats]) seat.end.close();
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
