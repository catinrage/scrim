/**
 * Every player's round trip, as its match's server measures it (the scoreboard's PING column: ui/scoreboard.ts).
 *
 * - **Measured here**, not reported: a few times a second each client is sent an `echo` — a key it could not foresee
 *   — and sends it back at once (`echoed`); the time between the two, on the host's own clock, is one round trip. A
 *   client can answer late, and read slower than it is; it cannot answer what it was not asked yet, so it never
 *   reads quicker. One echo is out at a time: an answer with another key, a second answer, or one nobody asked for
 *   changes nothing.
 * - **A figure** is the quickest round trip of the last two seconds (as the client's own figure is the quickest of
 *   late: client/net/timeline.ts), in whole milliseconds, `LATENCY_MOST` at most. A client that has not answered in
 *   that long has none.
 * - **Told beside the roster**: about once a second every client that is in the match — a watcher too — is sent the
 *   figures that changed since it was last told (`latency`: net/protocol.ts), by soldier. A bot has none. A soldier
 *   whose figure is gone (its player left) is taken back (`LATENCY_NONE`).
 *
 * Real time, and so **not the sim's**: nothing of it is in the state, a replay or a hash. A host without a clock
 * (`ServerOptions.now`: a match stepped inside its client's frame) measures nothing and says nothing.
 */
import { LATENCY_AWAY, LATENCY_MOST, LATENCY_NONE } from "../net/protocol";
import type { Seat } from "./seat";

/** An echo goes out this often (ms): eight to a figure. */
export const ECHO_EVERY_MS = 250;
/** An echo not answered in this long is given up (ms): the next goes out with another key. */
export const ECHO_LOST_MS = 2000;
/** A figure is the quickest round trip of the last … ms. */
export const LATENCY_WINDOW_MS = 2000;
/** The figures are told this often (ms). */
export const LATENCY_TELL_MS = 1000;

/** The round trips kept of a client: more than a window holds. */
const KEPT = 12;
/** The most jitter above the median a rewind cap credits (ms: two ticks — covers honest jitter, bounds selective echo delay). */
const REWIND_JITTER_MOST = 32;
/** Scratch buffer for `Echoes.bound` (synchronous, at most `KEPT` entries). */
const samples: number[] = [];

/** A client's echoes, as its seat keeps them. */
export class Echoes {
  /** The key of the echo that is out, and when it went (ms on the host's clock; NaN: none is out). */
  key = 0;
  sentAt = Number.NaN;
  /** When the last echo went (ms). */
  lastAt = Number.NEGATIVE_INFINITY;
  /** The round trips measured of late: when each answer came, and how long it took (ms), the oldest first. */
  readonly at: number[] = [];
  readonly took: number[] = [];
  /** What this client was last told of each soldier's figure. */
  readonly told = new Map<number, number>();
  /** Since when it has said nothing (ms: the last word of its — any message —, or the first echo it was sent; NaN: it was asked nothing yet). */
  since = Number.NaN;

  /** The quickest round trip of the window that ends at `now`, as it is told (see the header); null: none. */
  figure(now: number): number | null {
    let best = Number.POSITIVE_INFINITY;
    for (let i = 0; i < this.at.length; i++) if (now - this.at[i]! <= LATENCY_WINDOW_MS && this.took[i]! < best) best = this.took[i]!;
    return best === Number.POSITIVE_INFINITY ? null : Math.min(LATENCY_MOST, Math.max(0, Math.round(best)));
  }

  /**
   * The slowest round trip of the window that ends at `now` (ms, `LATENCY_MOST` at most; null: none).
   */
  worst(now: number): number | null {
    let most = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < this.at.length; i++) if (now - this.at[i]! <= LATENCY_WINDOW_MS && this.took[i]! > most) most = this.took[i]!;
    return most === Number.NEGATIVE_INFINITY ? null : Math.min(LATENCY_MOST, Math.max(0, most));
  }

  /**
   * Robust round-trip estimate for the window ending at `now` (ms, `LATENCY_MOST` at most; null: none): the lower
   * median plus the upper-quartile spread capped at `REWIND_JITTER_MOST` (server/match-server.ts: the rewind cap).
   * Covers honest link jitter (75th percentile for normal jitter) while resisting selective delay of occasional echoes.
   */
  bound(now: number): number | null {
    samples.length = 0;
    for (let i = 0; i < this.at.length; i++) {
      if (now - this.at[i]! <= LATENCY_WINDOW_MS) samples.push(Math.min(LATENCY_MOST, Math.max(0, this.took[i]!)));
    }
    const n = samples.length;
    if (n === 0) return null;
    if (n === 1) return samples[0]!;
    samples.sort((a, b) => a - b);
    const med = samples[(n - 1) >> 1]!;
    const q3 = samples[Math.floor((n - 1) * 0.75)]!;
    return Math.min(LATENCY_MOST, med + Math.min(q3 - med, REWIND_JITTER_MOST));
  }
}

/** Keys for a host that hands in no dice of its own (a test, a match in its player's page): a client could work them out, and nothing rides on it there. */
export function usualKeys(): () => number {
  let n = 0x9e3779b9;
  return () => {
    n = (Math.imul(n ^ (n >>> 15), 0x2c1b3c6d) + 0x297a2d39) >>> 0;
    return (n ^ (n >>> 13)) >>> 0;
  };
}

export class Latency {
  /** When the figures were last told (ms). */
  private toldAt = Number.NEGATIVE_INFINITY;

  constructor(
    /** The host's clock, ms. */
    private readonly now: () => number,
    /** The host's dice: a number nobody outside can foresee, 0 .. 2³² − 1. */
    private readonly random: () => number,
  ) {}

  /**
   * Once a wake of the host: the echoes now due go out — to every client that is in the match —, and about once a
   * second each of them is told the figures that changed.
   */
  beat(seats: Iterable<Seat>): void {
    const now = this.now();
    for (const seat of seats) {
      // (One that waits says one thing — that it is ready — and is measured once it is in; one whose link is down has nobody to answer.)
      if (seat.waiting || seat.away) continue;
      const e = seat.echoes;
      const out = !Number.isNaN(e.sentAt);
      if ((out && now - e.sentAt < ECHO_LOST_MS) || now - e.lastAt < ECHO_EVERY_MS) continue;
      e.key = this.random() >>> 0;
      e.sentAt = e.lastAt = now;
      if (Number.isNaN(e.since)) e.since = now;
      seat.end.send({ t: "echo", n: ++seat.sent, key: e.key });
    }
    if (now - this.toldAt < LATENCY_TELL_MS) return;
    this.toldAt = now;
    this.tell(seats, now);
  }

  /** `seat`'s client sent an echo back: one round trip, when it is the echo that is out — once. */
  answered(seat: Seat, key: unknown): void {
    const e = seat.echoes;
    if (Number.isNaN(e.sentAt) || typeof key !== "number" || key !== e.key) return;
    const now = this.now();
    e.since = now;
    e.at.push(now);
    e.took.push(Math.max(0, now - e.sentAt));
    if (e.at.length > KEPT) {
      e.at.shift();
      e.took.shift();
    }
    e.sentAt = Number.NaN;
  }

  /** `seat`'s client said something (any message: an echo answered late, a command): its link carries its words. */
  heard(seat: Seat): void {
    if (!Number.isNaN(seat.echoes.since)) seat.echoes.since = this.now();
  }

  /**
   * How long `seat`'s client has said nothing (ms; 0: it was asked nothing yet, or its link is known to be down):
   * a link that says nothing for long is lost, whatever its socket says (server/people.ts `SILENT_MS`).
   */
  silent(seat: Seat): number {
    const since = seat.echoes.since;
    return Number.isNaN(since) || seat.away || seat.waiting ? 0 : Math.max(0, this.now() - since);
  }

  /** Every client in the match is told the figures that are not what it was last told. */
  private tell(seats: Iterable<Seat>, now: number): void {
    const figures = new Map<number, number>();
    for (const seat of seats) {
      if (seat.waiting || seat.soldier < 0) continue;
      const ms = seat.away ? LATENCY_AWAY : seat.echoes.figure(now);
      if (ms !== null) figures.set(seat.soldier, ms);
    }
    for (const seat of seats) {
      if (seat.waiting || seat.away) continue;
      const told = seat.echoes.told;
      const of: [number, number][] = [];
      for (const [id, ms] of figures) {
        if (told.get(id) === ms) continue;
        told.set(id, ms);
        of.push([id, ms]);
      }
      for (const id of told.keys()) {
        if (figures.has(id)) continue;
        told.delete(id);
        of.push([id, LATENCY_NONE]);
      }
      if (of.length > 0) seat.end.send({ t: "latency", n: ++seat.sent, of });
    }
  }
}
