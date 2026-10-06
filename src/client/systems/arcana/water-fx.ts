/**
 * Water in the world (surfaces): what an orb of it bursting shows (its look's `elements.gush`, on its `burst` event),
 * and what a pool of it shows besides the water on the ground (an area look's `water`; the water itself is stamped:
 * ground-stamps.ts):
 *
 * - **The gush**: a column of white water thrown up where it broke and a crown of drops thrown out round it, falling
 *   back; a ring of white spray racing out low over the ground; a mist hanging over it for a moment; a glint as it
 *   breaks and a ripple in the air.
 * - **Ripples**: rings spreading over the pool, as many as it is deep.
 * - **Wading**: whoever moves through it kicks up drops, a ring at its feet.
 * - **Steam**: where the pool reaches a fire (an area whose look has flames), white steam boils up off it, and a
 *   last burst of it as the fire goes out.
 *
 * Particles belong to what made them for the fog of war (an enemy's the local eye cannot see are not drawn).
 * Cosmetic: its own RNG, nothing here is the sim's; no area and no item is named.
 */
import { Rng } from "../../../core/rng";
import { AREA, areaExtent } from "../../../sim/areas/area";
import { floodHas } from "../../../sim/areas/flood";
import { onGround } from "../../../sim/areas/ground";
import type { AreaEntity } from "../../../sim/areas/types";
import type { SmokeExtent } from "../../../sim/smoke";
import { lookOf } from "../../looks";
import type { GushLook } from "../../looks/element-looks";
import { areaLookOf, type WaterLook } from "../../looks/area-looks";
import { GLOW_KIND, LIT_KIND } from "../../particles";
import { seenByEye } from "../../renderers/fog";
import { darkness } from "../../sky";
import type { ClientContext, ClientSystem } from "../../system";
import { budgeted, TIER, TimedShocks } from "../effects-core";
import type { Known } from "../../../sim/known";

const TAU = Math.PI * 2;
/** Whoever moves faster than this through a pool throws water up (m/s); a ring at its feet every this many metres. */
const WADE_SPEED = 0.8;
const WADE_RING = 0.7;
/** A fire going out in water: its last burst of steam, in puffs per metre of its radius. */
const LAST_STEAM = 9;

const extent: SmokeExtent = { radius: 0, density: 0 };

type RGB = readonly [number, number, number];
const tinted = (c: RGB, k: number): [number, number, number] => [c[0] * k, c[1] * k, c[2] * k];

export function waterFxSystem(): ClientSystem {
  const rng = new Rng(0x71de_0b01);
  const shocks = new TimedShocks();
  const offs: (() => void)[] = [];
  /** Ripples and steam owed per pool, drops and rings owed per wading soldier (fractions carry). */
  const ripples = new Map<number, number>();
  const steams = new Map<number, number>();
  const wades = new Map<number, number>();
  const rings = new Map<number, number>();
  /** How wide each fire a pool reaches burned when last seen (m): its last burst of steam is as wide. */
  const fires = new Map<number, number>();
  let dark = 0;

  /** How bright what catches the light is drawn: the sun's glitter by day, the lamps' by night. */
  const lit = (): number => 0.5 + 0.35 * (1 - dark);

  /** The gush at (x, y), `z` its ground: the column, the crown, the spray's ring, the mist and the glint. */
  const gush = (ctx: ClientContext, L: GushLook, x: number, y: number, z: number, owner: number, team: number): void => {
    shocks.ring(x, y, L.roll * 0.8, 0.12, 0.3);
    if (!seenByEye(ctx, owner, team, x, y, z + 0.5)) return;
    const k = lit();
    ctx.glow.spawn({ x, y, z: z + 0.4, life: 0.2, size: L.size * 0.5, sizeEnd: L.size, color: tinted(L.glint, k), kind: GLOW_KIND.Glow, fadeIn: 1e-4, fadeOut: 0.18 });
    ctx.glow.spawn({ x, y, z: z + 0.04, life: 0.5, size: 0.3, sizeEnd: L.roll * 1.5, color: tinted(L.glint, 0.3 * k), kind: GLOW_KIND.Ring, fadeIn: 1e-4, fadeOut: 0.4 });
    // The column: white water thrown straight up where it broke, falling back on itself.
    const column = budgeted(ctx.lit, 9, TIER.Normal);
    for (let i = 0; i < column; i++) {
      const life = rng.range(0.55, 0.95);
      ctx.lit.spawn({ x: x + rng.range(-0.15, 0.15), y: y + rng.range(-0.15, 0.15), z: z + 0.1, vx: rng.range(-0.5, 0.5), vy: rng.range(-0.5, 0.5), vz: L.up * rng.range(0.45, 1), life, size: rng.range(0.18, 0.28), sizeEnd: rng.range(0.42, 0.62), color: L.spray, alpha: rng.range(0.6, 0.82), drag: 1.1, gravity: 7, kind: LIT_KIND.Smoke, angle: rng.range(0, TAU), spin: rng.range(-2, 2), fadeIn: 0.02, fadeOut: life * 0.6 });
    }
    // The crown: drops thrown out and up — the further out, the lower —, glinting, falling back and gone.
    const drops = budgeted(ctx.lit, L.drops, TIER.Normal);
    for (let i = 0; i < drops; i++) {
      const a = rng.range(0, TAU);
      const out = rng.range(0.15, 1);
      const v = L.speed * out;
      const shade = rng.range(0.8, 1.25);
      ctx.lit.spawn({ x: x + Math.cos(a) * 0.12, y: y + Math.sin(a) * 0.12, z: z + 0.12, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: L.up * rng.range(0.4, 1) * (1.15 - 0.6 * out), life: rng.range(0.8, 1.5), size: rng.range(0.036, 0.08), color: tinted(L.water, shade), kind: LIT_KIND.Droplet, stretch: 0.1, gravity: 9.8, drag: 0.35, walls: true, restitution: 0.05, friction: 0.15, slide: 12, fadeIn: 1e-3, fadeOut: 0.3 });
      if (i % 4 === 0) ctx.glow.spawn({ x, y, z: z + 0.2, vx: Math.cos(a) * v * 1.1, vy: Math.sin(a) * v * 1.1, vz: L.up * rng.range(0.5, 1), life: rng.range(0.3, 0.6), size: rng.range(0.016, 0.028), color: tinted(L.glint, k), kind: GLOW_KIND.Spark, stretch: 0.016, gravity: 9.8, drag: 0.4, fadeIn: 1e-3 });
    }
    // The spray: a white ring racing out low over the ground, slowing as it goes.
    const puffs = budgeted(ctx.lit, L.puffs, TIER.Normal);
    for (let i = 0; i < puffs; i++) {
      const a = (i / Math.max(1, puffs)) * TAU + rng.range(-0.14, 0.14);
      const v = (L.roll / L.life) * rng.range(1.7, 2.7);
      const life = L.life * rng.range(0.7, 1.1);
      ctx.lit.spawn({ x: x + Math.cos(a) * 0.2, y: y + Math.sin(a) * 0.2, z: z + rng.range(0.06, 0.22), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0.2, 0.9), life, size: rng.range(0.13, 0.2), sizeEnd: rng.range(0.38, 0.6), color: L.spray, alpha: rng.range(0.42, 0.66), drag: 2.6, gravity: 1.5, kind: LIT_KIND.Smoke, walls: true, restitution: 0.05, angle: rng.range(0, TAU), spin: rng.range(-1.6, 1.6), fadeIn: 0.03, fadeOut: life * 0.75 });
    }
    // The mist: what is left hanging over it, thinning as it drifts up.
    const mist = budgeted(ctx.lit, L.mist, TIER.Cosmetic);
    for (let i = 0; i < mist; i++) {
      const p = rng.disc(L.roll * 0.55);
      const life = rng.range(1.4, 2.4);
      ctx.lit.spawn({ x: x + p.x, y: y + p.y, z: z + rng.range(0.3, 0.9), vx: p.x * 0.3, vy: p.y * 0.3, vz: rng.range(0.1, 0.4), life, size: rng.range(0.5, 0.8), sizeEnd: rng.range(1.2, 1.7), color: L.spray, alpha: rng.range(0.12, 0.22), drag: 1.4, kind: LIT_KIND.Smoke, angle: rng.range(0, TAU), spin: rng.range(-0.6, 0.6), fadeIn: 0.25, fadeOut: life * 0.7 });
    }
  };

  /** A ring spreading over the water at (x, y), `wide` m across at its widest. */
  const ring = (ctx: ClientContext, W: WaterLook, x: number, y: number, z: number, wide: number, k: number): void => {
    const life = W.life * rng.range(0.75, 1.2);
    ctx.glow.spawn({ x, y, z: z + 0.03, life, size: 0.06, sizeEnd: wide, color: tinted(W.glint, k), kind: GLOW_KIND.Ring, fadeIn: 0.04, fadeOut: life * 0.8 });
  };

  /** `n` puffs of steam boiling up round (x, y), within `r` m. */
  const steam = (ctx: ClientContext, W: WaterLook, x: number, y: number, z: number, r: number, n: number): void => {
    for (let i = 0; i < n; i++) {
      const p = rng.disc(r);
      const life = rng.range(1.3, 2.3);
      ctx.lit.spawn({ x: x + p.x, y: y + p.y, z: z + rng.range(0.1, 0.5), vx: p.x * 0.4 + rng.range(-0.2, 0.2), vy: p.y * 0.4 + rng.range(-0.2, 0.2), vz: rng.range(1.1, 2.4), life, size: rng.range(0.26, 0.42), sizeEnd: rng.range(1.1, 1.7), color: W.vapour, alpha: rng.range(0.34, 0.55), drag: 1.2, kind: LIT_KIND.Smoke, angle: rng.range(0, TAU), spin: rng.range(-1.2, 1.2), fadeIn: 0.08, fadeOut: life * 0.7 });
    }
  };

  /** `dt` s of pool `a` (look `W`): its ripples, what wades through it, its steam where it reaches a fire. */
  const pool = (ctx: ClientContext, a: Known<AreaEntity>, W: WaterLook, dt: number): void => {
    areaExtent(a, extent);
    const R = extent.radius * W.reach;
    const whole = Math.min(1, Math.max(0, a.strength)) * extent.density;
    if (R < 0.2 || whole < 0.04) return;
    const z = ctx.sim.map.groundAt(a.originX, a.originY);
    const seen = seenByEye(ctx, a.owner, a.team, a.x, a.y, z + 0.3);
    const k = lit();
    // Ripples: where its drops fall back and its water settles — fewer as it drains.
    if (seen) {
      let due = (ripples.get(a.id) ?? 0) + W.ripples * whole * dt;
      for (; due >= 1; due--) {
        const p = rng.disc(R * 0.92);
        if (floodHas(a.flood, Math.floor(a.x + p.x), Math.floor(a.y + p.y))) ring(ctx, W, a.x + p.x, a.y + p.y, z, W.ring * rng.range(0.5, 1.1), k * whole);
      }
      ripples.set(a.id, due);
    }
    // Wading: drops kicked up ahead of whoever moves through it, a ring at its feet.
    for (const s of ctx.sim.state.soldiers) {
      const speed = Math.hypot(s.vx, s.vy);
      if (!s.alive || s.hidden || s.lift > 0 || speed < WADE_SPEED || onGround(ctx.sim, a, s.x, s.y) <= 0.1) continue;
      if (!seenByEye(ctx, s.id, s.team, s.x, s.y, 0.3)) continue;
      const due = (wades.get(s.id) ?? 0) + W.wade * speed * whole * dt;
      const n = budgeted(ctx.lit, Math.floor(due), TIER.Cosmetic);
      wades.set(s.id, due - Math.floor(due));
      const ux = s.vx / speed;
      const uy = s.vy / speed;
      for (let i = 0; i < n; i++) {
        const side = rng.range(-0.2, 0.2);
        const v = speed * rng.range(0.3, 0.9);
        ctx.lit.spawn({ x: s.x + ux * 0.1 - uy * side, y: s.y + uy * 0.1 + ux * side, z: z + 0.05, vx: ux * v + rng.range(-0.9, 0.9), vy: uy * v + rng.range(-0.9, 0.9), vz: rng.range(1, 2.6), life: rng.range(0.5, 0.9), size: rng.range(0.03, 0.06), stretch: 0.08, color: tinted(W.water, rng.range(0.85, 1.2)), kind: LIT_KIND.Droplet, gravity: 9.8, drag: 0.4, fadeIn: 1e-3, fadeOut: 0.2 });
      }
      const far = (rings.get(s.id) ?? 0) + speed * dt;
      if (far >= WADE_RING) ring(ctx, W, s.x, s.y, z, W.ring * 1.2, k * whole);
      rings.set(s.id, far >= WADE_RING ? 0 : far);
    }
    // Steam: off every fire it reaches, for as long as that burns.
    if (W.steam <= 0) return;
    let owed = steams.get(a.id) ?? 0;
    for (const f of ctx.sim.world.all(AREA)) {
      if (f === a || areaLookOf(f.def).fire === undefined || onGround(ctx.sim, a, f.x, f.y) <= 0) continue;
      areaExtent(f, extent);
      fires.set(f.id, extent.radius);
      owed += W.steam * Math.min(1, f.strength) * extent.density * dt;
      const n = seenByEye(ctx, f.owner, f.team, f.x, f.y, z + 0.5) ? budgeted(ctx.lit, Math.floor(owed), TIER.Normal) : 0;
      owed -= Math.floor(owed);
      steam(ctx, W, f.x, f.y, z, extent.radius * 0.8, n);
    }
    steams.set(a.id, owed);
  };

  /** The water (its look) that lies at (x, y) now, if any. */
  const waterAt = (ctx: ClientContext, x: number, y: number): WaterLook | undefined => {
    for (const a of ctx.sim.world.all(AREA)) {
      const W = areaLookOf(a.def).water;
      if (W && onGround(ctx.sim, a, x, y) > 0) return W;
    }
    return undefined;
  };

  /** What a restart, or a new round, takes (client/round-clean.ts): the shocks, the ripples, the steam, the wading, the rings, the fires put out. */
  const clear = (): void => {
    shocks.clear();
    ripples.clear();
    steams.clear();
    wades.clear();
    rings.clear();
    fires.clear();
  };
  return {
    name: "water-fx",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("burst", (e) => {
          const L = lookOf(e.item)?.elements?.gush;
          if (!L) return;
          const owner = ctx.sim.soldier(e.ownerId);
          gush(ctx, L, e.x, e.y, ctx.sim.map.groundAt(e.x, e.y), e.ownerId, owner?.team ?? -1);
        }),
        // A fire put out where water lies: its last burst of steam.
        ev.on("areaEnd", (e) => {
          ripples.delete(e.areaId);
          steams.delete(e.areaId);
          const r = fires.get(e.areaId);
          fires.delete(e.areaId);
          if (r === undefined || e.reason !== "smothered") return;
          const W = waterAt(ctx, e.x, e.y);
          if (W && W.steam > 0) steam(ctx, W, e.x, e.y, ctx.sim.map.groundAt(e.x, e.y), r * 0.7, budgeted(ctx.lit, Math.round(LAST_STEAM * r), TIER.Normal));
        }),
        ev.on("leave", (e) => {
          wades.delete(e.soldierId);
          rings.delete(e.soldierId);
        }),
        ev.on("reset", clear),
      );
    },
    update(ctx, frame) {
      dark = darkness(ctx.settings.timeOfDay);
      shocks.update(frame.dt);
      if (frame.dt <= 0) return;
      for (const a of ctx.sim.world.all(AREA)) {
        const W = areaLookOf(a.def).water;
        if (W) pool(ctx, a, W, frame.dt);
      }
    },
    draw(_ctx, _frame, out) {
      shocks.draw(out.shocks);
    },
    clearRound: clear,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      shocks.clear();
      ripples.clear();
      steams.clear();
      wades.clear();
      rings.clear();
      fires.clear();
    },
  };
}
