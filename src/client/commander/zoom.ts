/**
 * The commander's camera (base war, docs: the design's "one continuous zoom"): a spot over the map and how tall a
 * view of it is, from Scrim's own height (the settings' view, about 15 m) up to the whole map, the wheel's notches
 * easing it there in log space so that every notch feels the same, the world point under the cursor held under it as
 * the view grows or shrinks. The camera's height rises with the view (the same field of view all the way up: the
 * walls keep the lean they have close by, and flatten into a map as the view widens). The move keys pan it (faster
 * the higher it is), a right drag drags the world, and it is held over the map. The client's alone: nothing of it is
 * the match's.
 */
import { clamp } from "../../core/math";
import { BASE_VIEW_HEIGHT, CAMERA_HEIGHT } from "../camera";
import { BOX_ASPECT } from "../view-box";

/** A notch of the wheel (× the view), how fast the view and the spot ease (1/s), the pan's speed (view heights a second). */
export const ZOOM = { step: 1.18, rate: 9, panRate: 14, pan: 0.85, margin: 1.06 } as const;

/**
 * The bands of detail by the view's height (m): bodies drawn whole up close, fading out between `bodies`; squads
 * tagged in the middle (`outline`: in, full, out; none while the soldiers are the picture); icons coming in over `icons`; the map's tint over `map`.
 */
export const LOD = { bodies: [46, 78], outline: [26, 38, 52, 80], icons: [40, 72], map: [55, 120] } as const;

export interface Lod {
  /** 0..1: the units drawn as Scrim soldiers (their rigs). */
  readonly bodies: number;
  /** 0..1: a ring of team colour round each squad. */
  readonly outline: number;
  /** 0..1: squads drawn as icons sized by headcount; fights as pulses. */
  readonly icons: number;
  /** 0..1: the world darkened and its zones tinted, a map more than a picture. */
  readonly map: number;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** How much of each band shows at a view `viewHeight` m tall. */
export function lodOf(viewHeight: number): Lod {
  const o = LOD.outline;
  return {
    bodies: 1 - smooth(LOD.bodies[0], LOD.bodies[1], viewHeight),
    outline: smooth(o[0], o[1], viewHeight) * (1 - smooth(o[2], o[3], viewHeight)),
    icons: smooth(LOD.icons[0], LOD.icons[1], viewHeight),
    map: smooth(LOD.map[0], LOD.map[1], viewHeight),
  };
}

/** The camera's height for a view `viewHeight` tall: Scrim's field of view, `ratio` the settings' height over the base's. */
export const heightFor = (viewHeight: number, ratio = 1): number => viewHeight * (CAMERA_HEIGHT / BASE_VIEW_HEIGHT) * ratio;

/** The tallest view (m): the whole map (`w` × `h` m) in the 16:9 box, with a little room round it. */
export const widestFor = (w: number, h: number): number => Math.max(h, w / BOX_ASPECT) * ZOOM.margin;

/**
 * How the commander's hearing spreads as the view widens (audio/spatial.ts `Spread`): what is `d` m off is heard as if
 * `d / spread + lift` m off, `spread` the view's height over the nearest view's and `lift` that many metres of sky a
 * step (`liftPer`), `liftMax` at most. Up close it is a soldier's ear; over the whole map the fight on the screen is
 * heard from above it — its guns and blasts, every one a little far off; a body's fall only from nearer down.
 */
export const EAR = { liftPer: 3, liftMax: 24 } as const;

/** The commander's ear over `spot` with a view `view` tall, `least` the nearest view: into `out`. */
export function earOver(spot: { readonly x: number; readonly y: number }, view: number, least: number, out: { x: number; y: number; spread: number; lift: number }): typeof out {
  const k = Math.max(1, view / Math.max(1, least));
  out.x = spot.x;
  out.y = spot.y;
  out.spread = k;
  out.lift = Math.min(EAR.liftMax, (k - 1) * EAR.liftPer);
  return out;
}

export class CommanderZoom {
  /** Where it looks, as shown (eased), and where it is headed. */
  readonly spot = { x: 0, y: 0 };
  readonly goal = { x: 0, y: 0 };
  /** The view's height as shown (eased), and where it is headed (m). */
  view = BASE_VIEW_HEIGHT;
  target = BASE_VIEW_HEIGHT;
  /** The nearest and farthest views (m): the settings' own view, the whole map. */
  least = BASE_VIEW_HEIGHT;
  most = 160;
  private w = 0;
  private h = 0;

  /** Over a map `w` × `h` m, its nearest view `least` (the settings'). */
  bound(w: number, h: number, least: number): void {
    this.w = w;
    this.h = h;
    this.least = least;
    this.most = Math.max(least, widestFor(w, h));
    this.target = clamp(this.target, this.least, this.most);
  }

  /** Looking at (x, y), `viewHeight` tall, at once. */
  place(x: number, y: number, viewHeight: number): void {
    this.target = this.view = clamp(viewHeight, this.least, this.most);
    this.goal.x = this.spot.x = x;
    this.goal.y = this.spot.y = y;
    this.hold();
    this.spot.x = this.goal.x;
    this.spot.y = this.goal.y;
  }

  /**
   * The wheel: `notches` out (+) or in (−), about the world point (ax, ay) under the cursor, which stays under it: the
   * spot moves toward it as the view closes in, away as it widens.
   */
  zoomBy(notches: number, ax: number, ay: number): void {
    if (notches === 0) return;
    const before = this.target;
    this.target = clamp(before * ZOOM.step ** notches, this.least, this.most);
    const k = this.target / before;
    this.goal.x = ax + (this.goal.x - ax) * k;
    this.goal.y = ay + (this.goal.y - ay) * k;
    this.hold();
  }

  /** All the way up (the whole map, over its middle), or back down to Scrim's height over (x, y). */
  overview(): void {
    this.target = this.most;
    this.goal.x = this.w / 2;
    this.goal.y = this.h / 2;
  }

  /** Down to Scrim's own height over (x, y). */
  dive(x: number, y: number): void {
    this.target = this.least;
    this.goal.x = x;
    this.goal.y = y;
    this.hold();
  }

  /** The move keys: `move` (length ≤ 1) over `realSeconds`; faster with `fast`. */
  pan(move: Readonly<{ x: number; y: number }>, fast: boolean, realSeconds: number): void {
    const reach = this.view * ZOOM.pan * (fast ? 2.4 : 1) * Math.max(0, realSeconds);
    this.goal.x += move.x * reach;
    this.goal.y += move.y * reach;
    this.hold();
  }

  /** A drag: the world moved by (dx, dy) m under the pointer. */
  drag(dx: number, dy: number): void {
    this.goal.x -= dx;
    this.goal.y -= dy;
    this.hold();
    this.spot.x = this.goal.x;
    this.spot.y = this.goal.y;
  }

  /** One frame: the view eases in log space (each notch alike), the spot as fast. */
  update(realSeconds: number): void {
    const k = 1 - Math.exp(-ZOOM.rate * Math.max(0, realSeconds));
    this.view = Math.exp(Math.log(this.view) + (Math.log(this.target) - Math.log(this.view)) * k);
    if (Math.abs(this.view - this.target) < 1e-3) this.view = this.target;
    const p = 1 - Math.exp(-ZOOM.panRate * Math.max(0, realSeconds));
    this.spot.x += (this.goal.x - this.spot.x) * p;
    this.spot.y += (this.goal.y - this.spot.y) * p;
  }

  /** The goal held over the map: its middle within the map, and the whole map's middle once the view is wider than it. */
  private hold(): void {
    const halfH = this.target / 2;
    const halfW = (this.target * BOX_ASPECT) / 2;
    this.goal.x = this.w <= halfW * 2 ? this.w / 2 : clamp(this.goal.x, halfW * 0.5, this.w - halfW * 0.5);
    this.goal.y = this.h <= halfH * 2 ? this.h / 2 : clamp(this.goal.y, halfH * 0.5, this.h - halfH * 0.5);
  }
}
