/**
 * Homing (light and shadow: a spirit's orb — `ProjectileDef.homing`, sim/projectiles/types.ts): a swept motion's
 * steering, asked once a tick before the projectile flies (sim/projectiles/motion-swept.ts).
 *
 * **What it steers for**: the nearest soldier hostile to its launcher that it sees — through the perception service,
 * as a device's eye sees (sim/perception/viewer.ts: its own point `sight` m all round; a wall, smoke, the dark and a
 * veil hide from it what they hide from anyone). Chosen afresh every tick: it keeps no target, so it loses one that
 * steps behind a wall and takes the next it sees.
 *
 * **How**: its velocity is pulled toward `speed` m/s straight at a point `over` m above its target's head, by at most
 * `accel` m/s² — a turn takes it a moment, and it overshoots what dodges. With nobody in sight it keeps the way it
 * was going across the floor at `speed`, and levels off `cruise` m over the floor.
 *
 * **When it has it**: within `latch` m of its target across the floor, `homeIn` says who — the motion strikes that
 * body (the projectile's trigger and payload do the rest).
 *
 * Deterministic: the sim's maths, soldiers in roster order (the first of two equally near), nothing drawn.
 */
import * as smath from "../../core/smath";
import type { SimContext } from "../context";
import { viewerFoes, type Viewer } from "../perception/viewer";
import { bodyTop } from "../stance";
import type { Soldier } from "../state";
import { TICK_DT } from "../types";
import type { ProjectileEntity } from "./projectile";
import type { HomingDef } from "./types";
import type { Known } from "../known";

const foes: Soldier[] = [];

/** The eye of projectile `p`, seeing `sight` m all round: its launcher's side decides who is a foe. */
const eyeOf = (p: Readonly<Known<ProjectileEntity>>, sight: number): Viewer => ({ x: p.x, y: p.y, z: p.z, facing: 0, arc: Math.PI, range: sight, owner: p.owner, team: p.team });

/** The soldier `p` steers for now: the nearest foe it sees (null: none). */
export function homingTarget(ctx: SimContext, p: Readonly<Known<ProjectileEntity>>, h: HomingDef): Soldier | null {
  let best: Soldier | null = null;
  let near = Number.POSITIVE_INFINITY;
  for (const s of viewerFoes(ctx, eyeOf(p, h.sight), foes)) {
    const d = smath.hypot(s.x - p.x, s.y - p.y);
    if (d < near) {
      near = d;
      best = s;
    }
  }
  return best;
}

/** How fast it climbs or sinks to its cruise height with nobody in sight (1/s of the height it is off by), and the most (m/s). */
const LEVEL = { rate: 2, most: 1.2 } as const;

/**
 * One tick of steering for `p` (its velocity turned and brought to speed). Returns the id of the soldier it has
 * reached — within `latch` m of it across the floor —, or -1.
 */
export function homeIn(ctx: SimContext, p: ProjectileEntity, h: HomingDef): number {
  const target = homingTarget(ctx, p, h);
  let wx: number;
  let wy: number;
  let wz: number;
  if (target) {
    const dx = target.x - p.x;
    const dy = target.y - p.y;
    if (smath.hypot(dx, dy) <= h.latch) return target.id;
    // Straight at the point over its head.
    const dz = ctx.map.groundAt(target.x, target.y) + target.lift + bodyTop(target) + h.over - p.z;
    const d = smath.hypot3(dx, dy, dz);
    wx = (dx / d) * h.speed;
    wy = (dy / d) * h.speed;
    wz = (dz / d) * h.speed;
  } else {
    // On the way it was going (the way it points, when it hardly moves), levelling off at its cruise height.
    const v = smath.hypot(p.vx, p.vy);
    const ux = v > 1e-6 ? p.vx / v : smath.cos(p.angle);
    const uy = v > 1e-6 ? p.vy / v : smath.sin(p.angle);
    const off = ctx.map.groundAt(p.x, p.y) + h.cruise - p.z;
    wx = ux * h.speed;
    wy = uy * h.speed;
    wz = Math.min(LEVEL.most, Math.max(-LEVEL.most, off * LEVEL.rate));
  }
  // Toward the velocity it wants, by no more than its acceleration allows a tick.
  const ax = wx - p.vx;
  const ay = wy - p.vy;
  const az = wz - p.vz;
  const a = smath.hypot3(ax, ay, az);
  const most = h.accel * TICK_DT;
  const k = a > most ? most / a : 1;
  p.vx += ax * k;
  p.vy += ay * k;
  p.vz += az * k;
  return -1;
}
