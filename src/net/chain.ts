/**
 * A client's hold on its server's states when they may come as datagrams (net/protocol.ts "States as datagrams"):
 * lost, late, twice or out of order. Each state says its number (`count`) and the state its patch is against
 * (`from`); the client may take it when it holds that one **or any since**, and is then at that state:
 *
 * - one no newer than the state it holds is dropped (a late one, a copy): nothing of it is new;
 * - one whose base it does not hold yet waits, a few of the newest at most (its base is on the reliable lane, and
 *   arrives): taken as soon as that is here;
 * - anything else is taken, in the order of its number.
 *
 * **Events** are numbered too (`said`: the first of a state's): a state brings again what the client may not have
 * heard, so of each state taken only the events past the last one heard are kept — none twice, none out of order.
 * Where a state's events begin after the next one waited for (those between were lost with their states), none of
 * them is taken: the server sends them again from the first one missing, once it hears.
 *
 * What the client holds and has heard (`have`, `heard`) goes back to the server with its commands; the server makes
 * its next states against that (server/sending.ts). On a link with one stream every state is the one after the
 * last, says none of this, and is taken as it comes.
 *
 * Pure: no clock, nothing of the client's. Whoever shows the states (client/replica-driver.ts) is handed them in
 * order by `take`.
 */
import type { StateMessage } from "./protocol";

/** The most states kept waiting for their base: the newest ones. */
export const EARLY_MOST = 8;
/** A state that still waits once this many more have arrived waits for one that was lost, not for one that is late: the client says so (`Chain.stuck`). */
export const STUCK_AFTER = 2;

export class Chain {
  /** The number of the newest state taken (the hello's state is 0). */
  have = 0;
  /** Events taken so far: the number of the next one waited for. */
  heard = 0;
  /** States dropped — one no newer than the one held —, states passed over (never taken: lost, or late), and events not taken yet because some before them are missing (tests, the net graph). */
  stale = 0;
  skipped = 0;
  gaps = 0;
  /** States that came before their base, by their number, and how many states have arrived since each. */
  private readonly early: { readonly count: number; readonly from: number; readonly message: StateMessage; since: number }[] = [];

  /**
   * A state arrived: every state that may be taken now, in order, is handed to `out` — this one, and what waited for
   * it — each with the events not heard before. (`out` is called before `take` returns.)
   */
  take(message: StateMessage, out: (state: StateMessage) => void): void {
    for (const e of this.early) e.since++;
    const count = message.count ?? this.have + 1;
    if (!(count > this.have)) {
      this.stale++;
      return;
    }
    // (A whole state stands to nothing; any other to the one before it, unless it says which.)
    const from = message.snapshot !== undefined ? 0 : (message.from ?? count - 1);
    if (from > this.have) return this.wait(count, from, message);
    this.accept(count, message, out);
    // What waited for this one, or for one taken since: the oldest that fits, until none does.
    const early = this.early;
    while (early.length > 0) {
      let pick = -1;
      for (let i = early.length - 1; i >= 0; i--) {
        const e = early[i]!;
        // (One no newer than what is held now has nothing new.)
        if (e.count <= this.have) {
          early.splice(i, 1);
          if (pick > i) pick--;
        } else if (e.from <= this.have && (pick < 0 || e.count < early[pick]!.count)) pick = i;
      }
      if (pick < 0) break;
      const [next] = early.splice(pick, 1);
      this.accept(next!.count, next!.message, out);
    }
  }

  private wait(count: number, from: number, message: StateMessage): void {
    const early = this.early;
    if (early.some((e) => e.count === count)) return;
    early.push({ count, from, message, since: 0 });
    if (early.length <= EARLY_MOST) return;
    // (The oldest goes: the newest are the ones worth having once their base is here.)
    let oldest = 0;
    for (let i = 1; i < early.length; i++) if (early[i]!.count < early[oldest]!.count) oldest = i;
    early.splice(oldest, 1);
  }

  private accept(count: number, message: StateMessage, out: (state: StateMessage) => void): void {
    this.skipped += count - this.have - 1;
    this.have = count;
    const events = message.events;
    const said = message.said ?? this.heard;
    let fresh = events;
    if (said > this.heard) {
      // Some before these are missing: none is taken (see the header).
      if (events.length > 0) fresh = [];
      this.gaps++;
    } else {
      const known = this.heard - said;
      if (known > 0) fresh = known >= events.length ? [] : events.slice(known);
      this.heard = Math.max(this.heard, said + events.length);
    }
    out(fresh === events ? message : { ...message, events: fresh });
  }

  /** How many states wait for their base. */
  get waiting(): number {
    return this.early.length;
  }

  /** A state waits for one that is not coming (see `STUCK_AFTER`): the server should make the next against what is held. */
  get stuck(): boolean {
    for (const e of this.early) if (e.since >= STUCK_AFTER) return true;
    return false;
  }
}
