/**
 * How a squad walks as a pack, not in single file (sim/units/move.ts asks it each tick). Every unit draws its own
 * place in the pack as it comes out (`packPlace`, the bots' dice): a lane to keep to beside the lane's line
 * (`lat`, m), a pace, and the phase of a slow weave about that place. Then, each tick, the way the flow field gives
 * it is bent:
 *
 * - **toward its place across the lane** — it walks its own line, a few metres off its friends', weaving a little;
 * - **away from friends too close** (separation) — a pack spreads out instead of jamming nose to tail;
 * - **at its squad's pace** — one ahead of its squad's middle slows, one behind hurries (cohesion);
 * - **and only so fast** — its heading turns toward the new way over a few ticks, so a pack flows, not jitters.
 */
import * as smath from "../../core/smath";
import type { SimContext } from "../context";
import { botRange } from "../random";
import { UNIT_KIND, type UnitEntity } from "./types";

/** How far off the lane's line a unit keeps (m), either side at most. */
export const PACK_WIDTH = 2.4;
/** How far its line weaves about its place (m), and how fast (rad/s). */
const WEAVE = 0.7;
const WEAVE_RATE = 0.6;
/** How hard it steers back to its line, per metre off it, and the most that steering adds. */
const HOLD_LINE = 0.35;
const HOLD_MOST = 0.7;
/** Friends nearer than this (m, between bodies) push it away, and how hard. */
const ROOM = 1.1;
const PUSH = 1.4;
/**
 * A unit this far (m) ahead of its squad's middle slows, this far behind hurries — and by how much; one further off
 * than LOST is on its own (its squad split: a fight, another leg) and keeps its pace.
 */
const STRAY = 2.5;
const LOST = 15;
const SLOWS = 0.75;
const HURRIES = 1.12;
/** Of the new way, the share its heading takes each tick. */
const TURN = 0.25;

/** A unit's place in the pack, drawn as it comes out: its line across the lane, its pace, its weave's phase. */
export function packPlace(ctx: SimContext, e: Pick<UnitEntity, "lat" | "pace" | "weave">): void {
  e.lat = botRange(ctx.state, -PACK_WIDTH, PACK_WIDTH);
  e.pace = botRange(ctx.state, 0.92, 1.08);
  e.weave = botRange(ctx.state, 0, Math.PI * 2);
}

const side = { x: 0, y: 0 };

/**
 * Bend `dir` (a unit vector: the way the field gives) toward unit `e`'s line beside the leg from (ax, ay) to (bx, by),
 * weaving about it, `share` (0..1) of the way out to it. The leg is the lane's stretch it walks; a leg of no length
 * bends nothing.
 */
export function holdLine(ctx: SimContext, e: UnitEntity, ax: number, ay: number, bx: number, by: number, share: number, dir: { x: number; y: number }): void {
  const lx = bx - ax;
  const ly = by - ay;
  const l = smath.hypot(lx, ly);
  if (l < 1e-6) return;
  // Across the leg, to its left.
  side.x = -ly / l;
  side.y = lx / l;
  const off = (e.x - ax) * side.x + (e.y - ay) * side.y;
  const want = (e.lat + WEAVE * smath.sin(ctx.state.time * WEAVE_RATE + e.weave)) * share;
  const k = clamp((want - off) * HOLD_LINE, -HOLD_MOST, HOLD_MOST);
  dir.x += side.x * k;
  dir.y += side.y * k;
}

/** Push `dir` away from the friendly units in `near` (centres and radii; `r`: its own) that crowd unit `e`. */
export function keepRoom(e: UnitEntity, r: number, near: readonly { readonly x: number; readonly y: number; readonly r: number }[], count: number, dir: { x: number; y: number }): void {
  let px = 0;
  let py = 0;
  for (let i = 0; i < count; i++) {
    const o = near[i]!;
    const dx = e.x - o.x;
    const dy = e.y - o.y;
    const d = smath.hypot(dx, dy);
    const gap = d - r - o.r;
    if (gap >= ROOM) continue;
    const k = (PUSH * (ROOM - Math.max(0, gap))) / ROOM;
    // Two bodies on one spot part by their ids, the same way every time.
    if (d < 1e-6) {
      px += e.id & 1 ? k : -k;
      continue;
    }
    px += (dx / d) * k;
    py += (dy / d) * k;
  }
  // A crowd all round pushes no harder than one friend pressed close: it edges out of it, never flung.
  const p = smath.hypot(px, py);
  const s = p > PUSH ? PUSH / p : 1;
  dir.x += px * s;
  dir.y += py * s;
}

/** Each squad's middle this tick, by sim (its state): the sum of its units' places and how many. */
interface Middles {
  tick: number;
  entities: readonly unknown[];
  at: Map<number, { x: number; y: number; n: number }>;
}
const middles = new WeakMap<object, Middles>();

/** Drop cached squad centroids for `state` (called when a snapshot is loaded or the sim restarts). */
export function clearPackMiddles(state: object): void {
  middles.delete(state);
}

/** Squad `squad`'s middle now (every unit of it, wherever it is), into `out`; false: it has no other unit. */
function middleOf(ctx: SimContext, squad: number, out: { x: number; y: number }): boolean {
  let m = middles.get(ctx.state);
  if (!m || m.tick !== ctx.state.tick || m.entities !== ctx.state.entities) {
    m = { tick: ctx.state.tick, entities: ctx.state.entities, at: new Map() };
    middles.set(ctx.state, m);
    for (const u of ctx.state.entities) {
      if (u.kind !== UNIT_KIND || u.dead) continue;
      const q = (u as UnitEntity).squad;
      const s = m.at.get(q) ?? { x: 0, y: 0, n: 0 };
      s.x += u.x;
      s.y += u.y;
      s.n++;
      m.at.set(q, s);
    }
  }
  const s = m.at.get(squad);
  if (!s || s.n < 2) return false;
  out.x = s.x / s.n;
  out.y = s.y / s.n;
  return true;
}

const mid = { x: 0, y: 0 };

/** How fast unit `e` walks along `dir` this tick, as a share of its speed: its pace, held to its squad's. */
export function packPace(ctx: SimContext, e: UnitEntity, dir: { readonly x: number; readonly y: number }): number {
  if (!middleOf(ctx, e.squad, mid)) return e.pace;
  const ahead = (e.x - mid.x) * dir.x + (e.y - mid.y) * dir.y;
  if (ahead > LOST || ahead < -LOST) return e.pace;
  return e.pace * (ahead > STRAY ? SLOWS : ahead < -STRAY ? HURRIES : 1);
}

/**
 * Turn unit `e`'s heading toward `dir` (bent, so of any length) by TURN of the way, into `dir` as a unit vector and
 * `e.heading`; one that stood still last tick takes the new way at once. It turns from the way it meant to walk, never
 * from the way it moved: a body sliding along a wall would otherwise keep sliding, the wall's way fed back as its own.
 * False: no way at all.
 */
export function turnToward(e: UnitEntity, speed: number, dir: { x: number; y: number }): boolean {
  let x = dir.x;
  let y = dir.y;
  const l = smath.hypot(x, y);
  if (l < 1e-6) return false;
  x /= l;
  y /= l;
  if (smath.hypot(e.vx, e.vy) > speed * 0.2) {
    x = smath.cos(e.heading) * (1 - TURN) + x * TURN;
    y = smath.sin(e.heading) * (1 - TURN) + y * TURN;
    const m = smath.hypot(x, y);
    // Wanting to go straight back: it turns on the spot.
    if (m < 1e-6) {
      x = dir.x / l;
      y = dir.y / l;
    } else {
      x /= m;
      y /= m;
    }
  }
  dir.x = x;
  dir.y = y;
  e.heading = smath.atan2(y, x);
  return true;
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
