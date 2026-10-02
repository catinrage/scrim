/**
 * Areas on the wind (foundation §3.7; the weather round's rule for smoke): an
 * area whose definition drifts moves its centre downwind on the one wind
 * (sim/weather.ts `windAt`, gusts and all) at its definition's share of it,
 * never faster than its cap — a smoke cloud leans downwind of its canister
 * (5 %, ≤ 0.3 m/s: about 1.5 m over its life in the default breeze), gas
 * rolls on it — and never off the ground where it started: blocked on one
 * axis it slides along the other, into a wall or off a crate top not at
 * all. Its holes (smoke's carves) move with it, so everything that reads the
 * area — sight, the eye's row, the veil, the puffs — follows its centre in
 * the state.
 */
import type { SimContext } from "../context";
import type { SimRules, SmokeCloud } from "../state";
import { TICK_DT } from "../types";
import { windAt, type WindNow } from "../weather";
import type { AreaDrift } from "./types";

const gusting: WindNow = { x: 0, y: 0, speed: 0, gust: 0 };

/** How fast an area of drift `d` moves at sim time `time` (m/s), on the rules' wind; written into `out`. */
export function areaDrift(d: Readonly<AreaDrift>, rules: Readonly<SimRules>, time: number, out: { x: number; y: number } = { x: 0, y: 0 }): { x: number; y: number } {
  const w = windAt(rules, time, gusting);
  const k = Math.min(d.share, d.max / Math.max(w.speed, 1e-9));
  out.x = w.x * k;
  out.y = w.y * k;
  return out;
}

const drift = { x: 0, y: 0 };

/**
 * One tick of wind for area (or cloud) `c`: its centre moves areaDrift ×
 * TICK_DT, its holes with it, as long as it stays over ground as high as its
 * origin's (not into a wall, not off a crate top); blocked on one axis, it
 * slides along the other.
 */
export function driftArea(ctx: SimContext, c: SmokeCloud, d: Readonly<AreaDrift>): void {
  areaDrift(d, ctx.state.rules, ctx.state.time, drift);
  moveArea(ctx, c, drift.x * TICK_DT, drift.y * TICK_DT);
}

/**
 * Move area (or cloud) `c`'s centre by (dx, dy), its holes with it — the wind's rule, and a push's
 * (sim/areas/push.ts): only over ground as high as its origin's; blocked on one axis it slides along the other.
 * Which axes it moved on (bit 1: x, bit 2: y; 0: it stayed).
 */
export function moveArea(ctx: SimContext, c: SmokeCloud, dx: number, dy: number): number {
  c.originX ??= c.x;
  c.originY ??= c.y;
  const ground = ctx.map.groundAt(c.originX, c.originY);
  const over = (x: number, y: number) => ctx.map.inBounds(Math.floor(x), Math.floor(y)) && ctx.map.groundAt(x, y) === ground;
  if (!over(c.x + dx, c.y + dy)) {
    if (over(c.x + dx, c.y)) dy = 0;
    else if (over(c.x, c.y + dy)) dx = 0;
    else return 0;
  }
  c.x += dx;
  c.y += dy;
  for (const k of c.carves) {
    k.ax += dx;
    k.ay += dy;
    k.bx += dx;
    k.by += dy;
  }
  return (dx !== 0 ? 1 : 0) | (dy !== 0 ? 2 : 0);
}
