/**
 * The clock the player's commands are stamped by (docs/plan M8.3): each
 * command is for one of the server's ticks, and has to be there before that
 * tick is made — so the client's command clock runs **ahead** of the
 * server's, by the way there and back and a little to spare.
 *
 * How much is not guessed. The clock is the client's own count of ticks
 * (client/net/server-clock.ts `ticks`) plus an offset, and with every state
 * the server says how early the latest of the client's commands came
 * (`lead`: net/protocol.ts). The offset the clock had as it sent that
 * command, less that lead, is the offset the link **needed** then: with it
 * the command would have come exactly as its tick was made. The clock aims
 * for the most the link has needed of late and `LEAD_SPARE` over — the round
 * trip, how long a command sat before a frame sent it, a repeat that made up
 * for a lost message. A need more than `STALL` over the least of the last
 * few is a stall, and is not aimed for: the server holds the soldier's last
 * command through it.
 *
 * Nothing is compared across the link but tick numbers, and nothing here
 * hangs on when the states arrive: the way down may jitter as it likes.
 *
 * The clock is slewed toward its aim: short of it by more than a tick it
 * jumps — the ticks it passes over would have come late — and it never goes
 * back: a tick's commands are sent once (`next` hands out each tick one
 * time, in order). Ahead of its aim by more than a stall's length — the
 * server's own clock fell behind: its host froze a moment, and the ticks it
 * dropped are gone for good — it stands until the aim has caught up, so the
 * commands already sent are taken as their ticks come and the player's keys
 * answer again as soon as the server's clock allows.
 */
import { BURST, LEAD_FASTER, LEAD_GAIN, LEAD_JUMP, LEAD_SETTLE, LEAD_SETTLING, LEAD_SLOWER, LEAD_SPARE, LEAD_START, LEAD_WINDOW, STALL } from "./tuning";

/** Ticks whose send is remembered until the server tells of them. */
const SENT_KEPT = 256;
/** The needs the least is taken of: the last few (an eighth of a second), so that a link that turned slower for good is followed at once and one stalled command is not. */
const RECENT = 8;

export class CommandClock {
  /** The tick whose commands are due now, and a fraction on the way to the next. */
  time: number;
  /** The last tick handed out. */
  last: number;
  /** The offset from the client's own count it aims to run at (ticks). */
  aim: number;
  /** What the link needed of late, as offsets from the client's own count: the least of the last few, and the most that was no stall (NaN: the server has not said yet). */
  least = Number.NaN;
  most = Number.NaN;
  /** The least it needed in the whole window: the quickest round trip (the ping's). */
  quickest = Number.NaN;
  /** The last `LEAD_WINDOW` needs the server has told of. */
  private readonly needs = new Float64Array(LEAD_WINDOW);
  private count = 0;
  private head = 0;
  /** The clock's offset from the client's own count as each tick of late was sent (by tick, modulo). */
  private readonly offsets = new Float64Array(SENT_KEPT);
  private readonly offsetOf = new Float64Array(SENT_KEPT).fill(-1);

  /** `local`: the client's own count of ticks; `server`: the server's clock as the client joins (its hello's tick). */
  constructor(local: number, server: number) {
    this.time = server + LEAD_START;
    this.last = Math.floor(this.time);
    this.aim = this.time - local;
  }

  /** The server tells how a command came: the one for tick `of`, `lead` ticks before that tick was due (under 0: after). */
  heard(of: number, lead: number): void {
    const slot = of % SENT_KEPT;
    if (this.offsetOf[slot] !== of) return;
    this.needs[this.head] = this.offsets[slot]! - lead;
    this.head = (this.head + 1) % LEAD_WINDOW;
    const n = (this.count = Math.min(LEAD_WINDOW, this.count + 1));
    let least = Number.POSITIVE_INFINITY;
    for (let i = 1; i <= Math.min(RECENT, n); i++) least = Math.min(least, this.needs[(this.head - i + LEAD_WINDOW) % LEAD_WINDOW]!);
    let most = least;
    let quickest = least;
    for (let i = 0; i < n; i++) {
      const need = this.needs[i]!;
      if (need > most && need <= least + STALL) most = need;
      if (need < quickest) quickest = need;
    }
    this.least = least;
    this.most = most;
    this.quickest = quickest;
    // (Settling: the link's worst has not been seen yet.)
    this.aim = most + LEAD_SPARE + (this.settled ? 0 : 1);
  }

  /** The server has told of a second's commands: the clock knows its link. */
  private get settled(): boolean {
    return this.count >= LEAD_SETTLING;
  }

  /** `ticks` of the client's own count have passed, and it stands at `local`: the clock moves on, closing on its aim. */
  advance(ticks: number, local: number): void {
    if (ticks <= 0) return;
    const short = local + this.aim - (this.time + ticks);
    if (short > (this.settled ? LEAD_JUMP : LEAD_SETTLE)) {
      // Those between would come late: passed over (the server holds the soldier's last command for them).
      this.time = local + this.aim;
      this.last = Math.max(this.last, Math.floor(this.time) - 1);
      return;
    }
    // Far ahead of where it should be (the server's clock fell behind): it stands until the aim has caught up.
    if (short < -STALL) return;
    this.time += ticks * (1 + Math.min(LEAD_FASTER, Math.max(-LEAD_SLOWER, short * LEAD_GAIN)));
    // (A long hitch: only the newest are worth sampling.)
    if (Math.floor(this.time) - this.last > BURST) this.last = Math.floor(this.time) - BURST;
  }

  /** The next tick whose commands are due — each tick once, in order — as the client's own count stands at `local`; null: none yet. */
  next(local: number): number | null {
    if (Math.floor(this.time) <= this.last) return null;
    const tick = ++this.last;
    const slot = tick % SENT_KEPT;
    this.offsetOf[slot] = tick;
    this.offsets[slot] = this.time - local;
    return tick;
  }

  /** How far the picture of the player's own soldier stands between its last tick and the one before, 0..1. */
  get alpha(): number {
    return Math.min(1, Math.max(0, this.time - this.last));
  }
}
