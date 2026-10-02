/**
 * A plate that reflects, as it is seen (the sim's `reflect`, sim/melee/reflect.ts: a round or a flying thing a
 * shield's plate threw back; how it looks is the shield's: `ItemLook.nature.mirror`, a `MirrorLook` — a plate
 * without one throws things back unseen):
 *
 * - **The glint**, when what it threw back gets there — a round's tracer flies to the plate first (a later bounce's:
 *   the way it flew, leg after leg), a rocket is there already —: a star of the mirror's light laid along the way the
 *   thing leaves, its heart white-hot, a ring racing out from it, and a blink of its light on the ground round it.
 * - **Sparks** thrown down the way it leaves: a round's a handful, a pellet's a few, a rocket's a spray.
 * - **Something big** (a rocket, a shell) is all of that larger, with a ripple in the air.
 * - **A mirror worn through** bursts as it throws its last one back: shards of it (the shield's own colour for them)
 *   thrown out and falling, glittering, in a flash.
 *
 * The tracer bent off the plate is the tracers' own: the round's next leg (`bullet` with `off`, client/systems/
 * effects-guns.ts). Drawn where the local eye sees the plate, or for its bearer's side (the rule the other effects
 * keep). Cosmetic: its own RNG, nothing here is the sim's.
 */
import type { RGB } from "../../../core/math";
import { Rng } from "../../../core/rng";
import type { SimEventMap } from "../../../sim/events";
import type { DrawLists } from "../../frame-builder";
import { firesPellets, lookOf, type MirrorLook } from "../../looks";
import { GLOW_KIND, LIT_KIND } from "../../particles";
import { seenByEye } from "../../renderers/fog";
import { darkness } from "../../sky";
import type { ClientContext, ClientSystem, FrameInfo } from "../../system";
import { TracerClock } from "../../tracer";
import { PRIORITY, TimedLights, TimedShocks } from "../effects-core";

/** How much larger a flying thing's glint is than a round's, and a pellet's smaller. */
export const BIG = 1.9;
export const SMALL = 0.55;
/** Shards a mirror bursts into. */
export const SHARDS = 38;
/** How white-hot the glint's heart is drawn (the lit core's own measure, 0..1). */
const WHITE = 0.85;

/** `c` × `k`. */
const scaled = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];
/** From `a` to `b` by `t`. */
const mixed = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export function mirrorSystem(): ClientSystem {
  const rng = new Rng(0x3172_0a2d);
  const lights = new TimedLights();
  const shocks = new TimedShocks();
  const tracers = new TracerClock();
  const offs: (() => void)[] = [];
  let dark = 0;

  /** How bright an additive glow shows now: fuller by night, held back against the sun. */
  const glowScale = (): number => 0.45 + 0.55 * dark;

  /** What the plate threw back is there: the glint, the ring, the sparks, the light; its shards if that broke it. */
  function thrown(ctx: ClientContext, e: SimEventMap["reflect"], L: MirrorLook): void {
    const bearer = ctx.sim.soldier(e.soldierId);
    if (!seenByEye(ctx, e.soldierId, bearer?.team ?? -1, e.x, e.y, e.z)) return;
    const big = e.what === "projectile";
    const k = big ? BIG : firesPellets(e.source) ? SMALL : 1;
    const g = glowScale();
    // A hair out of the glass, on the side it left by.
    const x = e.x + e.nx * 0.03;
    const y = e.y + e.ny * 0.03;
    const size = L.size * k;
    // The star, laid along the way it leaves; its white heart; the bloom round it; the ring racing out.
    ctx.lit.spawn({ x, y, z: e.z, life: L.time, size, color: L.color, alpha: 0.9, kind: LIT_KIND.Flare, angle: e.out, stretch: 0.55, fadeIn: 1e-4, fadeOut: L.time * 0.6 });
    ctx.lit.spawn({ x, y, z: e.z, life: L.time * 0.8, size: size * 0.2, color: L.core, alpha: WHITE, kind: LIT_KIND.Core, fadeIn: 1e-4, fadeOut: L.time * 0.5, angle: rng.next() });
    ctx.glow.spawn({ x, y, z: e.z, life: L.time * 1.2, size: size * 1.5, color: scaled(L.color, 0.3 * g), kind: GLOW_KIND.Star, angle: e.out, stretch: 0.5, fadeIn: 1e-4, fadeOut: L.time * 0.8 });
    ctx.glow.spawn({ x, y, z: e.z, life: L.time * 2.4, size: size * 0.3, sizeEnd: size * 2.2, color: scaled(L.color, 0.45 * g), kind: GLOW_KIND.Ring, fadeIn: 1e-4, fadeOut: L.time * 1.8 });
    // Sparks down the way it leaves, white-hot cooling to the mirror's colour.
    const n = Math.round(L.sparks * (big ? 2.6 : k));
    for (let i = 0; i < n; i++) {
      const a = e.out + rng.range(-0.5, 0.5);
      const v = rng.range(4, 11) * (big ? 1.3 : 1);
      ctx.glow.spawn({
        x,
        y,
        z: e.z,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        vz: rng.range(-0.5, 2.4),
        life: rng.range(0.12, 0.4),
        size: rng.range(0.012, 0.024),
        color: mixed(L.color, L.core, rng.next()),
        kind: GLOW_KIND.Spark,
        stretch: 0.055,
        drag: 2.2,
        gravity: 6,
        walls: true,
      });
    }
    lights.add({ x: x + e.nx * 0.15, y: y + e.ny * 0.15, z: e.z, color: L.light, radius: L.reach * (big ? 1.5 : 1), shadows: false, priority: PRIORITY.muzzle, life: L.time * 1.6, hold: 0.3 });
    if (big) shocks.ring(e.x, e.y, 2.4, 0.16, 0.3);
    if (e.broke) burst(ctx, e, L);
  }

  /** The mirror gives: its shards thrown out behind and to the sides and falling, glittering; a flash of its light. */
  function burst(ctx: ClientContext, e: SimEventMap["reflect"], L: MirrorLook): void {
    const shard = lookOf(e.item)?.shield?.shards ?? L.color;
    const back = Math.atan2(e.ny, e.nx) + Math.PI;
    for (let i = 0; i < SHARDS; i++) {
      const a = back + rng.range(-1.5, 1.5);
      const v = rng.range(1, 4.5);
      ctx.lit.spawn({
        x: e.x,
        y: e.y,
        z: rng.range(0.4, 1.7),
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        vz: rng.range(0, 2.6),
        life: rng.range(3, 6),
        size: rng.range(0.02, 0.055),
        color: scaled(shard, rng.range(0.8, 1.3)),
        gravity: 9.8,
        kind: LIT_KIND.Slab,
        stretch: rng.range(0, 1.2),
        walls: true,
        restitution: 0.25,
        friction: 0.5,
        slide: 9,
        angle: rng.range(0, Math.PI * 2),
        spin: rng.range(-15, 15),
        fadeIn: 1e-4,
        fadeOut: 1,
      });
    }
    for (let i = 0; i < 16; i++) {
      const a = rng.range(0, Math.PI * 2);
      const v = rng.range(2, 5);
      ctx.glow.spawn({ x: e.x, y: e.y, z: rng.range(0.5, 1.5), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0, 2.2), life: rng.range(0.25, 0.5), size: 0.014, color: mixed(L.color, L.core, rng.next()), kind: GLOW_KIND.Spark, stretch: 0.035, gravity: 6, walls: true });
    }
    ctx.glow.spawn({ x: e.x, y: e.y, z: e.z, life: L.time * 2, size: L.size * 2.6, color: scaled(L.color, 0.6 * glowScale()), kind: GLOW_KIND.Glow, fadeIn: 1e-4, fadeOut: L.time * 1.6 });
    lights.add({ x: e.x, y: e.y, z: e.z, color: L.light, radius: L.reach * 1.6, shadows: false, priority: PRIORITY.flash, life: L.time * 2.5, hold: 0.3 });
  }

  function clear(): void {
    lights.clear();
    shocks.clear();
    tracers.clear();
  }

  return {
    name: "mirrors",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        tracers.follow(ev),
        ev.on("reflect", (e) => {
          const L = lookOf(e.item)?.nature?.mirror;
          if (!L) return;
          // A round is there when its tracer is (this leg's: the way it has flown); what flies is there now.
          if (e.what === "round") tracers.when(`m${e.soldierId}`, e.attackerId, e.source, e.x, e.y, () => thrown(ctx, e, L));
          else thrown(ctx, e, L);
        }),
        ev.on("reset", clear),
      );
    },
    update(ctx: ClientContext, frame: FrameInfo) {
      dark = darkness(ctx.settings.timeOfDay);
      lights.update(frame.dt);
      shocks.update(frame.dt);
      tracers.advance(frame.dt, frame.time);
    },
    draw(_ctx: ClientContext, _frame: FrameInfo, out: DrawLists) {
      lights.draw(out.lights);
      shocks.draw(out.shocks);
    },
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      clear();
    },
  };
}
