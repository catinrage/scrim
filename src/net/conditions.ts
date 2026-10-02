/**
 * What a way of a link does to what travels on it (docs/plan M8.9: the
 * network conditioner): how long a message takes, how much that varies, and
 * how many are lost — so that everything a delayed, uneven link asks of the
 * client and the server can be built and proven on the loopback
 * (net/loopback.ts), in one process, with no socket.
 *
 * A `Way` is one direction of a link. It is told the time (`schedule` with
 * the link's own clock, in ms) and answers when each message arrives — or
 * that it never does. What a loss means is the transport's, and both kinds
 * are here:
 *
 * - **a stream** (`"stream"`: a WebSocket, TCP): nothing is lost and nothing
 *   overtakes. A message "lost" is sent again and arrives `resend` ms late,
 *   and everything sent after it waits behind it, both lanes alike (the
 *   stall the network spike measured at 2 % loss);
 * - **datagrams** (`"datagram"`: D6, M8b): a message of the unreliable lane
 *   that is lost is gone, one may overtake another, and one may arrive twice
 *   (`duplicate`); the reliable lane is a stream of its own beside it, so its
 *   resends hold no command up — and it may lose less than the datagrams do,
 *   or nothing (`streamLoss`: a loss on the datagram lane alone).
 *
 * The dice are the way's own (core/rng.ts, seeded): the same link gives the
 * same delays every run, which is what lets a test name its numbers.
 */
import { Rng } from "../core/rng";
import type { Lane } from "./link";

export interface LinkConditions {
  /** Milliseconds a message takes, one way (default 0). */
  readonly latency?: number;
  /** How much that varies: each message takes `latency` ± up to this many ms, evenly (default 0). */
  readonly jitter?: number;
  /** The share of messages lost on the way, 0..1 (default 0). */
  readonly loss?: number;
  /** The share of a stream's messages lost — each comes late, and holds up what follows; default: `loss`, the same wire carries both. */
  readonly streamLoss?: number;
  /** The share of datagrams that arrive twice, 0..1 (default 0). */
  readonly duplicate?: number;
}

/** What carries the lanes, and so what a loss costs (see the header). */
export type LaneModel = "stream" | "datagram";

/** After a round trip a lost segment is known to be lost; this much longer (ms: three more segments at 64 Hz) and it is on its way again. */
export const RESEND_AFTER = 50;

const clamp01 = (v: number | undefined): number => (v !== undefined && v > 0 ? Math.min(1, v) : 0);
const atLeast0 = (v: number | undefined): number => (v !== undefined && Number.isFinite(v) && v > 0 ? v : 0);

/** What a way counts: messages gone for good (datagrams), and messages sent again (a stream's losses). */
export interface WayCounts {
  lost: number;
  resent: number;
}

export class Way {
  readonly latency: number;
  readonly jitter: number;
  readonly loss: number;
  readonly streamLoss: number;
  readonly duplicate: number;
  private readonly rng: Rng;
  /** When the last message of each stream arrives: none of that stream arrives before it. */
  private streamDue = 0;
  private reliableDue = 0;

  constructor(
    conditions: LinkConditions,
    private readonly model: LaneModel,
    /** How late a stream's lost message is (ms): the time to notice and send it again. */
    private readonly resend: number,
    seed: number,
    /** Where its losses are counted (the link's own account). */
    private readonly counts: WayCounts,
  ) {
    this.latency = atLeast0(conditions.latency);
    this.jitter = atLeast0(conditions.jitter);
    this.loss = clamp01(conditions.loss);
    this.streamLoss = conditions.streamLoss === undefined ? this.loss : clamp01(conditions.streamLoss);
    this.duplicate = clamp01(conditions.duplicate);
    this.rng = new Rng(seed);
  }

  /** When a message sent at `now` on `lane` arrives (ms on the link's clock); null: never. */
  schedule(now: number, lane: Lane): number | null {
    // (Both draws are made for every message, whatever becomes of it: one more message never shifts the others' dice.)
    const wobble = this.jitter > 0 ? (this.rng.next() * 2 - 1) * this.jitter : 0;
    const chance = this.loss > 0 || this.streamLoss > 0 ? this.rng.next() : 1;
    const flight = Math.max(0, this.latency + wobble);
    if (this.model === "datagram" && lane === "unreliable") {
      if (!(chance < this.loss)) return now + flight;
      this.counts.lost++;
      return null;
    }
    const dropped = chance < this.streamLoss;
    if (dropped) this.counts.resent++;
    const own = now + flight + (dropped ? this.resend : 0);
    if (this.model === "stream") return (this.streamDue = Math.max(this.streamDue, own));
    return (this.reliableDue = Math.max(this.reliableDue, own));
  }

  /**
   * When the second copy of a datagram that arrives at `due` comes (ms on the link's clock); null: it comes once.
   * Asked for a datagram that does arrive, on a way that makes copies: no other way's dice are drawn for it.
   */
  again(due: number): number | null {
    if (this.duplicate <= 0 || !(this.rng.next() < this.duplicate)) return null;
    return due + this.rng.next() * Math.max(1, this.jitter * 2);
  }
}
