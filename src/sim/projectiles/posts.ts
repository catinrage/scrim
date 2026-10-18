/**
 * Round things grenades bounce off (PLAN §4 "they bounce off the walls"):
 * the props that block movement — barrels, palms, the well, racks,
 * floodlights — and bodies (soldiers, training dummies). Each is a "post",
 * an upright cylinder from the floor to its top. Below the top a grenade
 * bounces off its side; above it, it flies over, lands on the top and rolls
 * off the rim. A body is as tall as its stance (its actor's heights,
 * sim/stance.ts `bodyTop`: 1.8 m standing, 0.9 m crouched): a throw arcing
 * over a head passes, and what comes down on a body strikes its top — but
 * nothing comes to rest there (`Post.yields`): it bounces, then drops or
 * rolls off to the ground.
 *
 * The geometry here is exact, like the tile grid's: projectiles/motion-bounce.ts asks
 * when the grenade's centre next crosses a post's rim (the post's radius
 * plus the grenade's) and solves the contact there, so nothing is sampled
 * and nothing tunnels. A body that walks into a grenade (and the thrower, as
 * the grenade leaves the hand) is ignored until the grenade is out of it.
 */
import * as smath from "../../core/smath";
import { PROP_INFO, type MapData, type PropKind, type Surface } from "../map-types";

export interface Post {
  readonly x: number;
  readonly y: number;
  /** Radius (m). */
  readonly r: number;
  /** Height of its top (m); Infinity: taller than any throw. */
  readonly top: number;
  readonly surface: Surface;
  // appended (defect A25: bodies have a top)
  /**
   * A body — a soldier, a dummy — not a thing: it gives way. One that walked into a grenade is let be until the
   * grenade is out of it, and its top holds nothing: what comes down on it bounces, then drops or rolls off to the
   * ground. Absent: a prop, a hull.
   */
  readonly yields?: boolean;
  /** Dynamic body represented by this post, for adhesive projectiles. */
  readonly targetId?: number;
  readonly corpse?: boolean;
}

/**
 * Tops (m, at scale 1) of the props a grenade can fly over or land on: the
 * heights their shaders draw (`PROP_INFO.top`). The others — a palm's trunk,
 * a floodlight's pole — are taller than any throw.
 */
export const PROP_TOP: Readonly<Partial<Record<PropKind, number>>> = Object.fromEntries(
  (Object.keys(PROP_INFO) as PropKind[]).flatMap((k) => (PROP_INFO[k].top === undefined ? [] : [[k, PROP_INFO[k].top]])),
);
/** What each prop's side and top are made of (wood when not listed). */
export const PROP_SURFACE: Readonly<Partial<Record<PropKind, Surface>>> = {
  palm: "wood",
  barrel: "metal",
  well: "stone",
  rack: "wood",
  floodlight: "metal",
  sign: "wood",
  streetlight: "metal",
};

/** The map's blocking props as posts: the circle bodies walk round (PROP_INFO.block × scale). */
export function propPosts(data: MapData): Post[] {
  const out: Post[] = [];
  for (const p of data.props) {
    const block = PROP_INFO[p.kind].block;
    if (block <= 0) continue;
    const top = PROP_TOP[p.kind];
    out.push({ x: p.x, y: p.y, r: block * p.scale, top: top === undefined ? Infinity : top * p.scale, surface: PROP_SURFACE[p.kind] ?? "wood" });
  }
  return out;
}

/** A soldier or a dummy, its top `top` m up (its stance's: sim/stance.ts `bodyTop`): a post that gives way (`yields`). */
export const bodyPost = (x: number, y: number, r: number, top: number, surface: Surface): Post => ({ x, y, r, top, surface, yields: true });

/** Anything this close to a rim (in m², on the squared distance) is on it: moving in counts as inside, out as outside. */
const RIM_EPS = 1e-9;
const Z_EPS = 1e-9;

/** Where a moving point stands against a post's rim of radius `rim`. */
export interface RimState {
  /** Centre inside the rim (on it and moving in counts). */
  inside: boolean;
  /** On the rim itself. */
  onRim: boolean;
  /** Seconds until it crosses the rim (in if outside, out if inside); Infinity if never. */
  t: number;
}

/** A point at (x, y) moving at (vx, vy) is inside the circle of radius `rim` round (px, py) (on it and moving in counts). */
export function insideRim(px: number, py: number, rim: number, x: number, y: number, vx: number, vy: number): boolean {
  const dx = x - px;
  const dy = y - py;
  const c = dx * dx + dy * dy - rim * rim;
  return c < -RIM_EPS || (c <= RIM_EPS && dx * vx + dy * vy < 0);
}

/**
 * Crossing of the circle of radius `rim` round (px, py) by a point at (x, y)
 * moving at (vx, vy). Writes into `out` (a fresh object by default).
 */
export function rimState(px: number, py: number, rim: number, x: number, y: number, vx: number, vy: number, out?: RimState): RimState {
  const r = out ?? { inside: false, onRim: false, t: Infinity };
  const dx = x - px;
  const dy = y - py;
  const a = vx * vx + vy * vy;
  const b = dx * vx + dy * vy;
  const c = dx * dx + dy * dy - rim * rim;
  r.onRim = Math.abs(c) <= RIM_EPS;
  r.inside = c < -RIM_EPS || (r.onRim && b < 0);
  r.t = Infinity;
  if (a === 0) return r;
  const disc = b * b - a * c;
  if (r.inside) {
    // Leaving: the larger root, in a stable form.
    const s = Math.sqrt(Math.max(0, disc));
    r.t = b > 0 ? -c / (b + s) : (s - b) / a;
  } else if (b < 0 && disc >= 0) {
    // Entering: the smaller root, in a stable form.
    r.t = Math.max(0, c / (Math.sqrt(disc) - b));
  }
  return r;
}

/** The body is below the post's top (its side is in the way). */
export const belowTop = (p: Post, z: number): boolean => z < p.top - Z_EPS;

/** Outward unit normal of a post's side at (x, y). */
export function sideNormal(p: Post, x: number, y: number): [number, number] {
  const dx = x - p.x;
  const dy = y - p.y;
  const d = smath.hypot(dx, dy);
  return d > 1e-12 ? [dx / d, dy / d] : [1, 0];
}
