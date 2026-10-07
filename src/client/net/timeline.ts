/**
 * A client's time on a link that takes time (docs/plan M8a; the replica's
 * driver keeps one: client/replica-driver.ts). Three instants are drawn in
 * one picture, and this is where they are kept apart:
 *
 *   the others ── PLAY_BEHIND ticks and the link's jitter behind ──┐
 *   the server's clock as seen from here (server-clock.ts) ────────┤
 *   the player's own soldier ── the round trip and a little ahead ─┘
 *
 * - **The world, a little in the past.** The server's states wait as they
 *   arrive (`arrive`) and are shown at the server's own beat, behind its
 *   clock by two ticks and what the link's jitter asks (playout.ts). Each is
 *   applied to the replica whole, then its events are heard: bodies, things,
 *   shots, hits and steps are on one timeline, the server's, however unevenly
 *   the states came.
 * - **The player's commands, a little in the future.** Each tick's commands
 *   are sampled when the command clock reaches that tick (command-clock.ts):
 *   ahead of the server's clock by what the server says the link needs, so
 *   that they are there when the tick is made. They are sent with the last
 *   few repeated.
 * - **The player's own soldier, now.** Its step is taken at once for every
 *   command sampled, and put right against every state shown (prediction.ts).
 *
 * One frame (`frame`): time passes on the three clocks; every state now due
 * is shown, the prediction is put right against the last of them; every
 * tick now due is sampled, sent and predicted.
 */
import type { CommandsMessage, StateMessage, TickCommands, WireEvent } from "../../net/protocol";
import type { Command } from "../../sim/command";
import type { CommandSet } from "../../sim/sim";
import { TICK_DT } from "../../sim/types";
import { CommandClock } from "./command-clock";
import { playBehind, Playout } from "./playout";
import type { OwnPose, Prediction, Said } from "./prediction";
import type { AheadPose } from "./prediction-stand-ins";
import { ServerClock } from "./server-clock";
import { CUSHION_FOR, LOSS_CUSHION, REPEATS } from "./tuning";

/** A tick in ms. */
const TICK_MS = TICK_DT * 1000;

/** How a link that takes time is doing, as its client knows it (the net graph: ui/net-graph.ts). */
export interface NetStats {
  /** The quickest round trip of late, ms (NaN: the server has not said yet). */
  ping: number;
  /** How much later than the quickest the states have been coming, ms: the way down's jitter. */
  jitter: number;
  /** States that arrived in the last second. */
  states: number;
  /** The play-out: how far behind the server's clock the world is drawn (ms), how much is known ahead of what is drawn (ticks), the states that wait, and its pace (1: real time; under: it eases or stands; over: it catches up). */
  behind: number;
  room: number;
  waiting: number;
  rate: number;
  /** How far ahead of the server's clock the commands are stamped, ms. */
  lead: number;
  /** The player's own soldier: the size of the last correction (m), the share of states that found the prediction exact (0..1), and the commands replayed at the last state. */
  correction: number;
  exact: number;
  replayed: number;
  /** Ticks in the last second the server made without the player's commands: each held the soldier's last. */
  held: number;
  // appended (M8b: a lane of its own for what may be lost)
  /** What the link's unreliable lane travels on: datagrams of its own (net/lane.ts), or the stream — both lanes on the WebSocket. */
  lane: "datagram" | "stream";
  /**
   * On a datagram lane, what was truly lost: the share of the server's datagrams of the last second that never came,
   * and of this client's own as the server last told (0..1). NaN: not known — the lane is on the stream, where
   * nothing is lost for good; or nothing was sent.
   */
  lossIn: number;
  lossOut: number;
  /** Frames of the last second in which the picture of the others stood: nothing was known ahead of what was drawn. */
  stood: number;
}

/** What the timeline asks of whoever holds the replica and the link (client/replica-driver.ts). */
export interface TimelineHost {
  /** The soldier the player is now (-1: it watches). */
  readonly you: number;
  /** Nothing is sampled or sent yet: the client's player is not in the match (it waits to be let in: the ready step). */
  readonly waiting: boolean;
  /** A state of a new tick is about to be shown: whoever blends between two states captures the one shown now. */
  capture(): void;
  /** Show a state: into the replica, then its events to the replica's listeners. */
  show(message: StateMessage): void;
  /** The commands of the tick about to be sent, sampled now. */
  commands(): CommandSet;
  send(message: CommandsMessage): void;
  /** What the player's own predicted steps said of its body (client/net/prediction.ts `said`): to the replica's listeners, now. */
  hear(said: readonly Said[]): void;
}

export class Timeline {
  readonly clock: ServerClock;
  readonly playout: Playout<StateMessage>;
  readonly commands: CommandClock;
  /** The player's own soldier, predicted; null: it is not (everything is the server's, in the past). */
  readonly prediction: Prediction | null;
  private scale: number;
  /** The clock's own count of ticks at the last frame, and when that was (ms). */
  private local: number;
  private at: number;
  /** The last ticks' commands, the newest first: what the next message repeats. */
  private readonly recent: { tick: number; commands: TickCommands }[] = [];
  /** The second being counted: when it began (ms), the states that have arrived in it, and what the server's count of held ticks was as it began. */
  private since: number;
  private arrived = 0;
  private heldThen = 0;
  private held = 0;
  /** When a state last turned out lost (ms): the world is drawn a little further behind for a while after (`LOSS_CUSHION`). */
  private lostAt = Number.NEGATIVE_INFINITY;
  /** Frames of the second being counted in which nothing was known ahead of what was drawn. */
  private stood = 0;
  /** The last whole second's counts. */
  private readonly lately = { states: 0, held: 0, stood: 0 };

  /**
   * `step`, `scale`: the server's tick and the match's pace as the client joined (its hello's), which arrived at `now`
   * (ms). `prediction`: the player's own soldier, predicted on the client's replica (the driver makes it: it holds the
   * replica); null: nothing is predicted.
   */
  constructor(prediction: Prediction | null, step: number, scale: number, now: number) {
    this.clock = new ServerClock(step, now, scale);
    this.playout = new Playout(step);
    this.local = this.clock.move(now);
    this.commands = new CommandClock(this.local, step);
    this.prediction = prediction;
    this.scale = scale;
    this.since = this.at = now;
  }

  /**
   * A state arrived at `now` (ms), whatever becomes of it — taken, kept waiting for another, or dropped as one that
   * came too late (net/chain.ts): it tells of the server's clock and of how the commands have been coming.
   */
  hears(message: StateMessage, now: number): void {
    this.clock.arrive(message.step, now);
    if (message.of !== undefined && message.lead !== undefined) this.commands.heard(message.of, message.lead);
    // (The server's count never goes back: an older one came late.)
    if (message.held > this.held) this.held = message.held;
    this.arrived++;
  }

  /** States that came as datagrams were lost on the way — passed over for a newer one (net/chain.ts) —, as known at `now` (ms). */
  lost(now: number): void {
    this.lostAt = now;
  }

  /**
   * A state was taken: it waits for its time. Should more wait than are kept — no frame has shown them for a while —,
   * the oldest are shown at once.
   */
  arrive(message: StateMessage, host: TimelineHost): void {
    this.playout.push(message);
    for (let m = this.playout.spill(); m; m = this.playout.spill()) {
      this.prediction?.restore();
      if (this.playout.fresh) host.capture();
      host.show(m);
    }
  }

  /** The match's pace changed (the server's word, as it arrives). */
  pace(scale: number, now: number): void {
    this.clock.pace(scale, now);
    this.scale = scale;
  }

  /**
   * One frame at `now` (ms), `realSeconds` after the last: the states now due are shown and the ticks now due are
   * sampled and sent (see the header). Returns the ticks shown.
   */
  frame(now: number, realSeconds: number, host: TimelineHost): number {
    const { clock, playout, commands, prediction } = this;
    const local = clock.move(now);
    const passed = local - this.local;
    this.local = local;
    this.at = now;
    const server = clock.time(now);
    // The others: behind the server's clock. (A match that stands still has nothing to run behind: all that came is shown.)
    if (this.scale === 0) playout.drain();
    else playout.advance(passed, server - this.behind(now));
    let shown = 0;
    let last: StateMessage | null = null;
    for (let m = playout.next(); m; m = playout.next()) {
      // (The record of the player's soldier as the server sent it: a state is a patch against that.)
      if (!last) prediction?.restore();
      if (playout.fresh) {
        host.capture();
        shown++;
      }
      host.show(m);
      last = m;
    }
    if (last) prediction?.rebase(host.you, last.step, last.ack, commands.last, last.pending ?? 0);
    // The player: ahead of it. (Not in the match yet: the clock keeps time, and its ticks pass unsampled.)
    commands.advance(passed, local);
    for (let tick = commands.next(local); tick !== null; tick = commands.next(local)) {
      if (host.waiting) continue;
      prediction?.show();
      const given = host.commands();
      host.send(this.message(tick, given));
      prediction?.step(tick, given.get(host.you) ?? null);
    }
    if (prediction) {
      prediction.ease(realSeconds, commands.alpha);
      // What its hands threw flies on, ahead of the world (client/net/prediction-stand-ins.ts).
      prediction.fly(passed * TICK_DT, realSeconds, playout.alpha);
      prediction.show();
      // Its own feet, heard as they land (the record shows the body they belong to).
      if (prediction.said.length > 0) {
        host.hear(prediction.said);
        prediction.said.length = 0;
      }
    }
    // (The picture stood this frame: a match that is paused stands by itself, and is not counted.)
    if (this.scale !== 0 && playout.room <= 0) this.stood++;
    if (now - this.since >= 1000) {
      this.lately.states = this.arrived;
      this.lately.held = this.held - this.heldThen;
      this.lately.stood = this.stood;
      this.stood = 0;
      this.arrived = 0;
      this.heldThen = this.held;
      this.since = now;
    }
    return shown;
  }

  /** How far behind the server's clock the world is drawn at `now` (ms), in ticks: what the link's jitter asks (playout.ts), and a tick more while it loses states. */
  private behind(now: number): number {
    return playBehind(this.clock.late) + (now - this.lostAt < CUSHION_FOR ? LOSS_CUSHION : 0);
  }

  /** A tick's commands as they travel: with those of the ticks just before it, sent again. */
  private message(tick: number, given: CommandSet): CommandsMessage {
    const commands: [number, Command][] = [];
    for (const [id, command] of given) commands.push([id, command]);
    const recent = this.recent;
    const back: TickCommands[] = [];
    for (let i = 0; i < recent.length && recent[i]!.tick === tick - 1 - i; i++) back.push(recent[i]!.commands);
    recent.unshift({ tick, commands });
    if (recent.length > REPEATS) recent.length = REPEATS;
    // (With what the picture showed of the others as they were sampled: lag compensation's to rewind to, M8b — to a
    // 256th of a tick, 61 µs: the wire carries that in two bytes, net/wire/commands.ts.)
    const seen = Math.round(this.playout.time * 256) / 256;
    return back.length > 0 ? { t: "cmd", tick, commands, back, seen } : { t: "cmd", tick, commands, seen };
  }

  /** How far the picture stands between the state shown before and the one shown, 0..1. */
  get alpha(): number {
    return this.playout.alpha;
  }

  /**
   * A state's events, less what the player's own predicted steps have said already (client/net/prediction-events.ts:
   * its footsteps, its shots, its reload — heard as its picture made them, not again a round trip later). Each is
   * asked about once, in order: an answer is given once.
   */
  unsaid(message: StateMessage): readonly WireEvent[] {
    const prediction = this.prediction;
    const events = message.events;
    if (!prediction || events.length === 0) return events;
    let kept: WireEvent[] | null = null;
    // (The player's own events come of the ticks the server ran for it: behind its clock by as many as it still waits for.)
    const step = message.step - (message.pending ?? 0);
    for (let i = 0; i < events.length; i++) {
      const e = events[i]!;
      // (An event's tick is the sim's; the prediction counts the server's: the state names both.)
      if (prediction.swallows(e.type, e.payload as Readonly<Record<string, unknown>>, step - (message.tick - e.tick))) kept ??= events.slice(0, i);
      else kept?.push(e);
    }
    return kept ?? events;
  }

  /** What the picture draws ahead of the world besides the player's soldier — what its hands threw — by entity id; null: nothing. */
  get ahead(): ReadonlyMap<number, AheadPose> | null {
    const ahead = this.prediction?.ahead;
    return ahead && ahead.size > 0 ? ahead : null;
  }

  /** The player's own soldier as the picture draws it; null: as any other body. */
  get own(): OwnPose | null {
    const own = this.prediction?.own;
    return own && own.id >= 0 && (own.predicted || own.ox !== 0 || own.oy !== 0) ? own : null;
  }

  stats(): NetStats {
    const { clock, playout, commands, prediction } = this;
    return {
      // (What the link needed of the command clock, less where the server's clock is seen to be: there and back.)
      ping: (commands.quickest - clock.offset) * TICK_MS,
      jitter: clock.late * TICK_MS,
      states: this.lately.states,
      behind: this.behind(this.at) * TICK_MS,
      room: playout.room,
      waiting: playout.waiting,
      rate: playout.rate,
      lead: (commands.aim - clock.offset) * TICK_MS,
      correction: prediction?.last ?? 0,
      exact: prediction && prediction.rebased > 0 ? prediction.exact / prediction.rebased : 1,
      replayed: prediction?.replayed ?? 0,
      held: this.lately.held,
      // (What the link itself says of its lane is the driver's to add: client/replica-driver.ts.)
      lane: "stream",
      lossIn: Number.NaN,
      lossOut: Number.NaN,
      stood: this.lately.stood,
    };
  }
}
