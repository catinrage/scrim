/**
 * Projectiles without a look of their own (foundation P4: a test rocket, a
 * 40 mm round, a mortar shell — until the launchers' looks come with their
 * items in Phases 5 and 7): a plain shell drawn along its flight — turned to
 * its heading and foreshortened as it tips up or down (its velocity) — with
 * its shadow on the ground under it, a flame, a light and a smoke trail while
 * a rocket's motor burns (the sim's `thrustShare`), and a faint glow trail
 * behind anything fast. Grenades are the effects' (effects-grenades.ts, by
 * their looks): this draws only what has no grenade look. An enemy's
 * projectile the local eye cannot see is not drawn (the fog of war).
 *
 * Debug (`__echo.ext.projectiles`, for scenarios): `define(def)` registers a
 * test-only projectile definition (plain JSON under a `test-` id: content is
 * data), `launch(l)` launches one (a sandbox action, as a debug teleport is),
 * `flying()` lists what is in the world.
 */
import { PROJECTILES } from "../../sim/content";
import { launchProjectile, type Launch } from "../../sim/projectiles/launch";
import { thrustShare } from "../../sim/projectiles/motion-rocket";
import { PROJECTILE, type ProjectileEntity } from "../../sim/projectiles/projectile";
import type { ProjectileDef } from "../../sim/projectiles/types";
import { TEST_PREFIX } from "../../sim/registry";
import { friendly } from "../../sim/teams/teams";
import { registerDebug } from "../debug-ext";
import type { DrawLists } from "../frame-builder";
import type { Pose } from "../interpolate";
import { lookOf } from "../looks";
import { GLOW_KIND, LIT_KIND, type FrameParticle } from "../particles";
import type { ClientContext, ClientSystem } from "../system";
import { budgeted, TIER } from "./effects-core";

/** Entity draw order: the shadow under what stands, the shell over bodies (as grenades are). */
const ORDER_SHADOW = 1;
const ORDER_SHELL = 7;
/** The grenade shader's canister (its kind 2): a plain shell, until the items bring their models. */
const SHELL_KIND = 2;
/** How big a shell is drawn from its radius (larger than life, as grenades are, to read at play height). */
const SHELL = { length: 6, width: 1.4, minHalf: 0.16, maxHalf: 0.5, minRadius: 0.05, maxRadius: 0.09 } as const;
/** The motor's flame and light, and its smoke: a puff every `puffEvery` m of flight, at most `puffsPerFrame`. */
const MOTOR = { flame: [4.5, 2.2, 0.7] as const, light: [1.0, 0.62, 0.3] as const, lightRadius: 4, smoke: [0.33, 0.32, 0.3] as const, puffEvery: 0.4, puffsPerFrame: 8 } as const;
/** Anything faster than this (m/s) leaves a faint glow trail and glints where it is, so the eye catches it in flight. */
const TRAIL_SPEED = 20;
const GLINT = { size: 0.1, color: [2.4, 2.0, 1.5] as const, alpha: 0.85 } as const;

const pose: Pose = { x: 0, y: 0, z: 0, angle: 0 };
/** The per-frame glint a fast projectile shows (emit copies it). */
const glint: FrameParticle = { x: 0, y: 0, z: 0, size: GLINT.size, color: [...GLINT.color], alpha: GLINT.alpha, kind: GLOW_KIND.Glow };
const P0 = [0, 0, 0, 0];
const P1 = [0, 0, 0, 0];

/** It has a grenade look (the effects draw it), or none (this does). */
const plain = (p: ProjectileEntity): boolean => lookOf(p.item)?.grenade === undefined;

/** Its half length and radius as drawn. */
function drawnSize(def: ProjectileDef): { half: number; radius: number } {
  return {
    half: Math.min(SHELL.maxHalf, Math.max(SHELL.minHalf, def.radius * SHELL.length)),
    radius: Math.min(SHELL.maxRadius, Math.max(SHELL.minRadius, def.radius * SHELL.width)),
  };
}

export function projectilesSystem(): ClientSystem {
  /** Where each rocket's smoke trail was last laid (by id; dropped when it goes). */
  const trails = new Map<number, { x: number; y: number; z: number }>();
  let off: (() => void) | null = null;
  return {
    name: "projectiles",
    attach(ctx) {
      off = ctx.sim.events.on("entityEnd", (e) => trails.delete(e.entityId));
      registerDebug("projectiles", {
        define: (def: ProjectileDef) => {
          if (!def.id.startsWith(TEST_PREFIX)) throw new Error(`A projectile defined from outside the content starts with "${TEST_PREFIX}" (got "${def.id}")`);
          if (!PROJECTILES.has(def.id)) PROJECTILES.add(def);
          return def.id;
        },
        launch: (l: Launch) => launchProjectile(ctx.sim, l).id,
        flying: () => ctx.sim.world.all(PROJECTILE).map((p) => ({ id: p.id, def: p.def, x: p.x, y: p.y, z: p.z, speed: Math.hypot(p.vx, p.vy, p.vz), resting: p.resting, dud: p.dudAt >= 0 })),
      });
    },
    update(ctx, frame) {
      if (frame.dt <= 0) return;
      for (const p of ctx.sim.world.all(PROJECTILE)) {
        if (!plain(p) || p.resting || hidden(ctx, p, p.x, p.y, p.z)) continue;
        trail(ctx, p, trails);
      }
    },
    draw(ctx, frame, out) {
      for (const p of ctx.sim.world.all(PROJECTILE)) {
        if (!plain(p)) continue;
        frame.interp.pose(p.id, p.x, p.y, p.z, p.angle, frame.alpha, pose);
        if (hidden(ctx, p, pose.x, pose.y, pose.z)) continue;
        drawShell(ctx, out, p, PROJECTILES.get(p.def));
      }
    },
    dispose() {
      off?.();
      off = null;
      trails.clear();
    },
  };
}

/** A projectile of anyone but the local player's friends (sim/teams/teams.ts `friendly`) that the local eye cannot see at its height. */
function hidden(ctx: ClientContext, p: ProjectileEntity, x: number, y: number, z: number): boolean {
  const vis = ctx.visibility;
  const me = ctx.sim.soldier(ctx.localId);
  if (!vis.enabled || !me || friendly(ctx.sim.state, me, { id: p.owner, team: p.team })) return false;
  return !vis.canSee(x, y, z);
}

/** The shell at the interpolated pose, along its flight; its shadow; a rocket's burning motor. */
function drawShell(ctx: ClientContext, out: DrawLists, p: ProjectileEntity, def: ProjectileDef): void {
  const { half, radius } = drawnSize(def);
  const level = Math.hypot(p.vx, p.vy);
  const heading = level > 0.5 ? Math.atan2(p.vy, p.vx) : pose.angle;
  // Tipped up or down, it is seen end on: foreshortened by its pitch.
  const fore = level > 0.5 || Math.abs(p.vz) > 0.5 ? level / Math.hypot(level, p.vz) : 1;
  const extent = Math.max(half, radius) + 0.05;
  P0[0] = SHELL_KIND;
  P0[1] = 0;
  P0[2] = fore;
  P0[3] = 0;
  P1[0] = half;
  P1[1] = radius;
  P1[2] = 0;
  P1[3] = 0;
  out.entities.add("grenade", pose.x, pose.y, pose.z + radius, heading, extent, extent, ORDER_SHELL, P0, P1);
  // A glint on anything fast: a round in flight is a bright point the eye follows.
  if (!p.resting && Math.hypot(level, p.vz) >= TRAIL_SPEED) {
    glint.x = pose.x;
    glint.y = pose.y;
    glint.z = pose.z + radius;
    ctx.glow.emit(glint);
  }
  // Its shadow on the ground under it, pushed along the sun by its height: softer and fainter the higher it flies.
  const ground = ctx.sim.map.groundAt(pose.x, pose.y);
  const sun = out.sky.sunDir;
  const h = Math.max(0, pose.z - ground);
  const k = sun[2] > 0.05 ? h / sun[2] : 0;
  P0[2] = fore;
  P0[3] = 1;
  P1[0] = half * (1 + h * 0.1);
  P1[1] = radius * (1 + h * 0.2);
  P1[2] = 0.5 / (1 + h * 0.8);
  out.entities.add("grenade", pose.x - sun[0] * k, pose.y - sun[1] * k, ground + 0.005, heading, extent * 1.4, extent * 1.4, ORDER_SHADOW, P0, P1);
  if (thrustShare(def, p.age) > 0) {
    // The motor: a warm light at its tail.
    const tail = tailOf(p, half);
    out.lights.add({ x: tail.x, y: tail.y, z: tail.z + radius, color: [...MOTOR.light], radius: MOTOR.lightRadius, priority: 1 });
  }
}

const tailAt = { x: 0, y: 0, z: 0 };

/** The back end of a shell of half length `half` at the drawn pose, along its flight. */
function tailOf(p: ProjectileEntity, half: number): { x: number; y: number; z: number } {
  const speed = Math.hypot(p.vx, p.vy, p.vz);
  const k = speed > 1e-6 ? half / speed : 0;
  tailAt.x = pose.x - p.vx * k;
  tailAt.y = pose.y - p.vy * k;
  tailAt.z = pose.z - p.vz * k;
  return tailAt;
}

/** A rocket's flame and smoke along the path it flew since the last frame; a faint glow behind anything fast. */
function trail(ctx: ClientContext, p: ProjectileEntity, trails: Map<number, { x: number; y: number; z: number }>): void {
  const def = PROJECTILES.get(p.def);
  const speed = Math.hypot(p.vx, p.vy, p.vz);
  const { radius } = drawnSize(def);
  if (thrustShare(def, p.age) <= 0) {
    trails.delete(p.id);
    if (speed >= TRAIL_SPEED && budgeted(ctx.glow, 1, TIER.Cosmetic) > 0) {
      ctx.glow.spawn({ x: p.x, y: p.y, z: p.z + radius, life: 0.18, size: 0.05, sizeEnd: 0.02, color: [1.2, 1.0, 0.8], kind: GLOW_KIND.Glow, fadeIn: 1e-4 });
    }
    return;
  }
  // The flame at its tail, spent at once.
  if (budgeted(ctx.glow, 1, TIER.Normal) > 0) {
    const back = speed > 1e-6 ? 1 / speed : 0;
    ctx.glow.spawn({ x: p.x - p.vx * back * 0.2, y: p.y - p.vy * back * 0.2, z: p.z + radius - p.vz * back * 0.2, vx: -p.vx * 0.05, vy: -p.vy * 0.05, vz: -p.vz * 0.05, life: 0.07, size: 0.16, sizeEnd: 0.05, color: [...MOTOR.flame], kind: GLOW_KIND.Flame, fadeIn: 1e-4 });
  }
  // Its smoke, laid along the path since the last puff: grey puffs swelling and drifting as they thin.
  const last = trails.get(p.id) ?? { x: p.x, y: p.y, z: p.z };
  const gap = Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z);
  const n = budgeted(ctx.lit, Math.min(MOTOR.puffsPerFrame, Math.floor(gap / MOTOR.puffEvery)), TIER.Cosmetic);
  for (let i = 1; i <= n; i++) {
    const f = i / n;
    ctx.lit.spawn({ x: last.x + (p.x - last.x) * f, y: last.y + (p.y - last.y) * f, z: last.z + (p.z - last.z) * f + radius, vz: 0.3, life: 2.2, size: 0.28, sizeEnd: 1.1, color: [...MOTOR.smoke], alpha: 0.65, drag: 1.5, kind: LIT_KIND.Smoke, fadeIn: 0.04, fadeOut: 1.6 });
  }
  if (n > 0 || !trails.has(p.id)) trails.set(p.id, { x: p.x, y: p.y, z: p.z });
}
