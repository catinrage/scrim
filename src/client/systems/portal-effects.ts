/**
 * The portal gun's effects (docs/tracks/portal.md), from the sim's events:
 *
 * - a bolt leaving the emitter (`launch` of a portal bolt): a burst of energy
 *   at the muzzle in its end's colour, a flash of its light, a kick;
 * - a bolt in flight: a hot core, a glow and a trail of fading motes, its
 *   light moving with it (`drawBolt`, every frame);
 * - a portal opening (`portal`): a ring of sparks bursting off the face, a
 *   flash of its colour, a ripple in the air (a shock ring);
 * - a bolt fizzling (`portalFizzle`): spitting sparks, a wisp of grey smoke,
 *   a small flash, where it struck (or burnt out in the air);
 * - something going through (`transit`): a burst of motes and sparks at both
 *   ends, each in its own end's colour, a ripple at both; the local player's
 *   own passage adds a quick flash of colour and a bigger ripple round him.
 *
 * An enemy's effect the local eye cannot see (at its height) is not drawn,
 * the rule the other effects keep — but their light and ripples spill.
 * Cosmetic randomness only (Math.random): nothing here reaches the sim.
 */
import type { RGB } from "../../core/math";
import type { SimEventMap } from "../../sim/events";
import type { ProjectileEntity } from "../../sim/projectiles/projectile";
import { friendly } from "../../sim/teams/teams";
import type { DrawLists } from "../frame-builder";
import type { Pose } from "../interpolate";
import { endLook } from "../looks/portal/looks";
import { GLOW_KIND, LIT_KIND, type FrameParticle } from "../particles";
import type { ClientContext } from "../system";
import { budgeted, TIER, type TimedLights, type TimedShocks } from "./effects-core";
import type { Known } from "../../sim/known";
import { ownSoldier } from "../../sim/view";

/** What the effects draw with: the context, their timed lights and screen ripples. */
export interface PortalFx {
  readonly ctx: ClientContext;
  readonly lights: TimedLights;
  readonly shocks: TimedShocks;
}

const rng = Math.random;
const range = (a: number, b: number): number => a + rng() * (b - a);
const scaled = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

/** Is the local player shown this, an effect of `owner`'s at (x, y), z up (its own and its friends' always)? */
function seen(ctx: ClientContext, owner: number, x: number, y: number, z: number): boolean {
  const vis = ctx.visibility;
  if (!vis.enabled) return true;
  const me = ownSoldier(ctx.sim, ctx.localId);
  const o = ctx.sim.soldier(owner);
  if (!me || (o && friendly(ctx.sim.state, me, o))) return true;
  return vis.canSee(x, y, z);
}

/** A burst of `n` sparks from (x, y, z), flung round `dir` (unit, in plan; 0, 0: every way) at `speed`. */
function sparks(fx: PortalFx, n: number, x: number, y: number, z: number, dx: number, dy: number, speed: number, color: RGB, tier: (typeof TIER)[keyof typeof TIER]): void {
  const count = budgeted(fx.ctx.glow, n, tier);
  const any = dx === 0 && dy === 0;
  for (let i = 0; i < count; i++) {
    const a = any ? rng() * Math.PI * 2 : Math.atan2(dy, dx) + range(-1.2, 1.2);
    const v = speed * range(0.35, 1);
    fx.ctx.glow.spawn({ x, y, z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: range(-0.5, 2.2), gravity: 5, drag: 1.4, life: range(0.25, 0.6), size: range(0.015, 0.03), color, kind: GLOW_KIND.Spark, stretch: 0.035, walls: true, fadeIn: 1e-3 });
  }
}

/** Motes swirling out of a point on a portal's face (x, y), `z` up, into the room (n): a soft cloud of its colour. */
function motes(fx: PortalFx, n: number, x: number, y: number, z: number, nx: number, ny: number, color: RGB): void {
  const count = budgeted(fx.ctx.glow, n, TIER.Normal);
  for (let i = 0; i < count; i++) {
    const out = range(0.4, 2.2);
    const side = range(-1.2, 1.2);
    fx.ctx.glow.spawn({ x, y, z: z + range(-0.6, 0.6), vx: nx * out - ny * side, vy: ny * out + nx * side, vz: range(-0.4, 0.8), drag: 2.4, life: range(0.4, 0.9), size: range(0.04, 0.09), sizeEnd: 0.01, color, kind: GLOW_KIND.Glow, fadeIn: 0.02 });
  }
}

/** A bolt left the gun (`launch` of a portal bolt of end `end`): the emitter's burst, its flash, the kick. */
export function onFire(fx: PortalFx, e: SimEventMap["launch"], end: number): void {
  const { ctx } = fx;
  const look = endLook(end);
  const speed = Math.hypot(e.vx, e.vy) || 1;
  const dx = e.vx / speed;
  const dy = e.vy / speed;
  if (e.soldierId === ctx.localId) {
    ctx.camera.kick(-dx * 0.05, -dy * 0.05);
    ctx.camera.shake(0.05);
  }
  fx.lights.add({ x: e.x + dx * 0.2, y: e.y + dy * 0.2, z: e.z, color: scaled(look.light, 1.8), radius: 4, shadows: true, priority: 2, life: 0.12, hold: 0.2 });
  if (!seen(ctx, e.soldierId, e.x, e.y, e.z)) return;
  ctx.glow.spawn({ x: e.x, y: e.y, z: e.z, life: 0.09, size: 0.2, color: scaled(look.bolt, 0.7), kind: GLOW_KIND.Star, angle: Math.atan2(dy, dx), stretch: 0.8, fadeIn: 1e-4 });
  sparks(fx, 7, e.x, e.y, e.z, dx, dy, 5, look.spark, TIER.Cosmetic);
}

/** A bolt in flight: its white-hot streak (a comet: the head, the tail behind it), its coloured sheath, the glow round its head. */
const BOLT = { core: 0.045, coreTail: 0.75, sheath: 0.2, sheathTail: 1.5, head: 0.22, light: 0.55, lightRadius: 2.8 } as const;
const streak: FrameParticle = { x: 0, y: 0, z: 0, size: BOLT.core, color: [0, 0, 0], alpha: 1, kind: GLOW_KIND.Tracer, dirX: 1, dirY: 0, stretch: BOLT.coreTail };
const sheath: FrameParticle = { x: 0, y: 0, z: 0, size: BOLT.sheath, color: [0, 0, 0], alpha: 1, kind: GLOW_KIND.Tracer, dirX: 1, dirY: 0, stretch: BOLT.sheathTail };
const head: FrameParticle = { x: 0, y: 0, z: 0, size: BOLT.head, color: [0, 0, 0], alpha: 1, kind: GLOW_KIND.Glow };

/** A bolt of end `end` in flight, drawn at its interpolated pose: its streak along its flight, the glow round its head, its light. */
export function drawBolt(fx: PortalFx, out: DrawLists, p: Known<ProjectileEntity>, pose: Pose, end: number): void {
  const look = endLook(end);
  if (!seen(fx.ctx, p.owner, pose.x, pose.y, pose.z)) return;
  const speed = Math.hypot(p.vx, p.vy);
  const dx = speed > 1e-6 ? p.vx / speed : Math.cos(pose.angle);
  const dy = speed > 1e-6 ? p.vy / speed : Math.sin(pose.angle);
  for (const q of [sheath, head, streak]) {
    q.x = pose.x;
    q.y = pose.y;
    q.z = pose.z;
    q.dirX = dx;
    q.dirY = dy;
  }
  // The sheath and the glow in its saturated light colour: on sunlit sand an additive glow of the rim's washes out white.
  sheath.color = scaled(look.light, 0.9);
  head.color = scaled(look.light, 0.55);
  streak.color = look.bolt;
  fx.ctx.glow.emit(sheath);
  fx.ctx.glow.emit(head);
  fx.ctx.glow.emit(streak);
  out.lights.add({ x: pose.x, y: pose.y, z: pose.z, color: scaled(look.light, BOLT.light), radius: BOLT.lightRadius, priority: 1 });
}

/** A point in the world. */
interface At {
  x: number;
  y: number;
  z: number;
}

/** A bolt's trail from `from` to `to` (since the last frame; through a portal, on to the face it went into): motes of its colour. */
export function boltTrail(fx: PortalFx, to: At, end: number, from: At): void {
  const look = endLook(end);
  const gap = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
  const n = budgeted(fx.ctx.glow, Math.min(10, Math.floor(gap / 0.25)), TIER.Cosmetic);
  for (let i = 0; i < n; i++) {
    const f = (i + rng()) / Math.max(1, n);
    fx.ctx.glow.spawn({ x: from.x + (to.x - from.x) * f, y: from.y + (to.y - from.y) * f, z: from.z + (to.z - from.z) * f, vx: range(-0.3, 0.3), vy: range(-0.3, 0.3), vz: range(-0.2, 0.3), drag: 2, life: range(0.18, 0.35), size: range(0.03, 0.06), sizeEnd: 0.005, color: scaled(look.spark, 0.8), kind: GLOW_KIND.Glow, fadeIn: 1e-3 });
  }
}

/** A portal opened (`portal`): sparks bursting off the face round it, its flash, a ripple. */
export function onOpen(fx: PortalFx, e: SimEventMap["portal"]): void {
  const look = endLook(e.end);
  const zc = (e.bottom + e.top) / 2;
  fx.lights.add({ x: e.x + e.nx * 0.5, y: e.y + e.ny * 0.5, z: 1.1, color: scaled(look.light, 3.2), radius: 6.5, shadows: true, priority: 3, life: 0.4, hold: 0.15 });
  fx.shocks.ring(e.x + e.nx * 0.3, e.y + e.ny * 0.3, 2.4, 0.5, 0.45);
  if (!seen(fx.ctx, e.owner, e.x + e.nx * 0.3, e.y + e.ny * 0.3, zc)) return;
  // Round the oval's rim, flung out of the face.
  const tx = -e.ny;
  const ty = e.nx;
  const n = budgeted(fx.ctx.glow, 34, TIER.Normal);
  for (let i = 0; i < n; i++) {
    const a = (i / Math.max(1, n)) * Math.PI * 2 + range(-0.1, 0.1);
    const u = Math.cos(a) * e.half;
    const z = zc + Math.sin(a) * (e.top - e.bottom) * 0.5;
    const v = range(1.5, 4.5);
    fx.ctx.glow.spawn({ x: e.x + tx * u + e.nx * 0.04, y: e.y + ty * u + e.ny * 0.04, z, vx: e.nx * v + tx * Math.cos(a) * 1.5, vy: e.ny * v + ty * Math.cos(a) * 1.5, vz: Math.sin(a) * 1.2 + 0.6, gravity: 4, drag: 1.6, life: range(0.35, 0.8), size: range(0.018, 0.034), color: look.spark, kind: GLOW_KIND.Spark, stretch: 0.04, walls: true, fadeIn: 1e-3 });
  }
  motes(fx, 16, e.x, e.y, zc, e.nx, e.ny, scaled(look.rim, 0.5));
}

/** A bolt fizzled (`portalFizzle`): spitting sparks of its colour, a wisp of grey smoke, a small flash. */
export function onFizzle(fx: PortalFx, e: SimEventMap["portalFizzle"]): void {
  const look = endLook(e.end);
  const x = e.x + e.nx * 0.03;
  const y = e.y + e.ny * 0.03;
  const z = Math.max(0.03, e.z + e.nz * 0.03);
  fx.lights.add({ x, y, z: Math.max(z, 0.3), color: scaled(look.light, 1.4), radius: 3, shadows: true, priority: 2, life: 0.18, hold: 0.1 });
  if (!seen(fx.ctx, e.owner, x, y, z)) return;
  const any = e.nx === 0 && e.ny === 0;
  // The pop: a flash of its colour sputtering out where it burst, a ring of it spreading.
  fx.ctx.glow.spawn({ x, y, z, life: 0.16, size: 0.32, sizeEnd: 0.08, color: scaled(look.bolt, 0.55), kind: GLOW_KIND.Glow, fadeIn: 1e-4 });
  fx.ctx.glow.spawn({ x, y, z, life: 0.22, size: 0.08, sizeEnd: 0.45, color: scaled(look.rim, 0.5), kind: GLOW_KIND.Ring, fadeIn: 1e-4 });
  sparks(fx, 22, x, y, z, any ? 0 : e.nx, any ? 0 : e.ny, 3.5, look.spark, TIER.Normal);
  const puffs = budgeted(fx.ctx.lit, 4, TIER.Cosmetic);
  for (let i = 0; i < puffs; i++) {
    fx.ctx.lit.spawn({ x, y, z, vx: e.nx * range(0.2, 0.6) + range(-0.2, 0.2), vy: e.ny * range(0.2, 0.6) + range(-0.2, 0.2), vz: range(0.3, 0.7), life: range(0.8, 1.4), size: range(0.08, 0.14), sizeEnd: range(0.35, 0.55), color: [0.42, 0.44, 0.47], alpha: 0.35, drag: 2, kind: LIT_KIND.Puff, fadeIn: 0.05 });
  }
}

/**
 * Something went through (`transit`): motes and sparks out of the far end (and sucked into the near one), each in
 * its own end's colour; a ripple at both. The local player's own passage: a flash of the far end's colour, a big ripple.
 */
export function onTransit(fx: PortalFx, e: SimEventMap["transit"], fromEnd: number, toEnd: number, local: boolean): void {
  const into = endLook(fromEnd);
  const outOf = endLook(toEnd);
  const soldier = e.what === "soldier";
  const z = soldier ? 1 : e.z;
  // Out of the far end: the way it now goes is away from that face (its normal is from x2, y2 back toward where it stands).
  fx.shocks.ring(e.x2, e.y2, soldier ? 2.2 : 1.2, soldier ? 0.55 : 0.3, 0.4);
  fx.shocks.ring(e.x, e.y, soldier ? 1.6 : 0.9, soldier ? 0.35 : 0.2, 0.35);
  fx.lights.add({ x: e.x2, y: e.y2, z: 1.1, color: scaled(outOf.light, soldier ? 2.4 : 1.2), radius: 5, shadows: true, priority: 3, life: 0.3, hold: 0.1 });
  const n = soldier ? 22 : 8;
  if (seen(fx.ctx, -1, e.x2, e.y2, z) || local) {
    sparks(fx, n, e.x2, e.y2, z, 0, 0, soldier ? 3.5 : 2.5, outOf.spark, TIER.Normal);
    motes(fx, soldier ? 18 : 6, e.x2, e.y2, z, 0, 0, scaled(outOf.rim, 0.55));
  }
  if (seen(fx.ctx, -1, e.x, e.y, z) || local) sparks(fx, Math.round(n * 0.6), e.x, e.y, z, 0, 0, 2, into.spark, TIER.Cosmetic);
  if (!local) return;
  // The local player's own passage: a ripple round him and a shudder (the system washes the screen in the far end's colour).
  fx.shocks.ring(e.x2, e.y2, 4.5, 0.9, 0.5);
  fx.ctx.camera.shake(0.12);
}
