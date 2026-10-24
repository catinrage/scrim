/**
 * The stealth instruments in the world (docs/plan M14 "HUD"; the model is client/looks/mode-stealth.ts): a DOM layer
 * over the canvas, in the UI kit's print.
 *
 * - **A guard's attention** (`ModeWatcher`: only guards the local eye sees are in the model). Over his head, his mark:
 *   "?" in gold while he is suspicious, "!" in red once he is alarmed. On the floor at his feet, while he is noticing
 *   the local player, a fan that opens from him toward the player and fills from his end as his notice does — when it
 *   is full he has seen him; its last quarter burns red. A guard beyond the screen's edge is held at the edge: the
 *   same mark and fan, smaller, and an arrow out to where he is.
 * - **The job's marker** (`ModeObjective.marker`: only once the thing has been seen): a small cut diamond over it with
 *   its name and how far it is, quiet; held at the screen's edge with an arrow when it is off the screen; gone when
 *   the player stands at it. The Tutorial's lesson marks where it is done the same way (`ModeLesson.marker`).
 *
 * Pooled by soldier id; moved by transforms only; text written only when it changes.
 */
import type { Point } from "../client/camera";
import type { ModeHudModel } from "../client/looks/mode-huds";
import type { ModeMarker, ModeWatcher } from "../client/looks/mode-stealth";
import { el, fromHtml, replay, show, Writer } from "./dom";
import { distanceText, type MarkPlace } from "./ping-model";

/** A fan, in its own units (a tenth of a metre): from `inner` (clear of the body) out to `outer` along +x, `half` rad either side. */
export const FAN = { inner: 6, outer: 22, half: 0.36 } as const;
/** From this much notice the fan burns red: nearly seen. */
export const FAN_HOT = 0.75;
/**
 * Where a mark off the screen is held: this far in from the screen's sides, its top and its bottom (rem) — clear of
 * the job and the alert strip at the top, of the gem, the hint line and the corners' numbers at the bottom.
 */
export const EDGE_HOLD = { side: 3.5, top: 7.4, bottom: 9.4 } as const;
/** A thing this far inside the screen's edge (CSS px) or further in is on the screen: its mark stands on it. */
const ON_SCREEN = 18;
/** How large a fan is drawn at the edge (px per fan unit). */
const EDGE_FAN = 1.9;
/** A marker this near the screen's left or right edge (CSS px) sets its print inward from its pip. */
const SIDE = 120;
/** A guard's mark stands this far over his name tag (CSS px per rem is the page's; this is in rem). */
const MARK_LIFT = 1.55;
/** The job's marker stands at this height over its thing (m); nearer than `near` m it is gone, full from `far`. */
const MARKER = { z: 1.1, near: 2.2, far: 4.5, alpha: 0.82 } as const;
/** Opacity changes smaller than this are not written. */
const OPACITY_STEP = 0.02;

const f1 = (n: number): string => n.toFixed(1);

/** The fan's outline as a path: the two radii, the outer arc and the inner one. */
export function fanPath(inner: number = FAN.inner, outer: number = FAN.outer, half: number = FAN.half): string {
  const c = Math.cos(half);
  const s = Math.sin(half);
  return `M${f1(inner * c)} ${f1(-inner * s)}L${f1(outer * c)} ${f1(-outer * s)}A${outer} ${outer} 0 0 1 ${f1(outer * c)} ${f1(outer * s)}L${f1(inner * c)} ${f1(inner * s)}A${inner} ${inner} 0 0 0 ${f1(inner * c)} ${f1(-inner * s)}Z`;
}

/**
 * Where a mark for a spot that falls at (px, py) on a w × h view stands: on the spot while that is on the screen;
 * else held at the edge of the box the marks keep to (`rem`: a rem in px — EDGE_HOLD), toward the spot from the
 * box's middle, its arrow along `angle`.
 */
export function edgePlace(px: number, py: number, w: number, h: number, rem: number): MarkPlace {
  if (px >= ON_SCREEN && px <= w - ON_SCREEN && py >= ON_SCREEN && py <= h - ON_SCREEN) return { x: px, y: py, off: false, angle: 0 };
  const left = EDGE_HOLD.side * rem;
  const right = Math.max(left, w - EDGE_HOLD.side * rem);
  const top = Math.min(h / 2, EDGE_HOLD.top * rem);
  const bottom = Math.max(h / 2, h - EDGE_HOLD.bottom * rem);
  const cx = (left + right) / 2;
  const cy = (top + bottom) / 2;
  const dx = px - cx;
  const dy = py - cy;
  const k = Math.min(dx !== 0 ? ((dx > 0 ? right : left) - cx) / dx : Infinity, dy !== 0 ? ((dy > 0 ? bottom : top) - cy) / dy : Infinity);
  const s = Number.isFinite(k) ? Math.min(1, Math.max(0, k)) : 0;
  return { x: cx + dx * s, y: cy + dy * s, off: true, angle: Math.atan2(dy, dx) };
}

/** How far out the fill reaches for a notice of `n` (0..1), as a share of the fan's outer radius: nothing of it at 0, all of it at 1. */
export const fanFill = (n: number): number => (FAN.inner + (FAN.outer - FAN.inner) * Math.min(1, Math.max(0, n))) / FAN.outer;

/** What the layer needs of the frame to place its marks. */
export interface WatchFrame {
  /** World (m) → CSS px on the view, unclipped: a point off the screen lands off it. */
  project(x: number, y: number, z: number): Point;
  /** Where soldier `id` is drawn this frame (m: its interpolated pose), given where the sim has it. */
  pose(id: number, x: number, y: number): Point;
  /** The screen point a name tag stands on over a body at (x, y) (ui/floaters.ts `tagAnchor`); null: off the screen. */
  tag(x: number, y: number): Point | null;
  /** Where the local player is drawn (m); null: it has no body. */
  readonly me: Point | null;
  readonly w: number;
  readonly h: number;
  /** A metre on the floor, in CSS px. */
  readonly metre: number;
  /** A rem, in CSS px. */
  readonly rem: number;
  /** How much of it all shows (a flashbang's whiteout fades what is pinned to the world). */
  readonly fade: number;
}

const FAN_SVG = /* html */ `<svg class="wm-fan-svg" viewBox="-24 -24 48 48" aria-hidden="true"><g clip-path="url(#wm-fan-clip)"><circle class="wm-fan-fill" r="${FAN.outer}"/></g><path class="wm-fan-rim" d="${fanPath()}"/></svg>`;
/** The shape every fan's fill is cut to (one, shared by id). */
const DEFS = /* html */ `<svg class="wm-defs" width="0" height="0" aria-hidden="true"><defs><clipPath id="wm-fan-clip"><path d="${fanPath()}"/></clipPath></defs></svg>`;

interface MarkNode {
  readonly root: HTMLElement;
  readonly fan: HTMLElement;
  readonly fill: SVGElement;
  readonly glyph: HTMLElement;
  readonly arrow: HTMLElement;
  mark: string;
  off: boolean | null;
  noticing: boolean | null;
  hot: boolean;
  fillAt: string;
}

export class WatchMarks {
  readonly root: HTMLElement;
  private readonly nodes = new Map<number, MarkNode>();
  private readonly live = new Set<number>();
  private readonly marker: HTMLElement;
  private readonly markerLabel: HTMLElement;
  private readonly markerDist: HTMLElement;
  private readonly markerArrow: HTMLElement;
  private readonly write = new Writer();
  private markerOff: boolean | null = null;
  private markerOpacity = -1;

  constructor(mount: HTMLElement) {
    this.root = el("div", "kit watch");
    this.root.setAttribute("aria-hidden", "true");
    this.root.append(fromHtml(DEFS));
    this.marker = el("div", "om");
    this.marker.hidden = true;
    this.markerLabel = el("span", "k-label om-label");
    this.markerDist = el("span", "om-dist");
    this.markerArrow = el("span", "om-arrow");
    const text = el("span", "om-text");
    text.append(this.markerLabel, this.markerDist);
    this.marker.append(el("span", "om-pip"), this.markerArrow, text);
    this.root.append(this.marker);
    mount.append(this.root);
  }

  /** Draw the mode's marks this frame (a mode without them, or none: nothing). */
  render(m: ModeHudModel | null, at: WatchFrame): void {
    this.watchers(m?.watch ?? [], at);
    this.objective(m?.objective?.marker ?? m?.lesson?.marker ?? null, at);
  }

  clear(): void {
    for (const n of this.nodes.values()) n.root.remove();
    this.nodes.clear();
    show(this.marker, false);
  }

  dispose(): void {
    this.clear();
    this.root.remove();
  }

  /** How many guards are marked now (scenarios, tests). */
  get count(): number {
    return this.nodes.size;
  }

  private watchers(watch: readonly ModeWatcher[], at: WatchFrame): void {
    const live = this.live;
    live.clear();
    const mine = at.me ? at.project(at.me.x, at.me.y, 0) : { x: at.w / 2, y: at.h / 2 };
    for (const g of watch) {
      live.add(g.id);
      const n = this.nodeFor(g.id);
      const body = at.pose(g.id, g.x, g.y);
      const foot = at.project(body.x, body.y, 0);
      const place = edgePlace(foot.x, foot.y, at.w, at.h, at.rem);
      n.root.style.transform = `translate3d(${f1(place.x)}px, ${f1(place.y)}px, 0)`;
      if (n.off !== place.off) {
        n.off = place.off;
        n.root.classList.toggle("is-off", place.off);
      }
      // The fan opens from him toward the player (on the screen, floor to floor); at the edge, a fixed small size.
      const noticing = g.notice > 0;
      if (n.noticing !== noticing) {
        n.noticing = noticing;
        n.root.classList.toggle("is-noticing", noticing);
      }
      if (noticing) {
        const toMe = Math.atan2(mine.y - foot.y, mine.x - foot.x);
        const scale = place.off ? EDGE_FAN : at.metre / 10;
        n.fan.style.transform = `rotate(${toMe.toFixed(3)}rad) scale(${scale.toFixed(3)})`;
        const fill = fanFill(g.notice).toFixed(3);
        if (fill !== n.fillAt) {
          n.fillAt = fill;
          n.fill.style.transform = `scale(${fill})`;
        }
        const hot = g.notice >= FAN_HOT;
        if (hot !== n.hot) {
          n.hot = hot;
          n.root.classList.toggle("is-hot", hot);
        }
      }
      // His mark: over his name tag; at the edge, on the mark itself.
      if (g.mark !== n.mark) {
        n.mark = g.mark;
        n.glyph.textContent = g.mark;
        n.root.dataset.mark = g.mark;
        if (g.mark !== "") replay(n.glyph, "is-pop");
      }
      if (place.off) {
        n.glyph.style.transform = "";
        n.arrow.style.transform = `rotate(${place.angle.toFixed(3)}rad)`;
      } else {
        const tag = at.tag(body.x, body.y) ?? at.project(body.x, body.y, 2);
        n.glyph.style.transform = `translate3d(${f1(tag.x - foot.x)}px, ${f1(tag.y - foot.y - MARK_LIFT * at.rem)}px, 0)`;
      }
      const o = at.fade;
      n.root.style.opacity = o >= 1 ? "" : o.toFixed(2);
    }
    for (const [id, n] of this.nodes) {
      if (live.has(id)) continue;
      n.root.remove();
      this.nodes.delete(id);
    }
  }

  private objective(m: ModeMarker | null, at: WatchFrame): void {
    const node = this.marker;
    const dist = m && at.me ? Math.hypot(m.x - at.me.x, m.y - at.me.y) : Infinity;
    const near = m && at.me ? Math.min(1, Math.max(0, (dist - MARKER.near) / (MARKER.far - MARKER.near))) : 1;
    const opacity = m ? MARKER.alpha * near * at.fade : 0;
    show(node, opacity > 0.01);
    if (!m || opacity <= 0.01) {
      this.markerOpacity = -1;
      return;
    }
    const p = at.project(m.x, m.y, MARKER.z);
    const place = edgePlace(p.x, p.y, at.w, at.h, at.rem);
    node.style.transform = `translate3d(${f1(place.x)}px, ${f1(place.y)}px, 0)`;
    if (this.markerOff !== place.off) {
      this.markerOff = place.off;
      node.classList.toggle("is-off", place.off);
    }
    if (place.off) this.markerArrow.style.transform = `rotate(${place.angle.toFixed(3)}rad)`;
    this.write.data(node, "side", place.x < SIDE ? "left" : place.x > at.w - SIDE ? "right" : "");
    this.write.data(node, "kind", m.kind);
    this.write.text(this.markerLabel, m.label);
    this.write.text(this.markerDist, Number.isFinite(dist) ? distanceText(dist) : "");
    if (Math.abs(opacity - this.markerOpacity) >= OPACITY_STEP) {
      this.markerOpacity = opacity;
      node.style.opacity = opacity.toFixed(2);
    }
  }

  private nodeFor(id: number): MarkNode {
    let n = this.nodes.get(id);
    if (n) return n;
    const root = el("div", "wm");
    const fan = el("div", "wm-fan");
    fan.innerHTML = FAN_SVG;
    const glyph = el("span", "wm-glyph");
    const arrow = el("span", "wm-arrow");
    root.append(fan, arrow, glyph);
    this.root.append(root);
    n = { root, fan, fill: fan.querySelector<SVGElement>(".wm-fan-fill")!, glyph, arrow, mark: "\u0000", off: null, noticing: null, hot: false, fillAt: "" };
    this.nodes.set(id, n);
    return n;
  }
}
