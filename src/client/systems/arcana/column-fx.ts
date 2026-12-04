/**
 * A column of light from the sky as it is seen (light and shadow: an area with a `column` look, client/looks/
 * area-looks.ts — sunlight called down and dragged over the ground). The shaft and the footprint are the renderer's
 * (render/column.ts: this system hands it the column each frame); round them it puts
 *
 * - **its light**, low over where it lands and casting shadows: the walls and the props throw theirs outward through
 *   the light's own row, the bodies through shadows of their own (client/light-shadows.ts) — long ones, since the
 *   light hangs barely over their heads; by day less of it and of its footprint is added (its look's `day`: the
 *   sun is on the ground already);
 * - **what burns**: sparks spat off the ground round its rim, wisps of smoke off what it scorches, the heat's shimmer
 *   over it, and the scorch it drags along the ground;
 * - **dust**: motes glinting as they sink through the shaft;
 * - **as it comes down** (its `area`): a ring of light racing out over the ground.
 *
 * Where it lands is the sim's (sim/roofs.ts `groundUnder`): the floor, a block's top, a roof — under a roof nothing
 * of it shows below. An area is never hidden by the fog of war. Cosmetic: its own RNG.
 */
import type { RGB } from "../../../core/math";
import { hash2, Rng } from "../../../core/rng";
import type { ColumnView, ShockView } from "../../../render/frame";
import { DECAL_KIND } from "../../../render/decals";
import { AREA, areaExtent, type AreaEntity } from "../../../sim/areas/area";
import { groundUnder, underRoof } from "../../../sim/roofs";
import type { SmokeExtent } from "../../../sim/smoke";
import { LightShadows } from "../../light-shadows";
import { areaLookOf, type ColumnLook } from "../../looks/area-looks";
import { GLOW_KIND, LIT_KIND } from "../../particles";
import { seenByLocal } from "../../seen";
import type { ClientContext, ClientSystem, FrameInfo } from "../../system";
import { budgeted, TIER } from "../effects-core";
import type { Known } from "../../../sim/known";

const TAU = Math.PI * 2;
/** From how high something would come down on what is there (m): over every roof. */
const SKY = 100;
/** A column's scorch (linear albedo of the char). */
const CHAR: RGB = [0.02, 0.017, 0.014];
/** At most this many columns shimmer at once (the shock pass's slots are few). */
const HAZES = 2;

const luma = (c: RGB): number => 0.3 * c[0] + 0.5 * c[1] + 0.2 * c[2];
const scaled = (c: RGB, k: number): [number, number, number] => [c[0] * k, c[1] * k, c[2] * k];

/** What a column owes of each particle (fractions of one), and where it last left a scorch. */
interface Owed {
  motes: number;
  sparks: number;
  smoke: number;
  x: number;
  y: number;
}

export function columnFxSystem(): ClientSystem {
  const rng = new Rng(0x50_1a_7ce);
  const extent: SmokeExtent = { radius: 0, density: 0 };
  const owed = new Map<number, Owed>();
  const views: ColumnView[] = [];
  const hazes: ShockView[] = [];
  const shadows = new LightShadows();
  const offs: (() => void)[] = [];

  /** Where column `a` lands (m): the floor, a block's top, a roof. */
  const landing = (ctx: ClientContext, a: Readonly<Known<AreaEntity>>): number => groundUnder(ctx.sim.map, Math.floor(a.x), Math.floor(a.y), SKY);

  /** A mote of dust in the shaft, glinting as it sinks. */
  function mote(ctx: ClientContext, a: Readonly<Known<AreaEntity>>, L: ColumnLook, radius: number, ground: number): void {
    const at = rng.range(0, TAU);
    const r = radius * Math.sqrt(rng.range(0, 0.8));
    const life = rng.range(0.7, 1.5);
    ctx.glow.spawn({ x: a.x + Math.cos(at) * r, y: a.y + Math.sin(at) * r, z: ground + rng.range(0.3, L.height * 0.55), vx: rng.range(-0.12, 0.12), vy: rng.range(-0.12, 0.12), vz: rng.range(-0.5, -0.12), life, size: rng.range(0.012, 0.026), color: scaled(L.shaft, rng.range(0.35, 0.9)), kind: GLOW_KIND.Spark, stretch: 0.02, swirl: rng.range(-1.2, 1.2), fadeIn: life * 0.3, fadeOut: life * 0.4 });
  }

  /** A spark spat off the ground at its rim. */
  function spark(ctx: ClientContext, a: Readonly<Known<AreaEntity>>, L: ColumnLook, radius: number, ground: number): void {
    const at = rng.range(0, TAU);
    const r = radius * rng.range(0.82, 1.06);
    const v = rng.range(0.5, 2.6);
    const life = rng.range(0.3, 0.9);
    ctx.glow.spawn({ x: a.x + Math.cos(at) * r, y: a.y + Math.sin(at) * r, z: ground + 0.05, vx: Math.cos(at) * v, vy: Math.sin(at) * v, vz: rng.range(1.2, 3.6), life, size: rng.range(0.014, 0.03), color: scaled(L.spark, rng.range(0.5, 1.2)), kind: GLOW_KIND.Spark, stretch: 0.035, gravity: 5, drag: 0.8, fadeIn: 1e-3, fadeOut: life * 0.6 });
  }

  /** A wisp of smoke off what it scorches, carried up. */
  function wisp(ctx: ClientContext, a: Readonly<Known<AreaEntity>>, radius: number, ground: number): void {
    const at = rng.range(0, TAU);
    const r = radius * Math.sqrt(rng.range(0.2, 1));
    const life = rng.range(0.9, 1.7);
    ctx.lit.spawn({ x: a.x + Math.cos(at) * r, y: a.y + Math.sin(at) * r, z: ground + 0.1, vx: rng.range(-0.25, 0.25), vy: rng.range(-0.25, 0.25), vz: rng.range(0.9, 2), life, size: rng.range(0.12, 0.22), sizeEnd: rng.range(0.45, 0.8), color: [0.05, 0.045, 0.04], alpha: rng.range(0.22, 0.4), drag: 0.7, kind: LIT_KIND.Smoke, swirl: rng.range(-1.5, 1.5), fadeIn: 0.06, fadeOut: life * 0.7 });
  }

  /** It comes down at (x, y): a ring of light racing out over the ground, and a first spit of sparks. */
  function comeDown(ctx: ClientContext, L: ColumnLook, x: number, y: number, radius: number): void {
    const z = groundUnder(ctx.sim.map, Math.floor(x), Math.floor(y), SKY);
    ctx.glow.spawn({ x, y, z: z + 0.06, life: 0.55, size: radius * 0.4, sizeEnd: radius * L.ring, color: L.flash, kind: GLOW_KIND.Ring, fadeIn: 1e-4, fadeOut: 0.45 });
    for (let n = budgeted(ctx.glow, Math.round(L.sparks * 0.4), TIER.Normal); n > 0; n--) {
      const at = rng.range(0, TAU);
      const v = rng.range(1.5, 5);
      const life = rng.range(0.3, 0.8);
      ctx.glow.spawn({ x, y, z: z + 0.08, vx: Math.cos(at) * v, vy: Math.sin(at) * v, vz: rng.range(1.5, 4.5), life, size: rng.range(0.014, 0.03), color: scaled(L.spark, rng.range(0.6, 1.3)), kind: GLOW_KIND.Spark, stretch: 0.04, gravity: 6, drag: 0.9, fadeIn: 1e-3, fadeOut: life * 0.6 });
    }
  }

  return {
    name: "column-fx",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("area", (e) => {
          const L = areaLookOf(e.def).column;
          if (L) comeDown(ctx, L, e.x, e.y, e.radius);
        }),
        ev.on("areaEnd", (e) => owed.delete(e.areaId)),
        ev.on("reset", () => owed.clear()),
      );
    },
    update(ctx: ClientContext, frame: FrameInfo) {
      if (frame.dt <= 0) return;
      for (const a of ctx.sim.world.all(AREA)) {
        const L = areaLookOf(a.def).column;
        if (!L) continue;
        areaExtent(a, extent);
        if (extent.radius < 0.1 || extent.density <= 0.02) continue;
        let o = owed.get(a.id);
        if (!o) owed.set(a.id, (o = { motes: 0, sparks: 0, smoke: 0, x: Number.NaN, y: Number.NaN }));
        const ground = landing(ctx, a);
        // As much of each as its disc is of its full one, and as strong as it is.
        const k = extent.density * (extent.radius / a.radius) ** 2 * frame.dt;
        o.motes += L.motes * k;
        o.sparks += L.sparks * k;
        o.smoke += L.smoke * k;
        for (let n = budgeted(ctx.glow, Math.floor(o.motes), TIER.Cosmetic); o.motes >= 1; o.motes--) if (n-- > 0) mote(ctx, a, L, extent.radius, ground);
        for (let n = budgeted(ctx.glow, Math.floor(o.sparks), TIER.Cosmetic); o.sparks >= 1; o.sparks--) if (n-- > 0) spark(ctx, a, L, extent.radius, ground);
        for (let n = budgeted(ctx.lit, Math.floor(o.smoke), TIER.Cosmetic); o.smoke >= 1; o.smoke--) if (n-- > 0) wisp(ctx, a, extent.radius, ground);
      }
    },
    draw(ctx, _frame, out) {
      shadows.begin();
      const cam = ctx.camera.view();
      // How much of the day is out (sim/daylight.ts: the rules' `dark` is 0 by day, 1 at night).
      const daylight = 1 - Math.min(1, Math.max(0, ctx.sim.rules.dark));
      let n = 0;
      for (const a of ctx.sim.world.all(AREA)) {
        const L = areaLookOf(a.def).column;
        if (!L) continue;
        areaExtent(a, extent);
        if (extent.radius < 0.05 || extent.density <= 0.01) continue;
        const ground = landing(ctx, a);
        const strength = extent.density;
        const size = (extent.radius / a.radius) ** 2;
        // What it adds to the ground: all of it at night, its look's `day` of it under the sun.
        const added = 1 - (1 - L.day) * daylight;
        const v = (views[n] ??= { x: 0, y: 0, radius: 0, ground: 0, strength: 0, shaft: L.shaft, heart: L.heart, height: 0, dust: 0, seed: 0, foot: 1 });
        v.x = a.x;
        v.y = a.y;
        v.radius = extent.radius;
        v.ground = ground;
        v.strength = strength;
        v.shaft = L.shaft;
        v.heart = L.heart;
        v.foot = added;
        v.height = L.height;
        v.dust = L.dust;
        v.seed = hash2(a.id, 5, 11);
        out.columns.push(v);
        // Its light: low over where it lands, steady (it is the sun's), as bright as its disc is whole. Whoever
        // stands in the column throws no shadow from it: the light there comes down on it.
        const bright = strength * size * added;
        out.lights.add({ x: a.x, y: a.y, z: ground + L.lightZ, color: scaled(L.light, bright), radius: L.reach, shadows: true, priority: 8, falloff: L.falloff });
        shadows.cast(out, cam, ctx.sim.state.soldiers, { x: a.x, y: a.y, z: ground + L.lightZ, reach: L.reach, luma: luma(L.light) * bright, falloff: L.falloff, dark: L.shadow, penumbra: L.penumbra, inner: extent.radius }, (s) => seenByLocal(ctx, s));
        // The heat's shimmer over it.
        if (n < HAZES && L.haze > 0) {
          const h = (hazes[n] ??= { x: 0, y: 0, radius: 0, width: 0, strength: 0, kind: 1 });
          h.x = a.x;
          h.y = a.y;
          h.radius = extent.radius * 1.6;
          h.width = h.radius;
          h.strength = L.haze * strength;
          out.shocks.push(h);
        }
        // The scorch it drags over open ground: a stamp where it came down, and every `step` m after.
        const o = owed.get(a.id);
        if (o && L.scorch > 0 && size > 0.5 && !underRoof(ctx.sim.map, a.x, a.y) && !(Math.hypot(a.x - o.x, a.y - o.y) < L.step)) {
          o.x = a.x;
          o.y = a.y;
          out.decals.push({ x: a.x, y: a.y, z: ground, radius: extent.radius * 0.95, rot: rng.range(0, TAU), kind: DECAL_KIND.Scorch, color: CHAR, alpha: L.scorch, seed: rng.next() });
        }
        n++;
      }
    },
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      owed.clear();
    },
  };
}
