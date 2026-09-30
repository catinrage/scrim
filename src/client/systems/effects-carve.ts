/**
 * Smoke carving, seen (feedback round, CS2-style; the rule is the sim's,
 * sim/smoke-carve.ts). A bullet through a cloud leaves a clean tunnel along
 * its line that swirls shut as it refills; an HE blast blows a hole in it:
 *
 *  - the cloud's own puffs are drawn as LIT_KIND.CarvedSmoke, which the
 *    particle shader cuts where the frame's holes are (glsl/smoke-carve.ts);
 *  - `carveAside` moves each puff out of the holes it sits in (a tunnel
 *    shoulders its smoke aside, a blast shoves it to the rim), easing back as
 *    they close;
 *  - `onSmokeCarve` throws smoke out of the new hole: wisps peeling off both
 *    walls of a bullet's tunnel, a ring of smoke racing out of a blast's.
 *
 * Only the local eye's fog decides what is drawn: smoke is never hidden.
 */
import { floodsPoint } from "../../sim/areas/flood";
import type { SimEventMap } from "../../sim/events";
import type { SmokeCloud } from "../../sim/state";
import type { CarveView } from "../../render/frame";
import { LIT_KIND } from "../particles";
import { TIER, type FxEnv } from "./effects-core";
import { SMOKE_GREY, scale } from "./effects-palette";

/** How far a puff is moved out of a hole, as a share of how deep in it (a puff's size) it sits. */
const ASIDE = { bullet: 0.22, blast: 0.8, reach: 0.15 } as const;
/** Wisps thrown off a bullet's tunnel: one per this many metres of it (each side), their speed and life. */
const TUNNEL_WISP = { every: 0.8, speed: [0.9, 2.2], life: [0.8, 1.4], size: [0.3, 0.45] } as const;
/** Smoke blown out of a blast's hole: puffs round its rim, racing out and slowing. */
const BLAST_BURST = { count: 22, speed: [3.5, 7.5], life: [1.4, 2.4], size: [0.5, 0.8] } as const;

/**
 * Move a cloud puff at (x, y) (m), `size` m across, out of the open holes
 * (`carves`, as the frame has them): away from a tunnel's axis, or out to a
 * blast's rim. Writes the new centre into `out`.
 */
export function carveAside(carves: readonly CarveView[], x: number, y: number, size: number, out: { x: number; y: number }): void {
  let px = x;
  let py = y;
  for (const k of carves) {
    if (k.radius <= 0) continue;
    const wx = k.bx - k.ax;
    const wy = k.by - k.ay;
    const l2 = wx * wx + wy * wy;
    const t = l2 > 1e-10 ? Math.min(1, Math.max(0, ((px - k.ax) * wx + (py - k.ay) * wy) / l2)) : 0;
    const cx = k.ax + wx * t;
    const cy = k.ay + wy * t;
    let nx = px - cx;
    let ny = py - cy;
    const d = Math.hypot(nx, ny);
    const blast = l2 <= 1e-10;
    const deep = k.radius + size * ASIDE.reach - d;
    if (deep <= 0) continue;
    if (d > 1e-4) {
      nx /= d;
      ny /= d;
    } else if (blast) {
      nx = 1;
      ny = 0;
    } else {
      // Right on a tunnel's axis: to its left.
      const l = Math.sqrt(l2);
      nx = -wy / l;
      ny = wx / l;
    }
    const push = deep * (blast ? ASIDE.blast : ASIDE.bullet);
    px += nx * push;
    py += ny * push;
  }
  out.x = px;
  out.y = py;
}

/** A hole was carved through a cloud: smoke thrown out of it. */
export function onSmokeCarve(fx: FxEnv, e: SimEventMap["smokeCarve"]): void {
  fx.count("smokeCarve");
  if (e.source === "blast") blastBurst(fx, e);
  else tunnelWisps(fx, e);
}

/** Wisps peeling off both walls of a bullet's tunnel, pushed out sideways. */
function tunnelWisps(fx: FxEnv, e: SimEventMap["smokeCarve"]): void {
  const { ctx, rng } = fx;
  const len = Math.hypot(e.bx - e.ax, e.by - e.ay);
  if (len < 1e-3) return;
  const ux = (e.bx - e.ax) / len;
  const uy = (e.by - e.ay) / len;
  const ground = ctx.sim.map.groundAt(e.ax, e.ay);
  const cloud = ctx.sim.world.get(e.smokeId) as SmokeCloud | undefined;
  const n = fx.budget(ctx.lit, Math.ceil(len / TUNNEL_WISP.every) * 2, TIER.Cosmetic);
  for (let i = 0; i < n; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    const at = rng.range(0, len);
    const v = rng.range(TUNNEL_WISP.speed[0], TUNNEL_WISP.speed[1]);
    const life = rng.range(TUNNEL_WISP.life[0], TUNNEL_WISP.life[1]);
    const nx = -uy * side;
    const ny = ux * side;
    const off = e.radius * rng.range(0.4, 1.1);
    const x = e.ax + ux * at + nx * off;
    const y = e.ay + uy * at + ny * off;
    // Only smoke that is there: never out of a wall's face or in the corridor behind it (its flood).
    if (cloud && !floodsPoint(cloud.flood, x, y)) continue;
    ctx.lit.spawn({
      x,
      y,
      z: ground + rng.range(0.4, 1.8),
      vx: nx * v + ux * rng.range(0.3, 1.2),
      vy: ny * v + uy * rng.range(0.3, 1.2),
      vz: rng.range(-0.1, 0.3),
      life,
      size: rng.range(TUNNEL_WISP.size[0], TUNNEL_WISP.size[1]),
      sizeEnd: rng.range(0.7, 1.0),
      color: scale(SMOKE_GREY, rng.range(0.95, 1.08)),
      alpha: rng.range(0.2, 0.32),
      drag: 3.2,
      kind: LIT_KIND.Smoke,
      fadeIn: 0.12,
      fadeOut: life * 0.8,
    });
  }
}

/** A ring of smoke racing out of a blast's hole and slowing, as if the blast blew the cloud outward. */
function blastBurst(fx: FxEnv, e: SimEventMap["smokeCarve"]): void {
  const { ctx, rng } = fx;
  const cloud = ctx.sim.world.get(e.smokeId) as SmokeCloud | undefined;
  const ground = ctx.sim.map.groundAt(e.ax, e.ay);
  const n = fx.budget(ctx.lit, BLAST_BURST.count, TIER.Normal);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rng.range(-0.15, 0.15);
    const r = rng.range(0.6, 1.6);
    const x = e.ax + Math.cos(a) * r;
    const y = e.ay + Math.sin(a) * r;
    // Only smoke that was there: puffs start inside the cloud, where it floods (never past a wall).
    if (cloud && (Math.hypot(x - cloud.x, y - cloud.y) > cloud.radius + 0.5 || !floodsPoint(cloud.flood, x, y))) continue;
    const v = rng.range(BLAST_BURST.speed[0], BLAST_BURST.speed[1]);
    const life = rng.range(BLAST_BURST.life[0], BLAST_BURST.life[1]);
    ctx.lit.spawn({
      x,
      y,
      z: ground + rng.range(0.4, 1.8),
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v,
      vz: rng.range(0, 0.6),
      life,
      size: rng.range(BLAST_BURST.size[0], BLAST_BURST.size[1]),
      sizeEnd: rng.range(1.2, 1.8),
      color: scale(SMOKE_GREY, rng.range(0.9, 1.05)),
      alpha: rng.range(0.45, 0.65),
      drag: 1.6,
      kind: LIT_KIND.Smoke,
      walls: true,
      restitution: 0,
      fadeIn: 0.02,
      fadeOut: life * 0.7,
    });
  }
}
