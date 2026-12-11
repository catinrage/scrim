/**
 * The pings in the world (a DOM layer over the canvas, so over the fog of war: an ally's ping shows in a fogged
 * spot — that is its point): at each spot a ring pulsing on the ground in the ping's colour round a small dot, and
 * over it the ping's icon (an item's own icon for "Item here"), its short label and the distance (a mark that does not
 * pulse — `PingMark.pulse` false — has nothing on the ground, only its tag); a ping off the screen
 * is held at the screen's edge, an arrow pointing to it — and under the HUD's boxes along the top (the mode's bar, its
 * chips, its cards and its news: whatever is marked `data-hud-band`) when its tag would lie over them. And "Too many
 * pings", softly, when the sim refused one. Pooled by ping id; moved by transforms only; text written only when it
 * changes; the HUD's boxes measured a few times a second, not each frame.
 */
import type { Point } from "../client/camera";
import { pingIconSvg } from "../client/looks/ping-looks";
import { el, replay, safeCssColor, Writer } from "./dom";
import { glyphSvg } from "./glyphs";
import { distanceText, markPlace, type KeepOut, type PingMark, type ScreenBox } from "./ping-model";

/** How far in from the screen's edge a marker off it is held (CSS px). */
export const EDGE_INSET = 44;
/** The ground ring's widest radius (m); its box is 100 px across before scaling. */
const RING_M = 1.15;
const RING_BOX_HALF = 50;
/** Opacity changes smaller than this are not written. */
const OPACITY_STEP = 0.02;
/** The HUD's boxes a tag keeps out of: what marks them, and how often they are measured (renders: reading a layout costs). */
export const HUD_BAND = "data-hud-band";
const MEASURE_EVERY = 8;
/** What a tag reaches round its place (rem: css/pings.css): left of it, right of it, above its spot, half its height. */
const TAG_REM = { left: 1.3, right: 11, above: 4, half: 1.3 } as const;

interface MarkNode {
  readonly root: HTMLElement;
  readonly ground: HTMLElement;
  readonly icon: HTMLElement;
  readonly label: HTMLElement;
  readonly dist: HTMLElement;
  readonly arrow: HTMLElement;
  /** What the icon slot shows now (an item's icon, or the kind's), the opacity and the side of the screen written. */
  iconKey: string;
  opacity: number;
  off: boolean | null;
}

export class PingMarksView {
  readonly root: HTMLElement;
  private readonly toast: HTMLElement;
  private readonly nodes = new Map<number, MarkNode>();
  private readonly live = new Set<number>();
  private readonly write = new Writer();
  private keepOut: KeepOut | undefined;
  private sinceMeasured = MEASURE_EVERY;

  constructor(mount: HTMLElement) {
    this.root = el("div", "pingmarks");
    this.root.setAttribute("aria-hidden", "true");
    this.toast = el("div", "ping-toast", "Too many pings");
    this.toast.setAttribute("role", "status");
    mount.append(this.root, this.toast);
  }

  /**
   * Draw `marks` on a w × h view: `project` puts a spot on the screen (CSS px, unclipped), `metre` is a metre on the
   * floor in px (the ground rings' size), `fade` dims them all (a flashbang's whiteout).
   */
  render(marks: readonly PingMark[], project: (x: number, y: number) => Point, w: number, h: number, metre: number, fade = 1): void {
    const live = this.live;
    live.clear();
    const ring = ((RING_M * metre) / RING_BOX_HALF).toFixed(3);
    if (marks.length > 0 && ++this.sinceMeasured >= MEASURE_EVERY) {
      this.sinceMeasured = 0;
      this.keepOut = this.measure();
    }
    for (const m of marks) {
      live.add(m.id);
      const n = this.nodeFor(m);
      const p = project(m.x, m.y);
      const at = markPlace(p.x, p.y, w, h, EDGE_INSET, this.keepOut);
      n.root.style.transform = `translate3d(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px, 0)`;
      if (n.off !== at.off) {
        n.off = at.off;
        n.root.classList.toggle("is-off", at.off);
      }
      if (at.off) n.arrow.style.transform = `rotate(${at.angle.toFixed(3)}rad)`;
      else n.ground.style.transform = `scale(${ring})`;
      this.write.text(n.label, m.label);
      this.write.text(n.dist, distanceText(m.dist));
      const key = m.item ?? `kind:${m.kind}`;
      if (n.iconKey !== key) {
        n.iconKey = key;
        n.icon.innerHTML = m.item ? glyphSvg(m.item, "pingmark-glyph") : pingIconSvg(m.icon, "pingmark-svg");
        n.root.classList.toggle("is-item", m.item !== null);
      }
      const o = m.fade * fade;
      if (Math.abs(o - n.opacity) >= OPACITY_STEP || (o === 1) !== (n.opacity === 1)) {
        n.opacity = o;
        n.root.style.opacity = o === 1 ? "" : o.toFixed(2);
      }
    }
    for (const [id, n] of this.nodes) {
      if (live.has(id)) continue;
      n.root.remove();
      this.nodes.delete(id);
    }
  }

  /** The HUD's boxes along the top a tag keeps out of, where this layer sees them (none where the page cannot say). */
  private measure(): KeepOut | undefined {
    const doc = this.root.ownerDocument;
    if (typeof this.root.getBoundingClientRect !== "function" || typeof doc?.querySelectorAll !== "function") return undefined;
    const o = this.root.getBoundingClientRect();
    const boxes: ScreenBox[] = [];
    for (const n of doc.querySelectorAll<HTMLElement>(`[${HUD_BAND}]`)) {
      const r = n.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) boxes.push({ left: r.left - o.left, top: r.top - o.top, right: r.right - o.left, bottom: r.bottom - o.top });
    }
    // Top first: a tag held under one may meet the next one down.
    boxes.sort((a, b) => a.top - b.top);
    const rem = (typeof getComputedStyle === "function" && parseFloat(getComputedStyle(doc.documentElement).fontSize)) || 16;
    return { boxes, tag: { left: TAG_REM.left * rem, right: TAG_REM.right * rem, above: TAG_REM.above * rem, half: TAG_REM.half * rem } };
  }

  /** "Too many pings": the sim refused the local player's ping. */
  refused(): void {
    replay(this.toast, "is-on");
  }

  clear(): void {
    for (const n of this.nodes.values()) n.root.remove();
    this.nodes.clear();
  }

  dispose(): void {
    this.clear();
    this.root.remove();
    this.toast.remove();
  }

  private nodeFor(m: PingMark): MarkNode {
    let n = this.nodes.get(m.id);
    if (n) return n;
    const root = el("div", `pingmark${m.mine ? " is-mine" : ""}${m.rides ? " is-rides" : ""}${m.pulse === false ? " is-still" : ""}`);
    root.dataset.kind = m.kind;
    const safePingColor = safeCssColor(m.color);
    if (safePingColor) root.style.setProperty("--ping", safePingColor);
    const ground = el("div", "pingmark-ground");
    ground.append(el("span", "pingmark-ring"), el("span", "pingmark-ring pingmark-ring--late"), el("span", "pingmark-dot"));
    const tag = el("div", "pingmark-tag");
    const icon = el("span", "pingmark-icon");
    const text = el("span", "pingmark-text");
    const label = el("span", "pingmark-label");
    const dist = el("span", "pingmark-dist");
    text.append(label, dist);
    tag.append(icon, text);
    const arrow = el("span", "pingmark-arrow");
    root.append(ground, arrow, tag);
    this.root.append(root);
    n = { root, ground, icon, label, dist, arrow, iconKey: "", opacity: 1, off: null };
    this.nodes.set(m.id, n);
    return n;
  }
}
