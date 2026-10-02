/**
 * The crosshair (PLAN §3 "Readable at a glance", §4 Controls): drawn at the
 * cursor — the OS cursor is hidden over the game — with its four ticks
 * standing off the centre by the current spread cone, projected at the aim
 * distance. Hit markers flash diagonal ticks round it (a red ring on a kill;
 * heavier amber ticks for a solid hit, a round through the body's centre),
 * and the optional hit flash lights the ticks themselves. An unscoped
 * sniper also draws a ring round it: the whole of the spread at the pointer
 * (format.ts `hipRingPixels`), wider the farther it is — the hip shot's gamble.
 *
 * Its look is the player's (the settings' Game tab: `setLook`): its shape —
 * four ticks round a dot, the ticks alone, or the dot alone —, its colour and
 * its size.
 */
import type { CrosshairColor, CrosshairStyle } from "../client/settings";
import { el, replay } from "./dom";

/** The crosshair's colours: the tick's own, and the glow round it. */
export const CROSSHAIR_TINTS: Readonly<Record<CrosshairColor, { readonly tick: string; readonly glow: string }>> = {
  bone: { tick: "#fff4e2", glow: "rgba(255, 179, 92, 0.35)" },
  gold: { tick: "#fcc137", glow: "rgba(252, 193, 55, 0.4)" },
  green: { tick: "#7dff8a", glow: "rgba(72, 255, 96, 0.38)" },
  cyan: { tick: "#6fe9ff", glow: "rgba(64, 220, 255, 0.4)" },
  magenta: { tick: "#ff7df2", glow: "rgba(255, 86, 240, 0.4)" },
};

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
  /** The hip ring's radius (px) as drawn, the one it eases toward, and the last one written (0: none). */
  private ring = 0;
  private ringTarget = 0;
  private lastRing = -1;
  /** The look last written (its shape, colour and size as one key). */
  private look = "";

  constructor(mount: HTMLElement) {
    this.root = el("div", "crosshair");
    this.root.setAttribute("aria-hidden", "true");
    this.root.append(el("i", "ch-ring"));
    for (const side of ["n", "e", "s", "w"]) this.root.append(el("i", `ch-tick ch-tick--${side}`));
    this.root.append(el("i", "ch-dot"));
    this.marker = el("div", "hitmarker");
    for (const side of ["ne", "se", "sw", "nw"]) this.marker.append(el("i", `hm-tick hm-tick--${side}`));
    this.marker.append(el("i", "hm-ring"));
    this.root.append(this.marker);
    mount.append(this.root);
  }

  /** The player's crosshair: its shape, its colour, its size (1: as designed). Written only when one changes. */
  setLook(shape: CrosshairStyle, color: CrosshairColor, size: number): void {
    const key = `${shape} ${color} ${size}`;
    if (key === this.look) return;
    this.look = key;
    const tint = CROSSHAIR_TINTS[color] ?? CROSSHAIR_TINTS.bone;
    this.root.dataset.shape = shape;
    this.root.style.setProperty("--ch-tint", tint.tick);
    this.root.style.setProperty("--ch-glow", tint.glow);
    this.root.style.setProperty("--ch-size", String(Math.min(2, Math.max(0.5, size))));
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
   * spread's `target` px, and the hip ring toward `ring` px (0: none), and run
   * the hit flash down. Kept out of place() so the harness's stepped frames
   * move it too.
   */
  tick(dt: number, target: number, ring = 0): void {
    this.target = target;
    const k = Math.min(1, dt * GAP_RATE);
    this.gap += (target - this.gap) * k;
    if (!Number.isFinite(this.gap)) this.gap = target;
    // The ring grows from the ticks' gap when it appears, and snaps away when it goes.
    this.ringTarget = ring;
    if (ring <= 0) this.ring = 0;
    else this.ring = this.ring <= 0 ? Math.min(ring, this.gap) : this.ring + (ring - this.ring) * k;
    if (!Number.isFinite(this.ring)) this.ring = ring;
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
    const r = Math.round(this.ring * 2) / 2;
    if (r !== this.lastRing) {
      this.lastRing = r;
      this.root.classList.toggle("is-ring", r > 0);
      if (r > 0) this.root.style.setProperty("--ring", `${r}px`);
    }
  }

  /** The hip ring's drawn radius and the one it eases toward (px; 0: none), for scenarios. */
  get currentRing(): number {
    return this.ring;
  }

  get targetRing(): number {
    return this.ringTarget;
  }

  /** The drawn gap and the spread's gap it eases toward (px), for scenarios. */
  get currentGap(): number {
    return this.gap;
  }

  get targetGap(): number {
    return this.target;
  }
}
