/**
 * The clock the player's commands are stamped by (docs/plan M8.3): each
 * command is for one of the server's ticks, and has to be there before that
 * tick is made — so the client runs **ahead** of the server's clock as it
 * sees it (client/net/server-clock.ts), by the way there and back and a
 * little to spare.
 *
 * How much is not guessed: with every state the server says how early the
 * latest of the client's commands came (`lead`: net/protocol.ts). The client
 * knows how far ahead its clock ran when it sent that one; the difference is
 * what the link **needed** of it then — the round trip, and how long the
 * command sat before a frame sent it. The clock aims to run ahead by the
 * most the link has needed of late and `LEAD_SPARE` over; what was needed
 * that is more than `STALL` beyond the least is a stall, and is not aimed
 * for (the server holds the soldier's last command through it).
 *
 * The clock is slewed toward its aim: short of it by more than a tick it
 * jumps — the ticks it passes over would have come late — and it never goes
 * back: a tick's commands are sent once (`next` hands out each tick one
 * time, in order).
 */
import { BURST, LEAD_FASTER, LEAD_GAIN, LEAD_JUMP, LEAD_SLOWER, LEAD_SPARE, LEAD_START, STALL, WINDOW } from "./tuning";

/** Ticks whose send is remembered until the server tells of them. */
const SENT_KEPT = 256;

export class CommandClock {
  /** The tick whose commands are due now, and a fraction on the way to the next. */
  time: number;
  /** The last tick handed out. */
  last: number;
  /** How far ahead of the server's clock it aims to run (ticks). */
  aim = LEAD_START;
  /** What the link needed of late: the least (a round trip, in ticks: the ping) and the most that was no stall. */
  least = Number.NaN;
  most = Number.NaN;
  /** The last `WINDOW` needs the server has told of. */
  private readonly needs = new Float64Array(WINDOW);
  private count = 0;
  private head = 0;
  /** How far ahead the clock ran as each tick of late was sent (by tick, modulo). */
  private readonly ahead = new Float64Array(SENT_KEPT);
  private readonly aheadOf = new Int32Array(SENT_KEPT).fill(-1);

  /** `server`: the server's clock as the client joins (its hello's tick). */
  constructor(server: number) {
    this.time = server + LEAD_START;
    this.last = Math.floor(this.time);
  }

  /** The server tells how a command came: the one for tick `of`, `lead` ticks before that tick was due (under 0: after). */
  heard(of: number, lead: number): void {
    const slot = of % SENT_KEPT;
    if (this.aheadOf[slot] !== of) return;
    this.needs[this.head] = this.ahead[slot]! - lead;
    this.head = (this.head + 1) % WINDOW;
    const n = (this.count = Math.min(WINDOW, this.count + 1));
    let least = Number.POSITIVE_INFINITY;
    for (let i = 0; i < n; i++) if (this.needs[i]! < least) least = this.needs[i]!;
    let most = least;
    for (let i = 0; i < n; i++) if (this.needs[i]! > most && this.needs[i]! <= least + STALL) most = this.needs[i]!;
    this.least = least;
    this.most = most;
    this.aim = most + LEAD_SPARE;
  }

  /**
   * `ticks` of the client's own count have passed, and the server's clock stands at `server`: the clock moves on,
   * closing on its aim.
   */
  advance(ticks: number, server: number): void {
    if (ticks <= 0) return;
    const short = server + this.aim - (this.time + ticks);
    if (short > LEAD_JUMP) {
      // Those between would come late: passed over (the server holds the soldier's last command for them).
      this.time = server + this.aim;
      this.last = Math.max(this.last, Math.floor(this.time) - 1);
      return;
    }
    this.time += ticks * (1 + Math.min(LEAD_FASTER, Math.max(-LEAD_SLOWER, short * LEAD_GAIN)));
    // (A long hitch: only the newest are worth sampling.)
    if (Math.floor(this.time) - this.last > BURST) this.last = Math.floor(this.time) - BURST;
  }

  /** The next tick whose commands are due — each tick once, in order — as the server's clock stands at `server`; null: none yet. */
  next(server: number): number | null {
    if (Math.floor(this.time) <= this.last) return null;
    const tick = ++this.last;
    const slot = tick % SENT_KEPT;
    this.aheadOf[slot] = tick;
    this.ahead[slot] = this.time - server;
    return tick;
  }

  /** How far the picture of the player's own soldier stands between its last tick and the one before, 0..1. */
  get alpha(): number {
    return Math.min(1, Math.max(0, this.time - this.last));
  }
}
