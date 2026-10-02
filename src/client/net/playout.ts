/**
 * The play-out of the server's states (docs/plan M8.5: the interpolation
 * buffer): they arrive unevenly and are shown evenly — a little behind the
 * newest, at the server's own beat — so that what is drawn of the others is
 * always between two states the server sent, and their events fall on the
 * same timeline (a state's events are heard as it is shown).
 *
 * It keeps the states that wait (`push`) and a clock of its own (`time`, in
 * the server's ticks): the instant being drawn. The clock runs behind the
 * server's (client/net/server-clock.ts) by `PLAY_BEHIND` ticks and by what
 * the link's jitter asks; it is slewed, never set, unless it has fallen far
 * behind (`PLAY_JUMP`):
 *
 * - a state is shown once the clock has reached the one before it (`next`),
 *   and the picture blends from that one to it (`alpha`);
 * - what comes after the newest state is not known, and is not drawn: with
 *   little known ahead the clock slows (the bridge: `BRIDGE`), and at the
 *   newest state it stands — a late state is met by a picture that eases and
 *   then holds, never by bodies carried on into walls;
 * - when the states come again the clock runs fast until it is where it
 *   should be (`PLAY_FASTER`): nothing on the way is skipped.
 */
import { BRIDGE, BRIDGE_LEAST, PLAY_BEHIND, PLAY_FASTER, PLAY_GAIN, PLAY_JUMP, PLAY_KEEP, PLAY_SLOWER, PLAY_SPARE } from "./tuning";

/** What is played out: anything that says which of the server's ticks it is of. */
export interface Stepped {
  readonly step: number;
}

/** How far behind the server's clock the play-out runs (ticks), for a link whose states have come up to `late` ticks late. */
export const playBehind = (late: number): number => Math.max(PLAY_BEHIND, 1 + late + PLAY_SPARE);

export class Playout<M extends Stepped> {
  private readonly queue: M[] = [];
  /** The instant being drawn, in the server's ticks. */
  time: number;
  /** The tick of the state shown, and of the one shown before it: the picture is between the two. */
  shown: number;
  private before: number;
  /** The newest tick a state has brought. */
  newest: number;
  /** How fast it ran over the last `advance`, real time = 1 (the net graph's; tests). */
  rate = 1;
  /** The state `next` last handed out is of a new tick (not one sent between two ticks: an action's). */
  fresh = false;

  /** `step`: the tick of the state the client starts from (the hello's). */
  constructor(step: number) {
    this.time = this.shown = this.before = this.newest = step;
  }

  /** A state arrived. */
  push(message: M): void {
    this.queue.push(message);
    if (message.step > this.newest) this.newest = message.step;
  }

  /** States that wait to be shown. */
  get waiting(): number {
    return this.queue.length;
  }

  /** How much is known ahead of what is drawn, in ticks. */
  get room(): number {
    return this.newest - this.time;
  }

  /**
   * `ticks` of the client's own count have passed; `target`: where the clock should be now (the server's clock less
   * what it runs behind). The clock moves on — a little faster or slower than real time to close on its target, slower
   * still with little known ahead — and never past the newest state.
   */
  advance(ticks: number, target: number): void {
    if (ticks <= 0) return;
    // (How far behind it would be, had it run at real time.)
    const behind = target - (this.time + ticks);
    if (behind > PLAY_JUMP) {
      this.time = Math.min(target, this.newest);
      this.rate = 1;
      return;
    }
    let rate = 1 + Math.min(PLAY_FASTER, Math.max(-PLAY_SLOWER, behind * PLAY_GAIN));
    const room = this.newest - this.time;
    if (room < BRIDGE) rate = Math.min(rate, Math.max(BRIDGE_LEAST, room / BRIDGE));
    this.time = Math.min(this.time + ticks * rate, this.newest);
    this.rate = rate;
  }

  /**
   * The next state whose time has come — the clock has reached the state shown — taken off the queue; null: none.
   * Whoever shows it captures the state before it first (what the picture blends from).
   */
  next(): M | null {
    const m = this.queue[0];
    if (!m || this.time < this.shown) return null;
    this.queue.shift();
    this.fresh = m.step > this.shown;
    if (this.fresh) {
      this.before = this.shown;
      this.shown = m.step;
    }
    return m;
  }

  /**
   * More states wait than are kept (`PLAY_KEEP`: nobody has been showing them — the frames have stopped): the oldest,
   * to be shown now whatever the clock says; null: none too many.
   */
  spill(): M | null {
    if (this.queue.length <= PLAY_KEEP) return null;
    if (this.time < this.shown) this.time = this.shown;
    return this.next();
  }

  /** Everything that waits is shown now (the match stands still: there is nothing to run behind). */
  drain(): void {
    this.time = this.newest;
  }

  /** How far the picture stands between the state shown before and the one shown, 0..1 (1: at the state shown, where it holds). */
  get alpha(): number {
    const span = this.shown - this.before;
    return span <= 0 ? 1 : Math.min(1, Math.max(0, (this.time - this.before) / span));
  }
}
