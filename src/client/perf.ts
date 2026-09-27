/**
 * Adaptive resolution (ported from Sonic Sense's App): lower the internal
 * render scale when frames run long, creep back up when there is headroom.
 */
export interface Scalable {
  renderScale: number;
}

export class AdaptiveResolution {
  private acc = 0;
  private frames = 0;
  private cooldown = 3;
  /** Frame-time stats for the debug overlay (seconds). */
  lastAverage = 0;

  constructor(private readonly target: Scalable) {}

  /** Give the resolution a few seconds to settle (after loading). */
  settle(seconds = 2): void {
    this.cooldown = seconds;
  }

  update(frameSeconds: number): void {
    // Ignore hidden-tab gaps; react at once to a single catastrophically slow frame.
    if (frameSeconds > 1) return;
    const r = this.target;
    if (frameSeconds > 0.12 && this.cooldown <= 0 && r.renderScale > 0.5) {
      r.renderScale = Math.max(0.5, r.renderScale - 0.2);
      this.cooldown = 2;
      this.acc = 0;
      this.frames = 0;
      return;
    }
    this.cooldown -= frameSeconds;
    this.acc += frameSeconds;
    this.frames++;
    if (this.acc < 1) return;
    const avg = this.acc / this.frames;
    this.lastAverage = avg;
    this.acc = 0;
    this.frames = 0;
    if (this.cooldown > 0) return;
    if (avg > 0.024 && r.renderScale > 0.5) {
      r.renderScale = Math.max(0.5, r.renderScale - 0.1);
      this.cooldown = 4;
    } else if (avg < 0.0175 && r.renderScale < 1) {
      r.renderScale = Math.min(1, r.renderScale + 0.05);
      this.cooldown = 12;
    }
  }
}
