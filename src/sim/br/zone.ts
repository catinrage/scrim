/**
 * Battle Royale shrinking safe zone (M17 / R5).
 *
 * Multi-phase data-driven circle: wait → shrink → next phase, strictly nested inside the previous
 * circle (`hypot(nextX - x, nextY - y) + nextRadius <= radius`, drawn via `gameplay` RNG).
 * Deals rising damage outside the circle through the sim's standard `applyDamage` path.
 */
import * as smath from "../../core/smath";
import type { SimContext } from "../context";
import { applyDamage } from "../damage/damage";
import { nextRandom } from "../random";
import { TICK_DT } from "../types";
import { isAirborne, type BrState, type BrZoneState } from "./types";

export interface ZonePhaseDef {
  readonly wait: number;
  readonly shrink: number;
  /** Fraction of previous radius kept after this shrink (0 for final close). */
  readonly ratio: number;
  readonly dps: number;
}

/** Six closing phases: generous early looting, intense late-game convergence. */
export const ZONE_PHASES: readonly ZonePhaseDef[] = [
  { wait: 45, shrink: 35, ratio: 0.58, dps: 1.5 },
  { wait: 35, shrink: 30, ratio: 0.55, dps: 3 },
  { wait: 28, shrink: 25, ratio: 0.52, dps: 6 },
  { wait: 22, shrink: 22, ratio: 0.48, dps: 10 },
  { wait: 16, shrink: 18, ratio: 0.4, dps: 16 },
  { wait: 12, shrink: 15, ratio: 0, dps: 25 },
];

const DAMAGE_INTERVAL = 0.5; // Apply zone damage twice per second cleanly

/** Pick a next circle strictly nested inside `(cx, cy, curR)` and inside map playable bounds. */
export function pickNestedCircle(
  ctx: SimContext,
  cx: number,
  cy: number,
  curR: number,
  nextR: number,
): { x: number; y: number } {
  const maxShift = Math.max(0, curR - nextR);
  const ang = nextRandom(ctx.state) * Math.PI * 2;
  // Bias slightly toward non-edge centers so the final circle stays inside playable land.
  const dist = Math.sqrt(nextRandom(ctx.state)) * maxShift * 0.72;
  const pad = Math.min(Math.min(ctx.map.w, ctx.map.h) * 0.14, 48);
  let nx = cx + smath.cos(ang) * dist;
  let ny = cy + smath.sin(ang) * dist;
  nx = Math.max(pad, Math.min(ctx.map.w - pad, nx));
  ny = Math.max(pad, Math.min(ctx.map.h - pad, ny));
  // Re-enforce strict nesting after clamping.
  const dx = nx - cx;
  const dy = ny - cy;
  const d = smath.hypot(dx, dy);
  if (d > maxShift && d > 1e-6) {
    nx = cx + (dx / d) * maxShift;
    ny = cy + (dy / d) * maxShift;
  }
  return { x: nx, y: ny };
}

/** Initialize the phase-1 safe zone covering the entire map, with phase-1's nested target already chosen. */
export function initZone(ctx: SimContext, pace = 1): BrZoneState {
  const w = ctx.map.w;
  const h = ctx.map.h;
  const cx = w / 2;
  const cy = h / 2;
  const initialR = smath.hypot(w / 2, h / 2) * 1.02;
  const p0 = ZONE_PHASES[0]!;
  const nextR = initialR * p0.ratio;
  const next = pickNestedCircle(ctx, cx, cy, initialR, nextR);
  const wait = p0.wait / Math.max(0.25, pace);
  return {
    phase: 1,
    stage: "wait",
    timer: wait,
    duration: wait,
    x: cx,
    y: cy,
    radius: initialR,
    startX: cx,
    startY: cy,
    startRadius: initialR,
    nextX: next.x,
    nextY: next.y,
    nextRadius: nextR,
    dps: p0.dps,
    tickAccum: 0,
  };
}

/** True when point (x, y) is inside the current safe zone circle. */
export const inZone = (z: Readonly<Pick<BrZoneState, "x" | "y" | "radius">>, x: number, y: number): boolean =>
  smath.hypot(x - z.x, y - z.y) <= z.radius;

/** Advance zone timers, shrink interpolation, and deal damage outside the safe circle. */
export function stepZone(ctx: SimContext, st: BrState, pace = 1): void {
  if (st.phase === "over") return;
  const z = st.zone;
  const scale = Math.max(0.25, pace);
  const def = ZONE_PHASES[Math.min(ZONE_PHASES.length - 1, z.phase - 1)]!;

  if (z.stage === "wait") {
    z.timer = Math.max(0, z.timer - TICK_DT);
    if (z.timer <= 0) {
      z.stage = "shrink";
      z.startX = z.x;
      z.startY = z.y;
      z.startRadius = z.radius;
      const dur = def.shrink / scale;
      z.duration = dur;
      z.timer = dur;
    }
  } else if (z.stage === "shrink") {
    z.timer = Math.max(0, z.timer - TICK_DT);
    const t = z.duration > 1e-6 ? 1 - z.timer / z.duration : 1;
    z.x = z.startX + (z.nextX - z.startX) * t;
    z.y = z.startY + (z.nextY - z.startY) * t;
    z.radius = z.startRadius + (z.nextRadius - z.startRadius) * t;
    if (z.timer <= 0) {
      z.x = z.nextX;
      z.y = z.nextY;
      z.radius = z.nextRadius;
      if (z.phase >= ZONE_PHASES.length || z.radius <= 0.5) {
        z.stage = "closed";
        z.radius = 0;
        z.timer = 0;
        z.duration = 0;
      } else {
        z.phase++;
        const nextDef = ZONE_PHASES[z.phase - 1]!;
        z.stage = "wait";
        const wait = nextDef.wait / scale;
        z.duration = wait;
        z.timer = wait;
        z.dps = nextDef.dps;
        const nextR = nextDef.ratio > 0 ? z.radius * nextDef.ratio : 0;
        const target = pickNestedCircle(ctx, z.x, z.y, z.radius, nextR);
        z.nextX = target.x;
        z.nextY = target.y;
        z.nextRadius = nextR;
      }
    }
  }

  // Apply periodic zone damage to every alive landed soldier outside the safe circle.
  z.tickAccum += TICK_DT;
  if (z.tickAccum < DAMAGE_INTERVAL) return;
  z.tickAccum -= DAMAGE_INTERVAL;
  const dmg = z.dps * DAMAGE_INTERVAL;
  if (dmg <= 0) return;

  for (const s of ctx.state.soldiers) {
    if (!s.alive || s.hidden || isAirborne(s)) continue;
    if (inZone(z, s.x, s.y)) continue;
    const ang = smath.atan2(s.y - z.y, s.x - z.x);
    applyDamage(ctx, s.id, {
      damage: dmg,
      type: "fall",
      attackerId: -1,
      source: "world",
      angle: ang,
      x: s.x,
      y: s.y,
      z: 1.0,
      penetration: 1,
      byId: -1,
      fromAbove: false,
    });
  }
}
