/**
 * What a drone stirs and sheds (docs/tracks/drone.md; the airframe is client/renderers/drone.ts):
 *
 * - **rotor wash**: low over the ground (taking off, landing, down on a table's pad), its downwash kicks up the dust
 *   under it and throws it out in a ring, thicker the lower it is; in rain, spray flung off its rotors' tips at any
 *   height, and a ring of splashes under it when it is low;
 * - **hit**: a round cracking into it — sparks and black chips of its shell;
 * - **falling** (shot down, flat, its link lost): trailing dark smoke and the odd spark, its motors dying;
 * - **the crash**: a flash and a spray of sparks where it breaks, a puff of dark smoke, its bits flung out; the wreck
 *   smokes thinly, now and then a spark, while it lies there.
 */
import type { RGB } from "../../core/math";
import { Rng } from "../../core/rng";
import { DRONES } from "../../sim/content";
import { DRONE, flying } from "../../sim/drone/drone";
import type { DroneEntity } from "../../sim/drone/types";
import { GLOW_KIND, LIT_KIND } from "../particles";
import type { ClientContext, ClientSystem, FrameInfo } from "../system";
import { scale, SPARK } from "./effects-palette";
import type { Known } from "../../sim/known";

/** How low (m over the ground) the downwash reaches the ground, and how much dust it raises a second at its lowest. */
export const WASH = { reach: 5.5, dust: 26 } as const;
/** Spray off the rotors in rain (drops a second at full rain); smoke a second falling; a wreck's wisps a second. */
const RATES = { spray: 36, fall: 22, wreck: 3 } as const;
const DUST: RGB = [0.62, 0.52, 0.38];
const SMOKE: RGB = [0.1, 0.095, 0.09];
const WATER: RGB = [0.55, 0.6, 0.66];
const SHELL: RGB = [0.06, 0.062, 0.068];

export function droneEffectsSystem(): ClientSystem {
  const rng = new Rng(0x0d20e5);
  /** Fractions of a particle owed per drone and effect (the rates are per second, the frames short). */
  const owed = new Map<number, number>();
  const offs: (() => void)[] = [];

  /** Whole particles due this frame at `rate` a second for drone `id` and effect `k`. */
  const due = (id: number, k: number, rate: number, dt: number): number => {
    const key = id * 4 + k;
    const n = (owed.get(key) ?? 0) + rate * dt;
    const whole = Math.floor(n);
    owed.set(key, n - whole);
    return whole;
  };

  /** What a restart, or a new round, takes (client/round-clean.ts): what is owed. */
  const clear = (): void => {
    owed.clear();
  };
  return {
    name: "effects-drone",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("hit", (e) => {
          if (e.targetKind !== "drone") return;
          sparks(ctx, rng, e.x, e.y, e.z, e.angle, 7);
          chips(ctx, rng, e.x, e.y, e.z, e.angle, 4);
        }),
        ev.on("drone", (e) => {
          if (e.what === "crash") crash(ctx, rng, e.x, e.y, e.z);
          if (e.what === "down") sparks(ctx, rng, e.x, e.y, e.z, rng.range(0, Math.PI * 2), 12);
        }),
        ev.on("entityEnd", (e) => {
          if (e.kind === DRONE.id) for (let k = 0; k < 4; k++) owed.delete(e.entityId * 4 + k);
        }),
        ev.on("reset", clear),
      );
    },
    update(ctx: ClientContext, frame: FrameInfo) {
      const dt = frame.dt;
      if (dt <= 0) return;
      const rain = ctx.weather.mix.rain;
      for (const e of ctx.sim.world.all(DRONE)) {
        const ground = ctx.sim.map.groundAt(e.x, e.y);
        const h = e.z - ground;
        if (flying(e.mode)) {
          const def = DRONES.get(e.def);
          const power = e.mode === "launch" ? Math.min(1, e.timer / def.spinUp) : 1;
          if (h < WASH.reach) wash(ctx, rng, e, ground, h, power, due(e.id, 0, WASH.dust * power * (1 - h / WASH.reach) ** 1.5, dt), rain);
          if (rain > 0.05) spray(ctx, rng, e, due(e.id, 1, RATES.spray * rain * power, dt));
        } else if (e.mode === "fall") {
          fallSmoke(ctx, rng, e, due(e.id, 2, RATES.fall, dt));
        } else if (e.mode === "wreck" && e.timer < 12) {
          wreckWisp(ctx, rng, e, due(e.id, 3, RATES.wreck * (1 - e.timer / 12), dt));
        }
      }
    },
    clearRound: clear,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
    },
  };
}

/** Dust kicked up under it and thrown out in a ring (in rain, splashes instead of dust). */
function wash(ctx: ClientContext, rng: Rng, e: Known<DroneEntity>, ground: number, h: number, power: number, n: number, rain: number): void {
  const push = (1 - h / WASH.reach) * power;
  for (let i = 0; i < n; i++) {
    const a = rng.range(0, Math.PI * 2);
    const r = rng.range(0.15, 0.6);
    const v = rng.range(1.2, 3.2) * push;
    const wet = rain > 0.3;
    ctx.lit.spawn({
      x: e.x + Math.cos(a) * r,
      y: e.y + Math.sin(a) * r,
      z: ground + 0.05,
      vx: Math.cos(a) * v + e.vx * 0.3,
      vy: Math.sin(a) * v + e.vy * 0.3,
      vz: rng.range(0.05, 0.5),
      life: rng.range(0.7, 1.5),
      size: rng.range(0.08, 0.16),
      sizeEnd: rng.range(0.45, 0.8),
      color: wet ? WATER : scale(DUST, rng.range(0.85, 1.1)),
      alpha: (wet ? 0.18 : 0.3) * push,
      drag: 1.8,
      kind: LIT_KIND.Dust,
      walls: true,
      restitution: 0,
      fadeIn: 0.08,
    });
  }
}

/** Spray flung off the rotors' tips in rain. */
function spray(ctx: ClientContext, rng: Rng, e: Known<DroneEntity>, n: number): void {
  for (let i = 0; i < n; i++) {
    const a = rng.range(0, Math.PI * 2);
    const r = rng.range(0.3, 0.45);
    const v = rng.range(2, 4.5);
    ctx.lit.spawn({ x: e.x + Math.cos(a) * r, y: e.y + Math.sin(a) * r, z: e.z + 0.02, vx: Math.cos(a) * v + e.vx, vy: Math.sin(a) * v + e.vy, vz: rng.range(-1.5, 0.3), life: rng.range(0.3, 0.6), size: rng.range(0.012, 0.02), color: WATER, alpha: 0.5, gravity: 9.8, drag: 0.8, kind: LIT_KIND.Droplet, fadeIn: 0.01 });
  }
}

/** Dark smoke trailing it as it falls, and the odd spark. */
function fallSmoke(ctx: ClientContext, rng: Rng, e: Known<DroneEntity>, n: number): void {
  for (let i = 0; i < n; i++) {
    ctx.lit.spawn({ x: e.x + rng.range(-0.1, 0.1), y: e.y + rng.range(-0.1, 0.1), z: e.z, vx: rng.range(-0.3, 0.3), vy: rng.range(-0.3, 0.3), vz: rng.range(0.2, 0.8), life: rng.range(1.2, 2.2), size: rng.range(0.1, 0.18), sizeEnd: rng.range(0.6, 1.0), color: scale(SMOKE, rng.range(0.8, 1.3)), alpha: rng.range(0.55, 0.75), drag: 1.2, kind: LIT_KIND.Smoke, fadeIn: 0.05, fadeOut: 1 });
    if (rng.chance(0.3)) ctx.glow.spawn({ x: e.x, y: e.y, z: e.z, vx: rng.range(-2, 2), vy: rng.range(-2, 2), vz: rng.range(-1, 2), life: rng.range(0.15, 0.35), size: 0.02, color: scale(SPARK, rng.range(0.8, 1.3)), kind: GLOW_KIND.Spark, stretch: 0.04, gravity: 7 });
  }
}

/** A thin wisp off the wreck, now and then a spark. */
function wreckWisp(ctx: ClientContext, rng: Rng, e: Known<DroneEntity>, n: number): void {
  for (let i = 0; i < n; i++) {
    ctx.lit.spawn({ x: e.x + rng.range(-0.15, 0.15), y: e.y + rng.range(-0.15, 0.15), z: e.z + 0.05, vx: rng.range(-0.1, 0.1), vy: rng.range(-0.1, 0.1), vz: rng.range(0.3, 0.7), life: rng.range(2, 3.2), size: rng.range(0.08, 0.14), sizeEnd: rng.range(0.5, 0.9), color: scale(SMOKE, rng.range(0.9, 1.4)), alpha: rng.range(0.3, 0.45), drag: 0.8, kind: LIT_KIND.Smoke, fadeIn: 0.2, fadeOut: 1.4 });
    if (rng.chance(0.25)) sparks(ctx, rng, e.x, e.y, e.z + 0.05, rng.range(0, Math.PI * 2), 2);
  }
}

/** Sparks off it, along `angle` and all round. */
function sparks(ctx: ClientContext, rng: Rng, x: number, y: number, z: number, angle: number, n: number): void {
  for (let i = 0; i < n; i++) {
    const a = angle + rng.range(-1.4, 1.4);
    const v = rng.range(1.5, 6);
    ctx.glow.spawn({ x, y, z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(-1, 3), life: rng.range(0.15, 0.4), size: rng.range(0.015, 0.026), color: scale(SPARK, rng.range(0.7, 1.4)), kind: GLOW_KIND.Spark, stretch: 0.045, drag: 1.5, gravity: 8, walls: true });
  }
}

/** Black chips of its shell, flung along the blow. */
function chips(ctx: ClientContext, rng: Rng, x: number, y: number, z: number, angle: number, n: number): void {
  for (let i = 0; i < n; i++) {
    const a = angle + rng.range(-0.8, 0.8);
    const v = rng.range(1.5, 4);
    ctx.lit.spawn({ x, y, z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0.5, 2.5), life: rng.range(2.5, 4), size: rng.range(0.012, 0.022), color: SHELL, gravity: 9, drag: 0.6, kind: LIT_KIND.Slab, stretch: rng.range(1.2, 2), walls: true, restitution: 0.2, slide: 10, angle: rng.range(0, Math.PI * 2), spin: rng.range(-14, 14), fadeIn: 1e-4, fadeOut: 0.8 });
  }
}

/** Where it breaks on the ground: a flash, a spray of sparks, a puff of dark smoke, its bits flung out. */
function crash(ctx: ClientContext, rng: Rng, x: number, y: number, z: number): void {
  ctx.glow.spawn({ x, y, z: z + 0.1, life: 0.12, size: 0.28, sizeEnd: 0.7, color: [4, 2.6, 1.2], kind: GLOW_KIND.Glow, fadeIn: 0.005, fadeOut: 0.1 });
  sparks(ctx, rng, x, y, z + 0.05, 0, 10);
  sparks(ctx, rng, x, y, z + 0.05, Math.PI, 10);
  for (let i = 0; i < 6; i++) {
    const a = rng.range(0, Math.PI * 2);
    ctx.lit.spawn({ x: x + Math.cos(a) * 0.1, y: y + Math.sin(a) * 0.1, z: z + 0.1, vx: Math.cos(a) * rng.range(0.4, 1.2), vy: Math.sin(a) * rng.range(0.4, 1.2), vz: rng.range(0.4, 1.4), life: rng.range(1.6, 2.8), size: rng.range(0.18, 0.3), sizeEnd: rng.range(0.9, 1.4), color: scale(SMOKE, rng.range(0.8, 1.2)), alpha: rng.range(0.6, 0.8), drag: 1.5, kind: LIT_KIND.Smoke, fadeIn: 0.04, fadeOut: 1.2 });
  }
  chips(ctx, rng, x, y, z + 0.1, rng.range(0, Math.PI * 2), 8);
  // A prop's blade, flung off.
  for (let i = 0; i < 2; i++) {
    const a = rng.range(0, Math.PI * 2);
    ctx.lit.spawn({ x, y, z: z + 0.1, vx: Math.cos(a) * rng.range(2, 4), vy: Math.sin(a) * rng.range(2, 4), vz: rng.range(1, 3), life: 4, size: 0.02, color: SHELL, gravity: 9, drag: 0.4, kind: LIT_KIND.Slab, stretch: 6, walls: true, restitution: 0.25, slide: 8, angle: rng.range(0, Math.PI * 2), spin: rng.range(-20, 20), fadeIn: 1e-4, fadeOut: 1 });
  }
}
