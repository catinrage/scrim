/**
 * The crosshair (PLAN §3 "Readable at a glance", §4 Controls): drawn at the
 * cursor — the OS cursor is hidden over the game — with its four ticks
 * standing off the centre by the current spread cone, projected at the aim
 * distance. Hit markers flash diagonal ticks round it (a red ring on a kill;
 * heavier amber ticks for a solid hit, a round through the body's centre),
 * and the optional hit flash lights the ticks themselves.
 */
import { el, replay } from "./dom";

/** Seconds the hit flash lasts. */
const FLASH_TIME = 0.12;
/** How fast the drawn gap follows the spread (1/s): shots bloom it quickly, recovery eases it back. */
const GAP_RATE = 26;

export class Crosshair {
  readonly root: HTMLElement;
  private readonly marker: HTMLElement;
  private gap = 8;
  private target = 8;
  private flash = 0;
  private shown = false;
  private lastX = -1;
  private lastY = -1;
  private lastGap = -1;

  constructor(mount: HTMLElement) {
    this.root = el("div", "crosshair");
    this.root.setAttribute("aria-hidden", "true");
    for (const side of ["n", "e", "s", "w"]) this.root.append(el("i", `ch-tick ch-tick--${side}`));
    this.root.append(el("i", "ch-dot"));
    this.marker = el("div", "hitmarker");
    for (const side of ["ne", "se", "sw", "nw"]) this.marker.append(el("i", `hm-tick hm-tick--${side}`));
    this.marker.append(el("i", "hm-ring"));
    this.root.append(this.marker);
    mount.append(this.root);
  }

  /** A hit by the local player: 1 hit, 2 kill; `solid`: through the body's centre. `flash` lights the ticks (settings.hitFlash). */
  hit(level: 1 | 2, flash: boolean, solid = false): void {
    this.marker.classList.toggle("is-kill", level === 2);
    this.marker.classList.toggle("is-solid", solid && level !== 2);
    replay(this.marker, "is-on");
    if (flash) this.flash = FLASH_TIME;
  }

  /**
   * Once per game update (the step's real time): ease the gap toward the
   * spread's `target` px and run the hit flash down. Kept out of place() so
   * the harness's stepped frames move it too.
   */
  tick(dt: number, target: number): void {
    this.target = target;
    this.gap += (target - this.gap) * Math.min(1, dt * GAP_RATE);
    if (!Number.isFinite(this.gap)) this.gap = target;
    this.flash = Math.max(0, this.flash - dt);
  }

  /** Place the crosshair at (x, y) CSS px; hidden while scoped, dead, or in a menu. */
  place(x: number, y: number, visible: boolean): void {
    if (visible !== this.shown) {
      this.shown = visible;
      this.root.classList.toggle("is-hidden", !visible);
    }
    this.root.classList.toggle("is-flash", this.flash > 0);
    const gx = Math.round(this.gap * 2) / 2;
    if (x !== this.lastX || y !== this.lastY) {
      this.lastX = x;
      this.lastY = y;
      this.root.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    }
    if (gx !== this.lastGap) {
      this.lastGap = gx;
      this.root.style.setProperty("--gap", `${gx}px`);
    }
  }

  /** The drawn gap and the spread's gap it eases toward (px), for scenarios. */
  get currentGap(): number {
    return this.gap;
  }

  get targetGap(): number {
    return this.target;
  }
}
