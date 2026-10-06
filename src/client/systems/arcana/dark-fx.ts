/**
 * Darkness as it lives (light and shadow: an area that swallows light, sim/areas/swallow.ts; its look's `dark`,
 * client/looks/area-looks.ts). The dome of black itself is the renderer's (render/dark.ts: the FrameBuilder hands it
 * the cloud); this system draws what moves round it:
 *
 * - **As it breaks out** (its `area`): shards of what held it thrown off glinting, wisps of black flung out along the
 *   ground and drawn back as they fade, and the picture pulled in toward it for a moment — the air going in after the
 *   light.
 * - **While it stands**: motes of light drawn in from round its rim and dying as they reach it — as bright as the
 *   light there is to eat: by day pale gold, at night the last of the moon —, and the picture bent in toward it all
 *   round its rim (a ring of the shock pass, breathing).
 * - **Where a light sears it** (the sim's `sear`): sparks off the burning rim of the hole, and flecks of it torn loose
 *   and carried up.
 * - **Burnt away** (its `areaEnd` "burnt"): what is left of it goes up in a ring of embers.
 *
 * An area is never hidden by the fog of war (as smoke never is). Cosmetic: its own RNG, nothing here is the sim's.
 */
import type { RGB } from "../../../core/math";
import { Rng } from "../../../core/rng";
import type { ShockView } from "../../../render/frame";
import { AREA, areaExtent, type AreaEntity } from "../../../sim/areas/area";
import { floodsPoint } from "../../../sim/areas/flood";
import type { SmokeExtent } from "../../../sim/smoke";
import { areaLookOf, type DarkLook } from "../../looks/area-looks";
import { GLOW_KIND, LIT_KIND } from "../../particles";
import { darkness } from "../../sky";
import type { ClientContext, ClientSystem, FrameInfo } from "../../system";
import { budgeted, TIER } from "../effects-core";
import { ClosingRings } from "./closing-rings";
import type { Known } from "../../../sim/known";

const TAU = Math.PI * 2;
/** How far out of its rim a mote starts (shares of its radius), and how long it takes to die (s). */
const MOTE_FROM = [1.04, 1.34] as const;
const MOTE_LIFE = [0.7, 1.3] as const;
/** At night a mote is this share of its day's brightness: the little light there is to eat. */
const MOTE_NIGHT = 0.3;
/** As it breaks out the picture is drawn in over this many metres, this hard, for this long (s). */
const INHALE = { radius: 3.4, strength: 0.5, life: 0.55 } as const;

/** Its rim draws the picture in: a ring at this share of its radius, this wide (m), this hard; at most RIMS darknesses at once. */
const RIM = { at: 1.02, width: 0.75, bend: 0.22 } as const;
const RIMS = 3;

const scaled = (c: RGB, k: number): [number, number, number] => [c[0] * k, c[1] * k, c[2] * k];

export function darkFxSystem(): ClientSystem {
  const rng = new Rng(0x0d05_0da2);
  const closing = new ClosingRings();
  const extent: SmokeExtent = { radius: 0, density: 0 };
  /** Motes owed to each darkness (fractions of one), by area id. */
  const owed = new Map<number, number>();
  const offs: (() => void)[] = [];
  /** Each darkness's rim, bending the picture (reused). */
  const rims: ShockView[] = [];
  let dark = 0;

  /** It breaks out at (x, y): shards, wisps flung out and drawn back, the picture pulled in. */
  function open(ctx: ClientContext, L: DarkLook, x: number, y: number): void {
    const map = ctx.sim.map;
    const z = map.groundAt(x, y);
    closing.add(x, y, INHALE.radius, INHALE.strength, INHALE.life);
    const shards = budgeted(ctx.lit, L.shards, TIER.Normal);
    for (let i = 0; i < shards; i++) {
      const a = rng.range(0, TAU);
      const v = rng.range(1.5, 5.5);
      ctx.lit.spawn({ x, y, z: z + 0.15, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(1, 4), life: rng.range(2.5, 4.5), size: rng.range(0.014, 0.034), color: scaled(L.glass, rng.range(0.7, 1.6)), gravity: 9.8, drag: 0.4, kind: LIT_KIND.Slab, stretch: rng.range(0.2, 1.1), walls: true, restitution: 0.3, friction: 0.5, slide: 7, angle: a, spin: rng.range(-24, 24), fadeIn: 1e-4, fadeOut: 1 });
    }
    // Wisps of it flung out low, slowing, turning as they go: the dark pouring out ahead of the dome.
    const wisps = budgeted(ctx.lit, L.wisps, TIER.Normal);
    for (let i = 0; i < wisps; i++) {
      const a = rng.range(0, TAU);
      const v = rng.range(2.2, 6.5);
      const life = rng.range(0.7, 1.5);
      ctx.lit.spawn({ x, y, z: z + rng.range(0.1, 0.7), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0, 1.1), life, size: rng.range(0.25, 0.45), sizeEnd: rng.range(0.9, 1.5), color: [0.006, 0.004, 0.012], alpha: rng.range(0.7, 0.95), drag: 2.6, kind: LIT_KIND.Smoke, walls: true, restitution: 0, swirl: rng.range(-2, 2), fadeIn: 0.03, fadeOut: life * 0.6 });
    }
  }

  /** A mote of light drawn in from round `a`'s rim, dying as it reaches it. */
  function mote(ctx: ClientContext, a: Readonly<Known<AreaEntity>>, L: DarkLook, radius: number, k: number): void {
    const map = ctx.sim.map;
    const at = rng.range(0, TAU);
    const r0 = radius * rng.range(MOTE_FROM[0], MOTE_FROM[1]);
    const x = a.x + Math.cos(at) * r0;
    const y = a.y + Math.sin(at) * r0;
    // Only from the open floor on its side of a wall.
    if (map.isSolid(Math.floor(x), Math.floor(y)) || !floodsPoint(a.flood, a.x + Math.cos(at) * radius * 0.97, a.y + Math.sin(at) * radius * 0.97)) return;
    const life = rng.range(MOTE_LIFE[0], MOTE_LIFE[1]);
    const v = (r0 - radius * 0.9) / life;
    ctx.glow.spawn({ x, y, z: map.groundAt(x, y) + rng.range(0.15, 1.9), vx: -Math.cos(at) * v, vy: -Math.sin(at) * v, vz: rng.range(-0.25, 0.1), life, size: rng.range(0.02, 0.042), sizeEnd: 0.006, color: scaled(L.mote, k * rng.range(0.5, 1.2)), kind: GLOW_KIND.Spark, stretch: 0.06, swirl: rng.range(-1.6, 1.6), fadeIn: life * 0.25, fadeOut: life * 0.45 });
  }

  /** Sparks off the rim of a hole burnt through it at (x, y), `radius` m wide, and flecks of it carried up. */
  function burn(ctx: ClientContext, L: DarkLook, x: number, y: number, radius: number): void {
    const z = ctx.sim.map.groundAt(x, y);
    const n = budgeted(ctx.glow, L.sparks, TIER.Cosmetic);
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, TAU);
      const r = radius * rng.range(0.85, 1.1);
      const life = rng.range(0.35, 0.9);
      const v = rng.range(0.4, 2.2);
      ctx.glow.spawn({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, z: z + rng.range(0.3, 2.4), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0.6, 2.6), life, size: rng.range(0.016, 0.034), color: scaled(L.ember, rng.range(0.5, 1.2)), kind: GLOW_KIND.Spark, stretch: 0.03, gravity: -0.6, drag: 1.6, swirl: rng.range(-3, 3), fadeIn: 1e-3, fadeOut: life * 0.7 });
    }
    const flecks = budgeted(ctx.lit, Math.round(L.sparks / 3), TIER.Cosmetic);
    for (let i = 0; i < flecks; i++) {
      const a = rng.range(0, TAU);
      const r = radius * rng.range(0.9, 1.15);
      const life = rng.range(0.8, 1.5);
      ctx.lit.spawn({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, z: z + rng.range(0.4, 2), vx: Math.cos(a) * 0.4, vy: Math.sin(a) * 0.4, vz: rng.range(0.6, 1.6), life, size: rng.range(0.1, 0.18), sizeEnd: rng.range(0.3, 0.5), color: [0.006, 0.004, 0.012], alpha: rng.range(0.5, 0.8), drag: 1.4, kind: LIT_KIND.Smoke, swirl: rng.range(-2, 2), fadeIn: 0.04, fadeOut: life * 0.7 });
    }
  }

  /** What is left of it goes up: a ring of embers where its rim was. */
  function burnOut(ctx: ClientContext, L: DarkLook, x: number, y: number, radius: number): void {
    const z = ctx.sim.map.groundAt(x, y);
    const n = budgeted(ctx.glow, L.sparks * 5, TIER.Normal);
    for (let i = 0; i < n; i++) {
      const a = rng.range(0, TAU);
      const r = radius * Math.sqrt(rng.range(0.1, 1));
      const life = rng.range(0.6, 1.5);
      ctx.glow.spawn({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, z: z + rng.range(0.2, 2.2), vx: Math.cos(a) * rng.range(0.3, 1.6), vy: Math.sin(a) * rng.range(0.3, 1.6), vz: rng.range(0.8, 3.2), life, size: rng.range(0.016, 0.036), color: scaled(L.ember, rng.range(0.4, 1.1)), kind: GLOW_KIND.Spark, stretch: 0.03, gravity: -0.4, drag: 1.3, swirl: rng.range(-3, 3), fadeIn: 1e-3, fadeOut: life * 0.75 });
    }
    ctx.glow.spawn({ x, y, z: z + 0.06, life: 0.5, size: radius * 0.5, sizeEnd: radius * 1.5, color: scaled(L.ember, 0.22), kind: GLOW_KIND.Ring, fadeIn: 1e-4, fadeOut: 0.42 });
  }

  /** How much of a darkness's radius is left when it is burnt away: where its last embers rise. */
  const lastRadius = new Map<number, number>();

  /** What a restart, or a new round, takes (client/round-clean.ts): the dark closing, what is owed. */
  const clear = (): void => {
    closing.clear();
    owed.clear();
    lastRadius.clear();
  };
  return {
    name: "dark-fx",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("area", (e) => {
          const L = areaLookOf(e.def).dark;
          if (L) open(ctx, L, e.x, e.y);
        }),
        ev.on("sear", (e) => {
          const L = areaLookOf(e.def).dark;
          if (L) burn(ctx, L, e.x, e.y, e.radius);
        }),
        ev.on("areaEnd", (e) => {
          const L = areaLookOf(e.def).dark;
          if (L && e.reason === "burnt") burnOut(ctx, L, e.x, e.y, lastRadius.get(e.areaId) ?? 2);
          owed.delete(e.areaId);
          lastRadius.delete(e.areaId);
        }),
        ev.on("reset", clear),
      );
    },
    update(ctx: ClientContext, frame: FrameInfo) {
      closing.update(frame.dt);
      if (frame.dt <= 0) return;
      dark = darkness(ctx.settings.timeOfDay);
      const k = 1 - (1 - MOTE_NIGHT) * dark;
      for (const a of ctx.sim.world.all(AREA)) {
        const L = areaLookOf(a.def).dark;
        if (!L) continue;
        areaExtent(a, extent);
        lastRadius.set(a.id, extent.radius);
        if (extent.radius < 0.5 || extent.density <= 0.05) continue;
        let due = (owed.get(a.id) ?? 0) + L.motes * extent.density * (extent.radius / a.radius) * frame.dt;
        for (let n = budgeted(ctx.glow, Math.floor(due), TIER.Cosmetic); due >= 1; due--) if (n-- > 0) mote(ctx, a, L, extent.radius, k);
        owed.set(a.id, due);
      }
    },
    draw(ctx, frame, out) {
      closing.draw(out.shocks);
      // The picture drawn in a little all round its rim, breathing: the light bends toward it.
      let n = 0;
      for (const a of ctx.sim.world.all(AREA)) {
        if (!areaLookOf(a.def).dark || n >= RIMS) continue;
        areaExtent(a, extent);
        if (extent.radius < 0.5 || extent.density <= 0.05) continue;
        const rim = (rims[n] ??= { x: 0, y: 0, radius: 0, width: RIM.width, strength: 0, kind: 0 });
        n++;
        rim.x = a.x;
        rim.y = a.y;
        rim.radius = extent.radius * RIM.at;
        rim.strength = -RIM.bend * extent.density * (0.8 + 0.2 * Math.sin(frame.time * 1.1 + a.id));
        out.shocks.push(rim);
      }
    },
    clearRound: clear,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      closing.clear();
      owed.clear();
      lastRadius.clear();
    },
  };
}
