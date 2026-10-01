/**
 * Fire everywhere drawn as volumes (the fire-look track; client/fire-volume.ts, render/glsl/entity-fire.ts): a body
 * on fire wears one, trailing behind it as it runs and hidden with it from an enemy's eye; a burning wreck one over
 * its hull, dying down; a vehicle going up a big ball of fire; embers spiral up (Particles' swirl and air).
 */
import { describe, expect, test } from "bun:test";
import { FIRE_MODE } from "../src/client/fire-volume";
import { FrameBuilder } from "../src/client/frame-builder";
import { GLOW_KIND, Particles } from "../src/client/particles";
import { createPost } from "../src/client/post";
import { statusFxSystem } from "../src/client/systems/status-fx";
import { vehicleFxSystem } from "../src/client/systems/vehicle-fx";
import type { FrameView } from "../src/render/frame";
import { applyDamage } from "../src/sim/damage/damage";
import { applyStatus } from "../src/sim/damage/status";
import { harness } from "./effects-fixtures";
import { setRules } from "./sim-fixtures";

const firesOf = (view: FrameView) => view.entities.filter((e) => e.shader === "fire");

describe("a body on fire", () => {
  function burning() {
    const h = harness();
    const sys = statusFxSystem();
    sys.attach?.(h.ctx);
    const builder = new FrameBuilder(createPost());
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    applyStatus(h.ctx.sim, me, "burning", 1, { by: -1, source: "fire" });
    const build = (): FrameView => {
      sys.update?.(h.ctx, h.frame(1 / 60));
      return builder.build(h.ctx, h.frame(1 / 60), [sys]);
    };
    return { h, me, build };
  }

  test("wears one volume of flame round it, over its head, leaning back the way it runs", () => {
    const { h, me, build } = burning();
    me.vx = 0;
    me.vy = 0;
    const still = firesOf(build());
    expect(still).toHaveLength(1);
    const f = still[0]!;
    expect(f.params[4]).toBe(FIRE_MODE.Body);
    expect(f.params[0]).toBeCloseTo(me.x, 6);
    // The volume reaches over the head (the body's top is its uExtra[5].x).
    expect(f.z).toBeGreaterThan(f.extra![20]! + 0.3);
    me.vx = 4;
    setRules(h.ctx.sim, { windX: 0, windY: 0 });
    const running = firesOf(build())[0]!;
    // Leaning back, against its run (uP[3].x).
    expect(running.params[12]).toBeLessThan(-0.3);
  });

  test("an enemy burning out of the eye's sight: its light spills, its flames are not drawn", () => {
    const h = harness({ fog: true });
    const sys = statusFxSystem();
    sys.attach?.(h.ctx);
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    const them = h.ctx.sim.state.soldiers.find((s) => s.isBot)!;
    me.x = 20.5;
    me.y = 12.5;
    them.x = 30.5;
    them.y = 4.5;
    h.tick();
    expect(h.ctx.visibility.canSee(them.x, them.y)).toBe(false);
    applyStatus(h.ctx.sim, them, "burning", 1, { by: -1, source: "fire" });
    sys.update?.(h.ctx, h.frame(1 / 60));
    const view = new FrameBuilder(createPost()).build(h.ctx, h.frame(1 / 60), [sys]);
    expect(firesOf(view)).toHaveLength(0);
    expect(view.lights.some((l) => Math.hypot(l.x - them.x, l.y - them.y) < 0.5)).toBe(true);
  });
});

describe("a vehicle going up and its wreck", () => {
  test("a big ball of fire, then rolling flames over the wreck that die down with it", () => {
    const h = harness({ players: false });
    const sys = vehicleFxSystem();
    sys.attach?.(h.ctx);
    const builder = new FrameBuilder(createPost());
    const sim = h.ctx.sim;
    const v = sim.spawnVehicle("pickup", 20, 10, 0.3)!;
    const step = (seconds: number) => {
      for (let i = 0; i < Math.round(seconds * 64); i++) {
        sim.step(new Map());
        sys.update?.(h.ctx, h.frame(1 / 64));
      }
    };
    const build = () => builder.build(h.ctx, h.frame(1 / 64), [sys]);
    // Blown up (a blow of more than its hit points straight onto its hull, as the debug's `hurt`).
    applyDamage(sim, v.id, { attackerId: -1, source: "world", damage: 1e5, angle: 0, x: v.x, y: v.y, z: 1, type: "crush", penetration: 1, byId: -1, fromAbove: false });
    step(0.1);
    const first = firesOf(build());
    expect(first.some((e) => e.params[4] === FIRE_MODE.Ball)).toBe(true);
    step(2);
    const flames = firesOf(build()).filter((e) => e.params[4] === FIRE_MODE.Box);
    expect(flames).toHaveLength(1);
    expect(flames[0]!.params[14]).toBeCloseTo(0.3, 6);
  });
});

describe("embers", () => {
  test("ride the air and whirl: their path curls round and drifts downwind", () => {
    const p = new Particles(10);
    p.spawn({ x: 0, y: 0, z: 1, vx: 2, vy: 0, vz: 0, life: 5, size: 0.02, color: [1, 1, 1], kind: GLOW_KIND.Spark, drag: 0.5, airX: 0.8, airY: 0, swirl: 5 });
    let minY = 0;
    let maxY = 0;
    for (let i = 0; i < 120; i++) {
      p.update(1 / 60);
      const q = p.peek(0)!;
      minY = Math.min(minY, q.y);
      maxY = Math.max(maxY, q.y);
    }
    const q = p.peek(0)!;
    // It curled (its velocity through the air turned: it went sideways both ways) and drifted on with the air.
    expect(maxY - minY).toBeGreaterThan(0.1);
    expect(q.x).toBeGreaterThan(1.2);
    expect(q.vx).toBeGreaterThan(0.3);
    // A plain particle still just slows to rest.
    const plain = new Particles(1);
    plain.spawn({ x: 0, y: 0, vx: 1, life: 5, size: 0.02, color: [1, 1, 1], drag: 2 });
    for (let i = 0; i < 200; i++) plain.update(1 / 60);
    expect(Math.abs(plain.peek(0)!.vx)).toBeLessThan(0.01);
    expect(plain.peek(0)!.y).toBe(0);
  });
});
