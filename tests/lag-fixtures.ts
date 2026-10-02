/**
 * A match played over links that take time (not a test file itself): the
 * real `MatchServer` on its own clock, and clients — the real
 * `ReplicaDriver`, keeping time (client/net/timeline.ts) — each behind a
 * loopback link with its own latency, jitter and losses (net/conditions.ts),
 * drawing its frames at its own rate. No game, no page: a client here is the
 * driver, its replica and the interpolator a game would draw with.
 *
 * Time is the world's (`NetWorld.ms`): it passes a millisecond at a time for
 * the links and the server alike, and a client's frame runs when it is due.
 */
import { Interpolator, type Pose } from "../src/client/interpolate";
import { lagLink, type LagOptions } from "../src/client/net/lag";
import { ReplicaDriver } from "../src/client/replica-driver";
import type { LinkEnd } from "../src/net/link";
import { laneLoopback, type LaneLoopback, type LaneLoopbackOptions } from "../src/net/lane-loopback";
import { loopback, type Loopback, type LoopbackOptions } from "../src/net/loopback";
import type { ClientMessage, ServerMessage } from "../src/net/protocol";
import { MatchServer, type ServerOptions } from "../src/server/match-server";
import type { SeatInit, SeatView } from "../src/server/seat";
import type { Command } from "../src/sim/command";
import type { Match, MatchRecipe } from "../src/sim/recipe";
import type { CommandSet, Sim } from "../src/sim/sim";

export interface JoinOptions {
  /** The link: a round trip with its jitter and losses, or the loopback's own options. */
  readonly lag?: LagOptions;
  readonly link?: LoopbackOptions;
  /** The client's seat (default: the match's next player, no operator). */
  readonly seat?: SeatInit;
  /** Frames a second it draws (default 60), and when its first frame is (ms). */
  readonly fps?: number;
  readonly phase?: number;
  /** Its own soldier is predicted (default true). */
  readonly predict?: boolean;
  /** What its player does: the command for the tick being sampled (the server's tick it is stamped for), or none. */
  readonly play?: (tick: number, client: NetClient) => Command | null;
  /** A client that lies: every message it sends goes through this first (what it claims it saw: lag compensation's limits). */
  readonly tamper?: (message: ClientMessage) => ClientMessage;
  /** Every message the server sends this client, as it is sent (before the link has it). */
  readonly down?: (message: ServerMessage) => void;
  /**
   * Its link has a lane of its own for what may be lost, with its two real ends (net/lane.ts, net/lane-loopback.ts):
   * the stream as `up` and `down` say, the datagrams as `datagramsUp` and `datagramsDown` do. (`lag` and `link` are
   * not read.)
   */
  readonly lane?: LaneLoopbackOptions;
}

export class NetClient {
  readonly interp = new Interpolator();
  /** The frame being drawn: its number, and its time (ms). */
  frames = 0;
  at = 0;
  /** Its frames have stopped (a hidden tab): time passes and its link still brings what the server sends, but nothing is drawn. */
  hidden = false;
  /** Its link's lane, when it has one of its own (`JoinOptions.lane`). */
  lane: LaneLoopback<ClientMessage, ServerMessage> | null = null;
  /** The tick the commands being sampled are for (as the server took the last ones: the driver's own count). */
  private readonly commands = new Map<number, Command>();
  private readonly pose: Pose = { x: 0, y: 0, z: 0, angle: 0 };

  constructor(
    readonly world: NetWorld,
    readonly link: Loopback<ClientMessage, ServerMessage>,
    readonly driver: ReplicaDriver,
    readonly seat: SeatView,
    readonly dt: number,
    public next: number,
    private readonly play: JoinOptions["play"],
  ) {
    // As a game wires it (client/game.ts): the state before each new tick's is captured, and a body moved by fiat is not blended.
    driver.capture = () => this.interp.capture(this.replica.state);
    this.interp.follow(this.replica.events);
  }

  /** The client's sim: never stepped. */
  get replica(): Sim {
    return this.driver.sim;
  }

  get you(): number {
    return this.driver.you;
  }

  /** One frame, at the world's time. */
  frame(): void {
    this.at = this.next;
    this.frames++;
    this.driver.advance(this.dt / 1000, this.sample);
    this.interp.own = this.driver.own;
    this.interp.ahead = this.driver.ahead;
    this.next += this.dt;
  }

  private readonly sample = (): CommandSet => {
    this.commands.clear();
    const tick = this.driver.timing!.commands.last;
    const mine = this.play?.(tick, this) ?? null;
    if (mine && this.you >= 0) this.commands.set(this.you, mine);
    return this.commands;
  };

  /** Where the picture has soldier `id` this frame (as a game's systems ask the interpolator), or null: not in the replica. */
  drawn(id: number): Pose | null {
    const s = this.replica.soldier(id);
    return s ? this.interp.pose(s.id, s.x, s.y, s.crouch, s.aim, this.driver.alpha, this.pose) : null;
  }
}

export class NetWorld {
  readonly server: MatchServer;
  readonly clients: NetClient[] = [];
  /** The world's time, ms. */
  ms = 0;
  /** The client whose frame is running (its time is the frame's own, between two of the world's milliseconds). */
  private framing: NetClient | null = null;

  constructor(match: Match | MatchRecipe, options: ServerOptions = {}) {
    this.server = new MatchServer(match, options);
  }

  /** A client joins: its hello is handed over at once (a game is made on the match it brings), everything after takes the link's time. */
  join(o: JoinOptions = {}): NetClient {
    const laned = o.lane ? laneLoopback<ClientMessage, ServerMessage>(o.lane) : null;
    // (A link with a lane keeps time for its stream and its datagrams alike: seen from here it is a loopback.)
    const link: Loopback<ClientMessage, ServerMessage> = laned
      ? {
          client: laned.client,
          server: laned.server,
          stats: { up: 0, down: 0, upChars: 0, downChars: 0, upBytes: 0, downBytes: 0, lost: 0, resent: 0 },
          waiting: 0,
          flush: () => laned.flush(),
          get now() {
            return laned.now;
          },
          advance: (ms) => laned.advance(ms),
        }
      : loopback<ClientMessage, ServerMessage>({ ...(o.lag ? lagLink(o.lag) : {}), ...o.link });
    let client: NetClient | null = null;
    const tamper = o.tamper;
    const real = link.client;
    const end: LinkEnd<ClientMessage, ServerMessage> = tamper
      ? {
          get open() {
            return real.open;
          },
          send: (message, lane) => real.send(tamper(message), lane),
          receive: (handler) => real.receive(handler),
          onClose: (handler) => real.onClose(handler),
          close: (why) => real.close(why),
        }
      : real;
    const driver = new ReplicaDriver(end, {
      map: () => this.server.sim.map.data,
      timed: true,
      // (Its frame's own time while it draws one; the world's otherwise: a message arrives between two frames.)
      now: () => (client !== null && this.framing === client ? client.at : this.ms),
      ...(o.predict === false ? { predict: false } : {}),
    });
    const down = o.down;
    const from = link.server;
    const serverEnd: LinkEnd<ServerMessage, ClientMessage> = down
      ? {
          get open() {
            return from.open;
          },
          get datagrams() {
            return from.datagrams;
          },
          send: (message, lane) => {
            down(message);
            from.send(message, lane);
          },
          receive: (handler) => from.receive(handler),
          onClose: (handler) => from.onClose(handler),
          close: (why) => from.close(why),
        }
      : from;
    const seat = this.server.connect(serverEnd, o.seat ?? { soldier: this.server.players[this.clients.length] ?? -1, operator: false });
    link.flush();
    const dt = 1000 / (o.fps ?? 60);
    client = new NetClient(this, link, driver, seat, dt, this.ms + (o.phase ?? 0) + dt, o.play);
    client.lane = laned;
    this.clients.push(client);
    return client;
  }

  /** The server's host is frozen: time passes for the links and the clients, and the server is told of all of it at once when it thaws (`stalled = false`): it makes the eight ticks a fixed step allows, and the rest are gone. */
  stalled = false;
  private owed = 0;

  /** `ms` pass: for the links and the server a millisecond at a time, and each client draws its frames as they fall due. `drawn`: called after each frame. */
  run(ms: number, drawn?: (client: NetClient) => void): void {
    for (const end = this.ms + ms; this.ms < end; ) {
      this.ms++;
      for (const c of this.clients) c.link.advance(1);
      this.owed += 0.001;
      if (!this.stalled) {
        this.server.advance(this.owed);
        this.owed = 0;
      }
      for (const c of this.clients) {
        // (A client whose frames have stopped draws its next one a frame after it is shown again.)
        if (c.hidden) c.next = this.ms + c.dt;
        while (c.next <= this.ms) {
          this.framing = c;
          try {
            c.frame();
          } finally {
            this.framing = null;
          }
          drawn?.(c);
        }
      }
    }
  }

  /** The match ends: every link closes. */
  close(): void {
    for (const c of this.clients) c.driver.close();
    this.server.close();
  }
}
