/**
 * The link a join is made on (client/join/join.ts), and the driver's end of it:
 *
 * - **A link** (`serverLink`) to a socket's address: the WebSocket (or a test's own link), with — where this client
 *   has a datagram socket for it (`JoinEnv.datagrams`: the desktop app's, a headless client's) — a lane of its own for
 *   what may be lost (net/lane.ts: asked for once the server's hello is through, up once a probe is answered, back on
 *   the WebSocket when nothing comes), kept in time by a beat of its own; and made to take time on this end where
 *   that was asked (net/conditioned.ts). A join that comes back after its link dropped makes another, the same way.
 * - **The tap** (`Tap`): the driver's end — everything goes through, but what arrives is looked at first (the join),
 *   a close by the game is known to be one, and the link under it may be another after one that dropped (`swap`).
 */
import { conditionedEnd } from "../../net/conditioned";
import { LaneClient, type DatagramSocket } from "../../net/lane";
import { GOODBYE, type Closing, type Lane, type LaneStats, type LinkEnd } from "../../net/link";
import type { ClientMessage, JoinMessage, RefusedMessage, ServerMessage } from "../../net/protocol";
import { wsClient } from "../../net/ws-link";
import { lagLink, type LagOptions } from "../net/lag";

/** A link's client end, with what a socket knows beside: whether anybody ever answered. */
export type JoinLink = LinkEnd<ClientMessage | JoinMessage, ServerMessage | RefusedMessage> & { readonly connected?: boolean };

/** What a link is made with (client/join/join.ts `JoinEnv`'s part of it). */
export interface LinkEnv {
  readonly link?: (url: string) => JoinLink;
  readonly now?: () => number;
  readonly datagrams?: (url: string) => DatagramSocket | null;
}

/** How often a lane keeps its time (net/lane.ts `tick`), ms. */
const LANE_BEAT_MS = 100;

/** A new link to the server at `url` (see the header); `net`: the time it is made to take on this end. */
export function serverLink(url: string, net: LagOptions | undefined, env: LinkEnv, later: (fn: () => void, ms: number) => () => void): JoinLink {
  const stream: JoinLink = env.link ? env.link(url) : wsClient<ClientMessage | JoinMessage, ServerMessage | RefusedMessage>(url);
  const now = env.now ?? ((): number => performance.now());
  // A lane of its own for what may be lost, where this client has a socket for it: kept in time by a beat of its own,
  // for as long as the link is open.
  const carrier = env.datagrams?.(url) ?? null;
  const laned = carrier ? new LaneClient<ClientMessage | JoinMessage, ServerMessage | RefusedMessage>(stream, carrier, now) : null;
  if (laned) {
    let off: () => void = () => {};
    const beat = (): void => {
      if (!laned.open) return;
      laned.tick();
      off = later(beat, LANE_BEAT_MS);
    };
    off = later(beat, LANE_BEAT_MS);
    laned.onClose(() => off());
  }
  // (The link with its lane is the link; whether anybody ever answered is still the WebSocket's to say.)
  const socket: JoinLink =
    laned === null
      ? stream
      : {
          get open() {
            return laned.open;
          },
          get datagrams() {
            return laned.datagrams;
          },
          get connected() {
            return stream.connected;
          },
          lane: () => laned.lane(),
          send: (message, lane) => laned.send(message, lane),
          receive: (handler) => laned.receive(handler),
          onClose: (handler) => laned.onClose(handler),
          close: (why) => laned.close(why),
        };
  // (A link asked to take time: both its ways wait on this end, on the clock the driver keeps.)
  const lag = net ? lagLink(net) : null;
  return lag ? conditionedEnd(socket, { ...(lag.up ? { out: lag.up } : {}), ...(lag.down ? { in: lag.down } : {}), ...(lag.lanes ? { lanes: lag.lanes } : {}), ...(lag.seed !== undefined ? { seed: lag.seed } : {}) }, { now, later }) : socket;
}

const ON_THE_STREAM: LaneStats = { datagrams: false, lossIn: Number.NaN, lossOut: Number.NaN, sent: 0, taken: 0, bad: 0, again: 0, flood: 0, large: 0 };

/** The driver's end of the link (see the header). */
export class Tap implements LinkEnd<ClientMessage, ServerMessage> {
  handler: ((message: ServerMessage, lane: Lane) => void) | null = null;

  constructor(
    private end: JoinLink,
    /** The game closes it: whoever made it hears no more. */
    private readonly leaving: () => void,
  ) {}

  /** The link from now on (the client is back on another). */
  swap(end: JoinLink): void {
    this.end = end;
  }

  get open(): boolean {
    return this.end.open;
  }

  get datagrams(): boolean {
    return this.end.datagrams === true;
  }

  /** How the link's unreliable lane is doing (one with no lane of its own is on the stream, and counts nothing). */
  lane(): LaneStats {
    return this.end.lane?.() ?? ON_THE_STREAM;
  }

  send(message: ClientMessage, lane?: Lane): void {
    this.end.send(message, lane);
  }

  receive(handler: (message: ServerMessage, lane: Lane) => void): void {
    this.handler = handler;
  }

  onClose(handler: (why: Closing) => void): void {
    this.end.onClose(handler);
  }

  close(why: Closing = GOODBYE): void {
    this.leaving();
    this.end.close(why);
  }
}
