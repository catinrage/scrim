import { closeAddons } from "./addons";
/**
 * The game's sim as a replica of a server's (docs/plan principle 1, D1, D2):
 * the `SimDriver` (client/driver.ts) of a game whose match is stepped by a
 * `MatchServer` at the other end of a link (net/link.ts). The client's `Sim`
 * is never stepped. It is loaded from the server's states — the first whole,
 * the rest patched in place (net/replica.ts) — and re-emits the server's
 * events through its own emitter, in order, once each, with the stamps the
 * server gave them: every client system, the UI and the audio run on it as
 * they ran on a sim stepped in the page.
 *
 * What the game does goes the other way: the commands of each tick and every
 * action (`ctx.dispatch`) are sent to the server, and so is what the game
 * asks of the clock (slow motion, pause): requests the server honours from
 * its operator.
 *
 * **A server in this process** (single player: `ReplicaOptions.server`, made
 * by client/listen.ts) is paced by the frame that shows it, tick by tick:
 * before each tick the game's commands for exactly that tick are sampled and
 * sent, the server steps, and its state and events are here before the frame
 * goes on. Nothing waits: a command sampled in a frame is in the picture of
 * that frame, as it was when the sim was stepped in the page, and an action
 * is answered before `dispatch` returns. That was decided by measurement
 * against predicting the local soldier (tools/loopback-bench.ts).
 *
 * **A link that takes time** (`ReplicaOptions.timed`: a server elsewhere —
 * a socket — or a loopback with latency, where the server is in this process
 * all the same) is the same driver keeping time of its own
 * (client/net/timeline.ts): the server's states wait as they arrive and are
 * shown at the server's beat, a little behind it; each tick's commands are
 * stamped for the server tick they are meant for, ahead of it, and sent with
 * the last few repeated; and the player's own soldier is predicted, so it
 * answers at once. With no delay and a server in this process none of it
 * runs: the frame, the picture and their cost are as they were.
 *
 * On such a link an action's answer is not known when `dispatch` returns
 * (`undefined`): whoever needs it asks by `request`, and hears it when the
 * server's word is shown. A server elsewhere lets the client in to wait
 * (`waiting`): its player is put in the match once the game says it is shown
 * (`enter`: the ready step), and the server says who it is (`you`, as it
 * changes). Lag compensation is the server's (sim/rewind.ts): each command
 * message says which tick the player's picture showed (`seen`).
 *
 * **States that come as datagrams** (a link whose unreliable lane is one of
 * its own: net/protocol.ts) may be lost, late or out of order: each is held
 * against what the replica has taken so far (net/chain.ts) — taken, kept
 * until the state it stands to is here, or dropped — and the commands say
 * what was taken (`have`, `heard`), so that the server makes the next state
 * against it.
 *
 * **A link that drops** (a server elsewhere that holds seats: net/protocol.ts
 * "A seat outlives its link"). The hello's word and the time the seat is
 * held are kept (`word`, `hold`), and how long the server has said nothing
 * (`quiet`). Whoever made the link gives the driver another (`relink`:
 * client/join/join.ts), and the server's hello there is taken into the same
 * replica — the game's systems stay on it —: the state whole, the timeline
 * and the prediction from the start again, and a `reset` to the replica's
 * listeners, as after any jump: everything local starts afresh
 * (client/match-follow.ts), nothing glides from where it was.
 *
 * **One that watches** (the server's word: `watch`, with the side it watches
 * with) samples and sends no commands — but, where its states come as
 * datagrams, what it holds of them.
 *
 * (A server elsewhere without `timed` is a link that delivers at once, in
 * tests: states are shown as they arrive, and each tick's commands are
 * stamped for the tick after the last one shown.)
 */
import type { WatchAsk } from "../sim/perception/watch";
import { Chain } from "../net/chain";
import type { Lane, LaneStats, LinkEnd } from "../net/link";
import { LATENCY_NONE, PROTOCOL, type ClientMessage, type CommandsMessage, type ServerMessage, type SidesInfo, type StateMessage, type WireEvent } from "../net/protocol";
import { applyState, hearEvents, loadWhole, ReplicaSim } from "../net/replica";
import type { ActionResult, Answer, Dispatch, Request, SimAction } from "../sim/actions";
import type { Command } from "../sim/command";
import { FixedStep } from "../sim/fixed-step";
import type { TapeStatus } from "../replay/recorder";
import type { Tape } from "../replay/tape";
import type { Replay } from "../sim/replay";
import type { PlaybackInfo } from "../sim/replay-seek";
import type { CommandSet, Sim } from "../sim/sim";
import type { SimEvents, SimView } from "../sim/view";
import { SERVERS_TAPE, WRITTEN_BY_HAND, type SimDriver } from "./driver";
import { Prediction, type OwnPose, type Said } from "./net/prediction";
import type { AheadPose } from "./net/prediction-stand-ins";
import { linkTrouble, type LinkTrouble } from "./net/link-trouble";
import { Timeline, type NetStats, type TimelineHost } from "./net/timeline";
import { Asks } from "./replica-asks";
import { PREDICTED } from "./net/prediction-events";
import { ServerConsole } from "./net/server-console";
import { ChatInbox } from "./net/chat-inbox";
import { VoteInbox } from "./net/vote-inbox";
import { TapeFetches } from "./net/tape-fetch";
import type { ListenServer, ReplicaOptions } from "./replica-options";

export { PREDICTED } from "./net/prediction-events";
export type { ListenServer, ReplicaOptions } from "./replica-options";

/** What the team menu's ask is answered while the client has no seat to change (it waits to be let in, or has left). */
const NOT_YET = "You are not in the match: there is nothing to change.";

/** With `watch`: every one of the first states is checked, then one in this many. */
const WATCH_ALL = 48;
const WATCH_EVERY = 8;

const WRITTEN =
  "The game's sim was written to. It is a replica of its server's (client/replica-driver.ts): what is written into it is overwritten by the server's next state, or left wrong. " +
  "A test sets its scene in the sim that is stepped — `game.authority` (its soldiers, its `step`, sim functions handed it) — and the game asks for a change by action (`dispatch`).";

export class ReplicaDriver implements SimDriver {
  private replica: ReplicaSim | null = null;
  /** The soldier the server says this client's player is (-1: none — it watches, or waits), and whether it runs the match. */
  you = -1;
  operator = false;
  /** The server let the client in to wait (net/protocol.ts `HelloMessage.waiting`): its player is put in the match once it says it is ready (`enter`). */
  waiting = false;
  /**
   * How the server's match's sides stand, as it last said while this client waits (`SimDriver.sides`: the team pick) —
   * with `refused`, why the side asked for was not given: the client waits on. Null: it said nothing of them.
   */
  sides: (SidesInfo & { readonly refused?: string }) | null = null;
  /** How often the server has said how the sides stand (whoever shows them sees a new word by it). */
  sidesSaid = 0;
  /**
   * Every player's round trip as the server measured it (`SimDriver.latency`: server/latency.ts), by soldier: whole
   * milliseconds, or `LATENCY_AWAY`. Empty: the server said none (it has no clock: a match stepped in this page).
   */
  readonly latency = new Map<number, number>();
  /** How often the server has said them (whoever prints them sees a new word by it). */
  latencySaid = 0;
  /** The word to come back with should the link drop, and how long the server holds the seat (s); null: it holds none. Never shown, never logged. */
  word: string | null = null;
  hold = 0;
  /** It watches, by the server's word: the side it watches with (-1: none). Undefined: it plays, or waits. */
  watch: number | undefined = undefined;
  /** How often the match came back whole on another link (`relink`). */
  resumes = 0;
  /**
   * The link dropped and whoever made it is coming back on another (client/join/join.ts): since when (ms on the
   * driver's clock), and how long the server holds the seat (s). Null: the link is up.
   */
  reconnecting: { readonly since: number; readonly hold: number } | null = null;
  /** Optional immediate-retry hook wired by `joinServer` when auto-reconnecting with a hold token. */
  onReconnectNow: (() => void) | null = null;
  /** The player asked to watch (`enter`): told that it watches all the same, it watches by its own wish — not one who came late. */
  private askedToWatch = false;
  /** The team menu's asks (`change`), as the server answered them (`SimDriver.team`). */
  readonly team = { pending: false, refused: null as string | null, said: 0 };
  /** The last change asked was to watch (null: none is on its way): what `askedToWatch` is once the server takes it. */
  private changeWatch: boolean | null = null;
  /** Who hears the answer to the changes on their way, in the order they were asked. */
  private readonly changeAnswers: ((refused: string | null) => void)[] = [];
  /** When the server was last heard (ms on the driver's clock), and whether it speaks all along (it sent an echo: then silence is news). */
  private heardAt = 0;
  private spoken = false;
  /** The server's console, as this client reaches it (`SimDriver.admin`: client/net/server-console.ts): a line run there, what it said to everyone. */
  readonly admin: ServerConsole;
  /** Chat with the server (`SimDriver.chat`: client/net/chat-inbox.ts): what the player says, the lines it may read. */
  readonly chat: ChatInbox;
  /** End-of-match map & mode vote (`SimDriver.vote`: client/net/vote-inbox.ts). */
  readonly vote: VoteInbox;
  /** The replay files the server sends this client, put together as they come (`SimDriver.fetches`: client/net/tape-fetch.ts). */
  readonly fetches = new TapeFetches();
  /** The tick of its last commands a server tick took (net/protocol.ts `StateMessage.ack`). */
  ack = -1;
  /** The server's count of its ticks, as of the last state shown (net/protocol.ts `step`): the next tick's commands are stamped one more. */
  step = 0;
  /** The match's pace, as the server last said it. */
  private scale = 1;
  /** The client's own ticks, with a server elsewhere: one tick's commands sent for each. */
  private readonly loop = new FixedStep();
  /** The last tick it sent commands for (a tick's commands are sent once). */
  private sentFor = 0;
  /** Messages taken from the server on the reliable lane (they are numbered). */
  private seen = 0;
  /** The states taken, and their events (net/chain.ts): what a state that comes as a datagram is held against. */
  private chain = new Chain();
  /** The last state came as a datagram: the commands say what the replica holds (`CommandsMessage.have`). */
  private acking = false;
  /** The number of the state the replica shows (net/protocol.ts `StateMessage.count`; the hello's is 0): tests hold the replica against what the server kept for that state. */
  shown = 0;
  /** A message is being applied: one that arrives meanwhile waits its turn. */
  private applying = false;
  private readonly inbox: [ServerMessage, Lane][] = [];
  /** The first thing that went wrong applying the server's word (a listener that threw), until the game's own call is told. */
  private failed: { readonly error: unknown } | null = null;
  /** The actions asked of the server, and their answers (client/replica-asks.ts). */
  private readonly asks = new Asks();
  /** Server ticks shown since the last `advance` (a server elsewhere). */
  private arrived = 0;
  /** The authoritative sim was handed out: whoever holds it may write to it, so every frame looks for what changed. */
  private touched = false;
  /** `sync` has run since the last `advance` (the game's own, at its frame's start): the frame's ticks need not look again. */
  private synced = false;
  /** The replica's hash as the last state left it, when it is watched (`ReplicaOptions.watch`); null: not taken. */
  private sealed: number | null = null;
  private ended = false;
  /** On a link that takes time: the driver's own time (made as the hello arrives); null: nothing waits. */
  private timeline: Timeline | null = null;
  private readonly timed: boolean;
  private readonly now: () => number;
  /** Called before a state of a new tick is shown, on a link that takes time (`SimDriver.capture`: the game's interpolation). */
  capture: (() => void) | null = null;
  /** What samples a tick's commands, while a frame runs. */
  private sample: (() => CommandSet) | null = null;
  /** The timeline's hands on this driver (client/net/timeline.ts `TimelineHost`): made once. */
  private readonly host: TimelineHost;

  constructor(
    private readonly link: LinkEnd<ClientMessage, ServerMessage>,
    private readonly o: ReplicaOptions,
  ) {
    this.timed = o.timed === true;
    this.now = o.now ?? (() => performance.now());
    const driver = this;
    this.host = {
      get you() {
        return driver.you;
      },
      // (One that watches is at nobody's controls: its ticks pass unsampled, as one's that waits.)
      get waiting() {
        return driver.waiting || driver.watch !== undefined;
      },
      capture: () => this.capture?.(),
      // (A listener that throws stops no state from being shown: the game's own call is told once the frame is whole.)
      show: (message) => {
        try {
          this.show(message);
        } catch (error) {
          this.failed ??= { error };
        }
      },
      commands: () => this.sample!(),
      send: (message) => this.link.send(this.acked(message), "unreliable"),
      hear: (said) => this.hearOwn(said),
    };
    this.admin = new ServerConsole((message) => this.link.send(message));
    this.chat = new ChatInbox((message) => this.link.send(message));
    this.vote = new VoteInbox((message) => this.link.send(message));
    link.receive((message, lane) => this.take(message, lane));
  }

  /** The replica. Throws before the server's hello has arrived (a game is made once it has) — with what was wrong with the hello, when it came and could not be taken. */
  get sim(): Sim {
    if (!this.replica) {
      this.rethrow();
      throw new Error("ReplicaDriver: no hello from the server yet");
    }
    return this.replica;
  }

  /** Has the server's hello arrived? */
  get joined(): boolean {
    return this.replica !== null;
  }

  /** Is the link to the server open (false once the driver is closed, or the server has gone)? */
  get linked(): boolean {
    return this.link.open;
  }

  /** How long the server has said nothing (`SimDriver.quiet`), ms: 0 until it has shown that it speaks all along, and while this client waits to be let in. */
  get quiet(): number {
    return this.spoken && !this.waiting && !this.ended && this.replica ? Math.max(0, this.now() - this.heardAt) : 0;
  }

  /** How the link stands (`SimDriver.trouble`: client/net/link-trouble.ts); null: it is up. */
  trouble(): LinkTrouble | null {
    if (this.ended) return null;
    const r = this.reconnecting;
    return linkTrouble(this.quiet, r ? { ms: this.now() - r.since, holdS: r.hold } : null);
  }

  /** Immediately attempt reconnect when auto-reconnecting with a hold token (`SimDriver.reconnectNow`). */
  reconnectNow(): void {
    if (!this.ended && this.reconnecting) this.onReconnectNow?.();
  }

  /** It watches, by the server's word (`SimDriver.watcher`): with which side, and whether it came late and plays once its mode lets it in. */
  get watcher(): { readonly side: number; readonly waits: boolean } | null {
    return this.watch === undefined ? null : { side: this.watch, waits: !this.askedToWatch };
  }

  /**
   * The link dropped, and the client is back on another (see the header): the server's hello follows there — its
   * messages are numbered from the start again, and nothing that waited on the old link is owed.
   */
  relink(): void {
    this.seen = 0;
    this.inbox.length = 0;
    this.chain = new Chain();
    this.acking = false;
    this.sentFor = 0;
    this.asks.clear();
    this.heardAt = this.now();
    this.reconnecting = null;
    this.vote.clear();
  }

  get view(): SimView {
    return this.sim;
  }

  get events(): SimEvents {
    return this.sim.events;
  }

  get alpha(): number {
    if (this.timeline) return this.timeline.alpha;
    return this.o.server ? this.o.server.alpha : this.loop.alpha;
  }

  /** The driver shows its states on a timeline of its own, and calls `capture` before each new tick's (`SimDriver.buffered`). */
  get buffered(): boolean {
    return this.timed;
  }

  /** The player's own soldier as the picture draws it, when it is predicted (`SimDriver.own`); null: as any other body. */
  get own(): OwnPose | null {
    return this.timeline?.own ?? null;
  }

  /** What the picture draws ahead of the world besides it: what the player's hands threw (`SimDriver.ahead`); null: nothing. */
  get ahead(): ReadonlyMap<number, AheadPose> | null {
    return this.timeline?.ahead ?? null;
  }

  /** How the link is doing (`SimDriver.net`); null: nothing waits on it. */
  net(): NetStats | null {
    const stats = this.timeline?.stats() ?? null;
    // What the link says of its unreliable lane, where it has one of its own: what it travels on, and what was lost.
    const lane = stats ? this.link.lane?.() : undefined;
    if (stats && lane?.datagrams) {
      stats.lane = "datagram";
      stats.lossIn = lane.lossIn;
      stats.lossOut = lane.lossOut;
    }
    return stats;
  }

  /** The driver's own time on a link that takes time (tests, a measuring tool); null: nothing waits. */
  get timing(): Timeline | null {
    return this.timeline;
  }

  get timeScale(): number {
    return this.scale;
  }

  /** Ask the server for another pace (1, slow motion's ½ or ¼, 0: paused): it is the match's once the server says so. (Its operator's to ask: nobody else is heard.) */
  set timeScale(scale: number) {
    if (scale === this.scale || this.ended || !this.operator) return;
    this.link.send({ t: "clock", tick: this.step, scale });
  }

  /**
   * The server's sim, when it is in this process and this client runs its match (`SimDriver.authority`: an operator's
   * — a guest of a server in its own process reads its replica, as a guest elsewhere does). Handed out to be written
   * to (`writing`), every frame from here on looks for what was written.
   */
  authority(writing = true): Sim | undefined {
    const server = this.o.server;
    if (!server || !this.operator) return undefined;
    if (writing) {
      this.touched = true;
      // Whatever is written there is in no input: the match's tape is lost, and says so.
      server.spoil?.(WRITTEN_BY_HAND);
    }
    return server.sim;
  }

  /** The server in this process (tests; undefined: it is elsewhere). */
  get server(): ListenServer | undefined {
    return this.o.server;
  }

  /** The match's server is elsewhere (`SimDriver.remote`). */
  get remote(): boolean {
    return this.o.server === undefined;
  }

  advance(realSeconds: number, commands: () => CommandSet): number {
    if (this.ended) return 0;
    const server = this.o.server;
    let made: number;
    if (this.timed) made = this.keepTime(realSeconds, commands);
    else if (server) {
      if (!this.synced) this.sync();
      this.synced = false;
      made = server.advance(realSeconds, () => this.send(commands()));
    } else {
      const ticks = this.loop.advance(realSeconds);
      for (let i = 0; i < ticks; i++) this.send(commands());
      made = this.arrived;
    }
    this.arrived = 0;
    this.rethrow();
    return made;
  }

  /** A frame on a link that takes time (client/net/timeline.ts): the states now due are shown, the ticks now due sampled and sent. */
  private keepTime(realSeconds: number, commands: () => CommandSet): number {
    // Real time passes for a server in this process and for its link, which hands over what is due (a socket's
    // messages came by themselves): their states wait in the timeline.
    if (this.o.pass) {
      if (!this.synced) this.sync();
      this.synced = false;
      this.o.pass(realSeconds);
    }
    const timeline = this.timeline;
    if (!timeline || this.ended) return 0;
    this.sample = commands;
    try {
      const shown = timeline.frame(this.now(), realSeconds, this.host);
      // One that watches commands nobody: where its states come as datagrams it says what it holds of them all the same.
      if (shown > 0 && this.acking && this.watch !== undefined) this.link.send(this.acked({ t: "cmd", tick: this.step + 1, commands: [] }), "unreliable");
      return shown;
    } finally {
      this.sample = null;
    }
  }

  /** The commands of one tick, on their way: stamped for the tick after the last one shown — the one the server makes next. */
  private send(given: CommandSet): void {
    // (One that watches commands nobody.)
    if (this.watch !== undefined) return;
    const commands: [number, Command][] = [];
    for (const [id, command] of given) commands.push([id, command]);
    this.sentFor = Math.max(this.sentFor + 1, this.step + 1);
    this.link.send(this.acked({ t: "cmd", tick: this.sentFor, commands }), "unreliable");
  }

  /** A tick's commands, with what the replica holds of the server's states when they come as datagrams (see the header). */
  private acked(message: CommandsMessage): CommandsMessage {
    if (!this.acking) return message;
    const chain = this.chain;
    return { ...message, have: chain.have, heard: chain.heard, lost: chain.skipped, ...(chain.stuck ? { waits: true as const } : {}) };
  }

  /** How the link's unreliable lane is doing, where the link can tell (net/link.ts `LaneStats`: a lane of its own — net/lane.ts); null: it cannot. */
  lane(): LaneStats | null {
    return this.link.lane?.() ?? null;
  }

  /** The states as they have been taken (net/chain.ts: tests, a measuring tool, the net graph). */
  get states(): Pick<Chain, "have" | "heard" | "stale" | "skipped" | "gaps" | "waiting" | "stuck"> {
    return this.chain;
  }

  dispatch: Dispatch = <A extends SimAction>(action: A): ActionResult<A> | undefined => {
    if (this.ended) return undefined;
    const seq = this.asks.next();
    // A server in this process has answered by now, and its state is shown — unless this was asked from a listener
    // (the state being shown comes first), or the server is elsewhere: then the answer is not known yet.
    const answer = this.asks.awaiting(seq, () => this.link.send({ t: "act", tick: this.step, seq, action }));
    this.rethrow();
    if (!answer) return undefined;
    if (answer.error !== undefined) throw new Error(answer.error);
    return answer.result as ActionResult<A> | undefined;
  };

  /**
   * Ask for an action and hear what it did when that is known (`SimDriver.request`): before this returns from a server
   * in this process; with the server's word — after the state that shows it, and its events — from one elsewhere.
   */
  request: Request = <A extends SimAction>(action: A, answer?: Answer<A>): void => {
    if (this.ended) return;
    const seq = this.asks.next();
    if (answer) this.asks.hearer(seq, answer as Answer);
    this.link.send({ t: "act", tick: this.step, seq, action });
    this.rethrow();
  };

  /**
   * The game is shown and its player at the controls: a server that let the client in to wait is told it is ready
   * (`SimDriver.enter`) — for side `side`, when the player asked for one (none: the server chooses). A side that is not
   * given leaves the client waiting (`sides.refused` says why), and it may ask again. `watch`: it asks to watch, not
   * to play (with side `side`, where the mode's watchers know a side's alone).
   */
  enter(side?: number, watch = false): void {
    if (!this.waiting || this.ended) return;
    this.waiting = false;
    this.askedToWatch = watch;
    this.link.send({ t: "ready", ...(side === undefined ? {} : { side }), ...(watch ? { watch: true as const } : {}) });
  }

  /**
   * The player asks to be elsewhere in the match (`SimDriver.change`: the team menu) — to watch, or to play for side
   * `side` (none: the server's choice). Its answer is the server's next word: who the player is (`you`, `watch`) — or a
   * `sides` that says why not (`team.refused`): the player stays where it was. Nothing while the client waits to be let
   * in (that is the ready step's: `enter`).
   */
  change(side?: number, watch = false, answer?: (refused: string | null) => void): void {
    if (this.waiting || this.ended || !this.replica) {
      // (Nobody to ask yet — the player is not in the match —, or any more: said as a refusal, and nothing waits.)
      this.team.refused = NOT_YET;
      this.team.said++;
      return answer?.(NOT_YET);
    }
    this.team.pending = true;
    this.team.refused = null;
    this.changeWatch = watch;
    if (answer) this.changeAnswers.push(answer);
    this.link.send({ t: "team", ...(side === undefined ? {} : { side }), ...(watch ? { watch: true as const } : {}) });
  }

  resync(): void {
    this.loop.reset();
    if (!this.ended && this.operator) this.link.send({ t: "clock", tick: this.step, resync: true });
  }

  /** How the player asks to watch while it is down (`SimDriver.watchAs`): the server sends it that view, as the rule lets it. */
  watchAs(ask: WatchAsk): void {
    if (!this.ended) this.link.send({ t: "watch", follow: ask.follow, free: ask.free });
  }

  /**
   * Show what a server in this process holds now, when its sim was written to behind its back (`SimDriver.sync`): an
   * action or an event it has not sent is seen at once; `deep`, and once the authoritative sim has been handed out,
   * the whole state is compared (a field written by hand shows no other way).
   */
  sync(deep = true): void {
    const server = this.o.server;
    if (!server || this.applying || this.ended) return;
    if ((deep && this.touched) || server.dirty) server.sync();
    this.synced = deep;
    this.rethrow();
  }

  recording(): Replay | null {
    return this.o.server?.replay() ?? null;
  }

  tape(): Tape | null {
    return this.o.server?.tape?.() ?? null;
  }

  /** How the match's tape stands (`SimDriver.taping`): its server's own word in this page; of a server elsewhere, that the tape is the server's. */
  taping(): TapeStatus | null {
    const server = this.o.server;
    if (!server) return { steps: 0, bytes: 0, full: false, lost: SERVERS_TAPE };
    return server.taping ?? null;
  }

  playback(): PlaybackInfo | null {
    return this.o.server?.playback ?? null;
  }

  /** Put the head of the replay its server plays at step `step`: the world is here afresh — a `reset`, the state whole — once it has landed. */
  seek(step: number): void {
    if (this.ended) return;
    this.o.server?.seek?.(step);
    this.rethrow();
  }

  close(): void {
    if (this.ended) return;
    this.ended = true;
    if (this.replica) {
      this.replica.events.clear();
      this.replica.ask = null;
    }
    this.inbox.length = 0;
    this.asks.clear();
    if (this.o.server) closeAddons(this.o.server);
    this.link.close();
    this.o.server?.close();
  }

  // ------------------------------------------------------------------ the server's word

  /** A message from the server: applied now, or once the one being applied is done — never inside it. */
  private take(message: ServerMessage, lane: Lane): void {
    if (this.ended) return;
    this.heardAt = this.now();
    this.inbox.push([message, lane]);
    if (this.applying) return;
    this.applying = true;
    try {
      while (this.inbox.length > 0 && !this.ended) {
        try {
          const [next, on] = this.inbox.shift()!;
          this.apply(next, on);
        } catch (error) {
          // The game's own call is told (its frame, its dispatch): the server that sent this is not the one to hear it.
          this.failed ??= { error };
        }
      }
    } finally {
      this.applying = false;
    }
  }

  private apply(message: ServerMessage, lane: Lane): void {
    if (message.t === "state") {
      // A state that came as a datagram has no place among the reliable lane's messages; any other is the next of them.
      const loose = lane === "unreliable";
      if (!loose) this.numbered(message.n);
      this.acking = loose;
      // (However it fares, its arrival tells of the server's clock.)
      this.timeline?.hears(message, this.now());
      const skipped = this.chain.skipped;
      this.chain.take(message, this.taken);
      // (States that never came: the picture keeps a little more in hand for a while.)
      if (this.chain.skipped > skipped) this.timeline?.lost(this.now());
      return;
    }
    this.numbered(message.n);
    if (message.t === "clock") {
      this.scale = this.loop.timeScale = message.scale;
      this.timeline?.pace(message.scale, this.now());
      return;
    }
    // Its echo: sent back at once, as it came — the server times the round trip by it (server/latency.ts). (A server
    // that sends them speaks all along: its silence is news from here on.)
    if (message.t === "echo") {
      this.spoken = true;
      return this.link.send({ t: "echoed", key: message.key }, "unreliable");
    }
    if (message.t === "latency") {
      for (const [id, ms] of message.of) {
        if (ms === LATENCY_NONE) this.latency.delete(id);
        else this.latency.set(id, ms);
      }
      this.latencySaid++;
      return;
    }
    // The server's console: a line's output, a word to everyone, what it says of itself (client/net/server-console.ts).
    if (message.t === "console" || message.t === "say" || message.t === "server") return this.admin.take(message);
    // A line of chat (client/net/chat-inbox.ts).
    if (message.t === "chat") return this.chat.take(message);
    // End-of-match map & mode vote (client/net/vote-inbox.ts).
    if (message.t === "voteStart" || message.t === "voteState") return this.vote.take(message);
    // A piece of a replay file it asked for (client/net/tape-fetch.ts).
    if (message.t === "tape") return this.fetches.take(message);
    if (message.t === "sides") {
      // How the sides stand now — and, the side asked for refused, the client waits on: it may say it is ready again.
      this.sides = { pick: message.pick, sides: message.sides, ...(message.refused !== undefined ? { refused: message.refused } : {}) };
      this.sidesSaid++;
      if (message.refused === undefined) return;
      // (The team menu's ask refused: the player stays where it is.)
      if (this.team.pending) this.answered(message.refused);
      else this.waiting = true;
      return;
    }
    // The hello: the replica is made on the map it names, and goes on from the state it brings — or, the client back
    // on another link, the same replica takes the match whole again (see the header).
    if (message.protocol !== PROTOCOL) throw new Error(`The server speaks protocol ${message.protocol}, this client ${PROTOCOL} (net/protocol.ts): one of them is another build's`);
    const snapshot = message.snapshot;
    const back = this.replica;
    if (back && (snapshot.map !== back.map.data.def.id || snapshot.state.mode.id !== back.state.mode.id)) throw new Error("The server's match is another than the one this game shows: it cannot be taken up again");
    const replica = back ?? new ReplicaSim(this.o.map(snapshot.map), { mode: snapshot.state.mode.id });
    loadWhole(replica, snapshot);
    replica.ask = this.dispatch;
    this.replica = replica;
    this.you = message.you;
    this.operator = message.operator;
    this.waiting = message.waiting === true;
    this.sides = message.sides ?? null;
    this.scale = this.loop.timeScale = message.scale;
    this.step = message.step;
    this.admin.info = message.server ?? null;
    this.word = message.resume ?? null;
    this.hold = message.hold ?? 0;
    this.watch = message.watch;
    if (this.timed) this.timeline = new Timeline(this.o.predict !== false ? new Prediction(replica) : null, message.step, message.scale, this.now());
    if (!back) return;
    // The match again, whole: what the server told of everyone's round trip is told anew, and everything local starts
    // afresh — a `reset`, as after any jump (what happened meanwhile is told to nobody).
    this.shown = 0;
    this.ack = -1;
    this.sealed = null;
    this.latency.clear();
    this.latencySaid++;
    this.resumes++;
    hearEvents(replica, [{ type: "reset", tick: replica.state.tick, seq: 0, payload: { seed: 0 } }], true);
  }

  /** The team menu's ask is answered: taken (`refused` null), or refused, and why — and whoever asked hears it. */
  private answered(refused: string | null): void {
    this.team.pending = false;
    this.team.refused = refused;
    this.team.said++;
    this.changeWatch = null;
    for (const hear of this.changeAnswers.splice(0)) hear(refused);
  }

  /** A message of the reliable lane: the next one, or the link is broken. */
  private numbered(n: number): void {
    if (n !== this.seen + 1) throw new Error(`The server's message ${n} came after its message ${this.seen}: the link lost or reordered what must arrive whole and in order`);
    this.seen = n;
  }

  /** A state the replica may take now (net/chain.ts): it waits for its time on a link that takes time, or is shown at once. */
  private readonly taken = (state: StateMessage): void => {
    if (this.timeline) this.timeline.arrive(state, this.host);
    else this.show(state);
  };

  /** A state: the replica holds it, then its listeners hear what happened on the way to it. */
  private show(message: StateMessage): void {
    const replica = this.sim;
    const before = replica.state.tick;
    if (this.sealed !== null && replica.stateHash() !== this.sealed) {
      this.sealed = null;
      throw new Error(WRITTEN);
    }
    if (message.snapshot) loadWhole(replica, message.snapshot);
    else applyState(replica, message.patch ?? null, message.tick);
    this.shown = message.count ?? this.shown + 1;
    if (this.o.watch) this.sealed = this.chain.have < WATCH_ALL || this.chain.have % WATCH_EVERY === 0 ? replica.stateHash() : null;
    this.ack = message.ack;
    this.step = message.step;
    const fresh = replica.state.tick !== before;
    if (replica.state.tick > before) this.arrived++;
    if (message.you !== undefined) {
      this.you = message.you;
      // (With who it is: whether it watches from now on, and with which side — and the team menu's ask, taken.)
      this.watch = message.watch;
      if (this.changeWatch !== null) this.askedToWatch = this.changeWatch;
      if (this.team.pending) this.answered(null);
    }
    // A body taken over takes the player along: its `control` event says so, as it does to the server's own seat
    // (server/match-server.ts `follow`: the server says `you` only for what no event tells).
    for (const e of message.events) if (e.type === "control" && (e as WireEvent<"control">).payload.fromId === this.you) this.you = (e as WireEvent<"control">).payload.soldierId;
    if (message.answers) this.asks.keep(message.answers);
    // (Less what the player's own predicted steps have said already: heard as its picture made them, not again now.)
    hearEvents(replica, this.timeline ? this.timeline.unsaid(message) : message.events, fresh);
    // Whoever asked to hear an answer hears it now: the state that shows what the action did is here, and its events were heard.
    if (message.answers) this.asks.tell(message.answers);
  }

  /** The player's own predicted steps said these (`TimelineHost.hear`): the replica's listeners hear them now, each with the tick it is of. */
  private hearOwn(said: readonly Said[]): void {
    const replica = this.replica;
    if (!replica) return;
    try {
      for (const e of said) replica.events.publish(e.type, e.payload, { tick: e.tick, seq: PREDICTED });
      replica.events.rethrow();
    } catch (error) {
      this.failed ??= { error };
    }
  }

  private rethrow(): void {
    const failed = this.failed;
    if (!failed) return;
    this.failed = null;
    throw failed.error;
  }
}
