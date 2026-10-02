/**
 * A match played over a link that takes time, with its server still in this
 * process (docs/plan M8.9: the network conditioner; `?ping=…&jitter=…&loss=…`
 * in the page, client/url-options.ts): the loopback link is told how long
 * each way takes, how much that varies and how much is lost
 * (net/conditions.ts), and the client keeps time as it does on a socket
 * (client/net/timeline.ts). What makes a delayed, uneven link feel right is
 * built and tried here, with no socket and no second machine.
 *
 * The server is no longer stepped inside the client's frame. `LagHost.pass`
 * makes real time pass for the server and the link alike, a millisecond at a
 * time: a command is handed to the server when it is due — between two of
 * its ticks, not at the frame's edge — and a state sets out the moment its
 * tick is made.
 */
import type { LaneModel } from "../../net/conditions";
import type { LoopbackOptions } from "../../net/loopback";

/** A link that takes time, as a player would say it. */
export interface LagOptions {
  /** The round trip, ms: each way takes half of it. */
  readonly ping: number;
  /** How much the round trip varies, ± ms: each way by half of it. */
  readonly jitter?: number;
  /** The share of messages lost, each way, 0..1. */
  readonly loss?: number;
  /** What carries the lanes (net/conditions.ts): one stream (the default: a WebSocket), or datagrams beside a stream. */
  readonly lanes?: LaneModel;
  /** The seed of the link's dice. */
  readonly seed?: number;
}

/** The loopback's options for such a link: both ways alike. */
export function lagLink(o: LagOptions): Pick<LoopbackOptions, "up" | "down" | "lanes" | "seed"> {
  const way = { latency: Math.max(0, o.ping) / 2, jitter: Math.max(0, o.jitter ?? 0) / 2, loss: Math.min(1, Math.max(0, o.loss ?? 0)) };
  return { up: way, down: way, ...(o.lanes ? { lanes: o.lanes } : {}), ...(o.seed !== undefined ? { seed: o.seed } : {}) };
}

/** What time passes for: a link with a clock of its own, and whatever is stepped by real time at its other end. */
export interface Lagged {
  readonly link: { readonly now: number; advance(ms: number): number };
  readonly server: { advance(realSeconds: number): number };
}

/** The most real time made to pass in one call (s): a longer hitch is dropped, as the game's own frame drops it. */
const MOST = 0.5;

export class LagHost {
  /** Real time passed that was less than a millisecond: carried to the next call. */
  private left = 0;
  /** Time is being made to pass: a message handed over now arrived at the link's own time, not at the frame's. */
  private passing = false;

  constructor(private readonly o: Lagged) {}

  /** The time the client keeps, ms (client/replica-driver.ts `now`): the link's clock, and what of the frame's time has not passed on it yet. */
  readonly now = (): number => this.o.link.now + (this.passing ? 0 : this.left);

  /** `realSeconds` pass, a millisecond at a time: the link hands over what is due, then the server makes the ticks that are. */
  readonly pass = (realSeconds: number): void => {
    this.left += Math.min(MOST, Math.max(0, realSeconds)) * 1000;
    const { link, server } = this.o;
    this.passing = true;
    try {
      for (; this.left >= 1; this.left -= 1) {
        link.advance(1);
        server.advance(0.001);
      }
    } finally {
      this.passing = false;
    }
  };
}
