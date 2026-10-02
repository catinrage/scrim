/**
 * A match's server (docs/plan principle 1, D1, D2): it owns the authoritative
 * sim — built by the match recipe (sim/recipe.ts) — and is the only thing
 * that steps it. Plain TypeScript: no DOM, no clock of its own, nothing of the
 * client. Single player runs one inside the page, behind a loopback link
 * (client/listen.ts); a headless process runs the same class (server/main.ts).
 *
 * - **Clients** join by a link's server end (`connect`: net/link.ts) and are
 *   sent the match whole (`hello`). Each sends its player's commands, stamped
 *   with its own tick, and actions (net/protocol.ts). One let in to **wait**
 *   (a server elsewhere: its client is still loading its map and its
 *   programs) is sent the match as anyone may know it and no soldier, and
 *   nothing more until it says it is ready: then its player is put in the
 *   match (`ServerOptions.seated`) and it is sent the match whole again, as
 *   that player may know it. A client that leaves is taken out between two
 *   ticks (`ServerOptions.left`).
 * - **Ticks** are made at 64 Hz from the real time whoever hosts it feeds in
 *   (`advance`: sim/fixed-step.ts): a tick takes, of every client, the oldest
 *   commands it has not taken yet (none: the sim holds that soldier's last
 *   command a while — `rules.commandHold`), steps the sim, and sends.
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
 * - **Replays**: it records the match it steps (`record`), or plays one back
 *   (`playback`: the ticks take the replay's inputs, and clients only watch).
 *
 * A message that arrives while a tick is made or a state is being sent waits
 * for that to end (a loopback's client answers inside the server's own send):
 * nothing nests, and every client hears every event in the order it happened.
 */
import { diffInto, shadowOf } from "../net/delta";
import type { LinkEnd } from "../net/link";
import { GOODBYE, type Closing } from "../net/link";
import { PROTOCOL, type ActionAnswer, type ActionMessage, type ClientMessage, type ClockRequest, type CommandsMessage, type ServerInfo, type ServerMessage, type WireEvent } from "../net/protocol";
import { refused, type SimAction } from "../sim/actions";
import type { Command } from "../sim/command";
import { FixedStep } from "../sim/fixed-step";
import { createMatch, type Match, type MatchRecipe } from "../sim/recipe";
import { ReplayPlayback, ReplayRecorder, replayProblems, type Replay, type ReplayRecipe } from "../sim/replay";
import type { Sim } from "../sim/sim";
import { clonePlain, SNAPSHOT_VERSION, type SimSnapshot } from "../sim/snapshot";
import type { SimState } from "../sim/state";
import { players } from "../sim/summons/bond";
import { Seat, SHARE_ALL, type ClientShare, type SeatInit, type SeatView, type ShareFilter } from "./seat";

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
   * its seat was made with.
   */
  readonly seated?: (seat: SeatView, sim: Sim) => number;
  /** What the server says of itself in its hello (a server elsewhere: its name, its map's hash, its players). */
  readonly info?: () => ServerInfo;
  /** How a state travels after the first: a patch against the last one sent (the default), or whole every time. */
  readonly states?: "delta" | "full";
  /** Record the match as it is stepped (sim/replay.ts): the recipe it was made from, its map by id. `replay()` gives the replay so far. */
  readonly record?: ReplayRecipe;
  /** Play this replay: every tick takes its recorded inputs, and no client commands or acts. */
  readonly playback?: Replay;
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

/** Commands of one client that may wait for their tick: more (a burst after a stall) and the oldest go, so its delay stays bounded. */
const MAX_WAITING = 4;
/** The fastest pace a client may ask for. */
const MAX_SCALE = 8;
/** Past this many logged actions the server keeps the newest half (sim/sim.ts `actionLog`): a recorder keeps its own record. */
const LOG_CAP = 4096;
const NO_EVENTS: readonly WireEvent[] = [];
/** A client's link closed: what stands in the inbox for it, so that it leaves between two ticks like everything else it does. */
const GONE = { t: "gone" } as const;
type Taken = ClientMessage | typeof GONE;

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

export class MatchServer {
  /** The authoritative sim. The server's to step: whoever else writes to it (a test, the debug harness) says so with `sync()`. */
  readonly sim: Sim;
  /** The players the match was made with, in their order (sim/recipe.ts). */
  readonly players: readonly number[];
  private readonly clock = new FixedStep();
  private readonly seats = new Set<Seat>();
  private readonly filter: ShareFilter;
  private readonly left: ServerOptions["left"];
  private readonly seated: ServerOptions["seated"];
  private readonly info: ServerOptions["info"];
  private readonly whole: boolean;
  /** Events handed out by the sim and not sent yet, in order. */
  private pending: WireEvent[] = [];
  /** Messages that arrived while a tick was made or a state sent: taken once that ends. */
  private readonly inbox: [Seat, Taken][] = [];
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
  private readonly off: () => void;

  constructor(match: Match | MatchRecipe, options: ServerOptions = {}) {
    const made = "sim" in match ? match : createMatch(match);
    this.sim = made.sim;
    this.players = made.players;
    this.filter = options.filter ?? SHARE_ALL;
    this.left = options.left;
    this.seated = options.seated;
    this.info = options.info;
    this.whole = options.states === "full";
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
    // (Whatever the client has said already waits until it has its hello: the first thing it is sent.)
    this.busy = true;
    try {
      end.onClose(() => this.leave(seat));
      end.receive((message) => this.receive(seat, message));
      const share = this.stateFor(seat);
      // (One that waits is sent the match whole again once its player is in it.)
      seat.shadow = this.whole || seat.waiting ? null : shadowOf(share.state);
      seat.scale = this.clock.timeScale;
      const info = this.info?.();
      end.send({ t: "hello", n: ++seat.sent, protocol: PROTOCOL, you: seat.soldier, operator: seat.operator, scale: seat.scale, snapshot: this.snapshotOf(share.state), ...(seat.waiting ? { waiting: true } : {}), ...(info ? { server: info } : {}) });
    } finally {
      this.busy = false;
    }
    this.drain();
    return seat;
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

  /** A state as a snapshot a replica loads (sim/snapshot.ts): a copy; nothing of the server's own waits in it. */
  private snapshotOf(state: Readonly<SimState>): SimSnapshot {
    return { version: SNAPSHOT_VERSION, map: this.sim.map.data.def.id, seed: this.sim.seed, modeOptions: { ...this.sim.modeOptions }, state: clonePlain(state) as SimState, queued: [], seq: 0 };
  }

  /** A client's link closed: it leaves once nothing is under way — between two ticks, where its soldier may be taken out. */
  private leave(seat: Seat): void {
    if (this.closed || !this.seats.has(seat)) return;
    this.inbox.push([seat, GONE]);
    this.drain();
  }

  /** The client is gone: forgotten, and whoever kept something for it told. True when that changed the match. */
  private farewell(seat: Seat): boolean {
    if (!this.seats.delete(seat)) return false;
    this.left?.(seat, this.sim);
    return this.dirty;
  }

  private follow(e: { soldierId: number; fromId: number }): void {
    // (Its `control` event tells the client: nothing more to say of it.)
    for (const seat of this.seats) if (seat.soldier === e.fromId) seat.soldier = seat.told = e.soldierId;
  }

  /** Is soldier `id` the player of another client than `seat`? */
  private taken(id: number, seat: Seat): boolean {
    for (const other of this.seats) if (other !== seat && other.soldier === id) return true;
    return false;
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
    return made;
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
          // What was done after the last step (a rule changed while it stood paused) comes with it: the end is the recorded one.
          if (player.done) for (const action of player.trailing()) this.sim.dispatch(action);
          this.check(player);
        }
      } else {
        const commands = this.gather();
        this.sim.step(commands);
        this.recorder?.record(commands);
      }
      this.send();
    } finally {
      this.busy = false;
    }
    this.drain();
  }

  /**
   * The commands this tick takes: of each client, the oldest it has waiting — for its own soldier; an operator's for
   * any soldier that is no other client's player (a puppet, a body nobody is at the controls of).
   */
  private gather(): Map<number, Command> {
    const out = this.commands;
    out.clear();
    for (const seat of this.seats) {
      const message = seat.commands.shift();
      if (!message) continue;
      seat.ack = message.tick;
      for (const [id, command] of message.commands) if (id === seat.soldier || (seat.operator && !this.taken(id, seat))) out.set(id, command);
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
  private take(seat: Seat, taken: Taken): boolean {
    if (taken === GONE) return this.farewell(seat);
    const message = taken as ClientMessage;
    if (!isRecord(message) || !this.seats.has(seat)) return false;
    // One that waits has one thing to say: that it is ready.
    if (seat.waiting) return message.t === "ready" ? this.ready(seat) : false;
    if (message.t === "cmd") this.queue(seat, message);
    else if (message.t === "act") {
      seat.answers.push(this.act(seat, message));
      return true;
    } else if (message.t === "clock") this.setClock(seat, message);
    return false;
  }

  private queue(seat: Seat, message: CommandsMessage): void {
    // Stamped with the client's tick: one that is not newer than the last is a copy or came late, and is dropped.
    if (typeof message.tick !== "number" || !(message.tick > seat.newest) || !Array.isArray(message.commands)) return;
    for (const pair of message.commands) if (!Array.isArray(pair) || !Number.isInteger(pair[0]) || !isRecord(pair[1])) return;
    seat.newest = message.tick;
    seat.commands.push(message);
    if (seat.commands.length > MAX_WAITING) seat.commands.shift();
  }

  /**
   * A waiting client is ready: its player is put in the match (`ServerOptions.seated`), and it is sent the match whole
   * as that player may know it, with who it is.
   */
  private ready(seat: Seat): boolean {
    seat.waiting = false;
    if (this.seated) seat.soldier = this.seated(seat, this.sim);
    seat.shadow = null;
    // (Said with its state, whoever it is: the client's hello named nobody.)
    seat.told = Number.NaN;
    return true;
  }

  /** May `seat` ask for `action`? An operator, anything; a guest, only what is its own and harms nobody: the kit its soldier wears. */
  private may(seat: Seat, action: SimAction): boolean {
    // (A replay's inputs are the recorded ones.)
    if (this.player) return false;
    if (seat.operator) return true;
    return isRecord(action) && action.type === "setSkin" && seat.soldier >= 0 && action.id === seat.soldier;
  }

  private act(seat: Seat, message: ActionMessage): ActionAnswer {
    const seq = typeof message.seq === "number" ? message.seq : -1;
    if (!this.may(seat, message.action)) return { seq, result: refused(message.action) };
    // A restart deals the soldiers' ids again: each client's player is where it was in the roster.
    const places = isRecord(message.action) && message.action.type === "reset" ? this.places() : null;
    try {
      return { seq, result: this.sim.dispatch(message.action) };
    } catch (err) {
      // (A debug operation may throw half way: what it did before that happened, and goes out with the state.)
      return { seq, error: err instanceof Error ? err.message : String(err) };
    } finally {
      if (places) this.deal(places);
    }
  }

  /** Where each client's player stands in the roster (-1: it has none). */
  private places(): Map<Seat, number> {
    const roster = players(this.sim.state);
    const out = new Map<Seat, number>();
    for (const seat of this.seats) out.set(seat, seat.soldier < 0 ? -1 : roster.findIndex((s) => s.id === seat.soldier));
    return out;
  }

  /** After a restart: each client's player is the soldier at its place in the roster (its next state says so, if that is another). */
  private deal(places: ReadonlyMap<Seat, number>): void {
    const roster = players(this.sim.state);
    for (const [seat, place] of places) if (place >= 0) seat.soldier = roster[place]?.id ?? -1;
  }

  /**
   * The match again, from its first tick (the sim's `reset`: the same roster, rules and seed), on the host's own word
   * — a mode that ends and does not begin again by itself (server/dedicated.ts). Every client's player keeps its
   * place in the roster.
   */
  restart(): void {
    if (this.closed || this.busy || this.player) return;
    const places = this.places();
    this.sim.dispatch({ type: "reset" });
    this.deal(places);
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

  private send(): void {
    const events = this.pending.length > 0 ? this.pending : NO_EVENTS;
    if (events.length > 0) this.pending = [];
    this.logged = this.sim.actionLog.at(-1);
    const tick = this.sim.state.tick;
    for (const seat of this.seats) {
      if (this.closed) return;
      // (One that waits was sent what anyone may know, and hears no more until its player is in the match.)
      if (seat.waiting) continue;
      const share = this.stateFor(seat, events);
      const answers = seat.answers.length > 0 ? seat.answers : undefined;
      if (answers) seat.answers = [];
      // Who it is, when the server made it someone else (its player came in; a restart dealt the ids again).
      const you = seat.soldier === seat.told ? undefined : seat.soldier;
      seat.told = seat.soldier;
      const more = { ...(answers ? { answers } : {}), ...(you !== undefined ? { you } : {}) };
      if (seat.shadow === null) {
        if (!this.whole) seat.shadow = shadowOf(share.state);
        seat.end.send({ t: "state", n: ++seat.sent, tick, ack: seat.ack, snapshot: this.snapshotOf(share.state), events: share.events, ...more });
        continue;
      }
      const patch = diffInto(seat.shadow, share.state);
      if (patch === null && share.events.length === 0 && !answers && you === undefined) continue;
      seat.end.send({ t: "state", n: ++seat.sent, tick, ack: seat.ack, patch, events: share.events, ...more });
    }
  }

  // ------------------------------------------------------------------ the end

  /** The match is over: every link is closed (`why`: what its clients are told), every listener on the sim let go (whoever subscribed). */
  close(why: Closing = GOODBYE): void {
    if (this.closed) return;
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
