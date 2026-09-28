/**
 * An element's CSS size, measured only when it may have changed (M6
 * performance pass). Reading clientWidth every frame forces the browser to lay
 * the page out there and then (the HUD has just changed the DOM); here a
 * ResizeObserver (and the window's resize event, for browsers without one)
 * marks the size stale, and the next read measures it once.
 */
export class ElementSize {
  private w = 0;
  private h = 0;
  private stale = true;

  constructor(private readonly el: HTMLElement) {
    const mark = (): void => {
      this.stale = true;
    };
    if (typeof ResizeObserver !== "undefined") new ResizeObserver(mark).observe(el);
    if (typeof window !== "undefined") window.addEventListener("resize", mark);
  }

  /** Measure again at the next read (after a change the observers cannot see). */
  invalidate(): void {
    this.stale = true;
  }

  get width(): number {
    this.measure();
    return this.w;
  }

  get height(): number {
    this.measure();
    return this.h;
  }

  private measure(): void {
    if (!this.stale) return;
    this.stale = false;
    this.w = Math.max(1, this.el.clientWidth);
    this.h = Math.max(1, this.el.clientHeight);
  }
}
