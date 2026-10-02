/**
 * The frame-rate cap (Settings › Video › Frame rate): the page is offered a
 * frame at every beat of the display, and under a cap it passes over the ones
 * that come before the next is due. Pure: the game asks once a beat
 * (client/game.ts) and draws when the answer is yes.
 *
 * The next frame is due one gap after this one was — so the rate is the
 * cap's on average, whatever the display's beat —, or a gap from now when
 * that has already gone by: a hitch is not made up for with a burst of frames. A frame that comes a
 * moment before it is due is drawn (the display's beat, not the clock,
 * decides the rest).
 */

/** A frame this close before it is due (ms) is drawn. */
export const CAP_SLACK_MS = 1;

export class FrameCap {
  /** The least time between two frames (ms); 0: no cap. */
  private gap = 0;
  /** When the next frame is due (ms, the page's clock). */
  private due = 0;

  /** Frames a second at most (0, or anything that is no rate: no cap). */
  set fps(fps: number) {
    this.gap = Number.isFinite(fps) && fps > 0 ? 1000 / fps : 0;
  }

  get fps(): number {
    return this.gap > 0 ? 1000 / this.gap : 0;
  }

  /** Is the frame offered at `now` (ms) drawn? True without a cap. */
  take(now: number): boolean {
    if (this.gap <= 0) return true;
    if (now < this.due - CAP_SLACK_MS) return false;
    const next = this.due + this.gap;
    this.due = next < now ? now + this.gap : next;
    return true;
  }
}
