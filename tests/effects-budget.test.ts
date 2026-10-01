/**
 * Budgets, the fog of war and smoke size (effects track): particles thin out
 * by tier as the pools fill, flash lights are capped (explosions win), a 3 v 3
 * firefight with two HEs stays within every budget and still draws the
 * blasts; enemies' effects the eye cannot see are hidden but explosion light
 * is not; smoke clouds are exactly as big as smokeExtent() says.
 */
import { describe, expect, test } from "bun:test";
import { DECAL_KIND } from "../src/render/decals";
import { GLOW_KIND, LIT_KIND } from "../src/client/particles";
import { smokePuffs, smokeReach, SMOKE_PUFFS } from "../src/client/systems/effects-clouds";
import { budgeted, MAX_FX_LIGHTS, MAX_FX_SHOCKS, PRIORITY, TIER, TimedLights, TimedShocks } from "../src/client/systems/effects-core";
import type { ShockView } from "../src/render/frame";
import { LightList } from "../src/client/frame-builder";
import { MAX_LIGHTS, MAX_SHOCKS } from "../src/render/frame-uniforms";
import { smokeExtent } from "../src/sim/smoke";
import type { SmokeCloud } from "../src/sim/state";
import { harness, kinds } from "./effects-fixtures";
import { setRules } from "./sim-fixtures";

describe("budgets", () => {
  test("as a pool fills, cosmetic bits thin first, then ordinary ones; vital ones last", () => {
    const pool = (fill: number) => ({ count: fill * 1000, limit: 1000 });
    expect(budgeted(pool(0.3), 10, TIER.Cosmetic)).toBe(10);
    expect(budgeted(pool(0.6), 10, TIER.Cosmetic)).toBeLessThan(10);
    expect(budgeted(pool(0.6), 10, TIER.Normal)).toBe(10);
    expect(budgeted(pool(0.8), 10, TIER.Cosmetic)).toBe(0);
    expect(budgeted(pool(0.8), 10, TIER.Normal)).toBeLessThan(10);
    expect(budgeted(pool(0.8), 10, TIER.Vital)).toBe(10);
    expect(budgeted(pool(0.95), 10, TIER.Normal)).toBe(0);
    expect(budgeted(pool(0.95), 10, TIER.Vital)).toBeGreaterThan(0);
    expect(budgeted(pool(1), 10, TIER.Vital)).toBe(0);
  });

  test("flash lights are capped; an explosion displaces a muzzle flash, never the reverse", () => {
    const lights = new TimedLights();
    for (let i = 0; i < 20; i++) lights.add({ x: i, y: 0, z: 1.1, color: [3, 2, 1], radius: 6, shadows: true, priority: PRIORITY.muzzle, life: 0.06 });
    expect(lights.count).toBe(MAX_FX_LIGHTS);
    lights.add({ x: 50, y: 0, z: 1.3, color: [10, 4, 1], radius: 14, shadows: true, priority: PRIORITY.explosion, life: 0.4 });
    const out = new LightList();
    lights.draw(out);
    expect(out.requests.some((l) => l.x === 50)).toBe(true);
    for (let i = 0; i < 20; i++) lights.add({ x: 100 + i, y: 0, z: 1.1, color: [3, 2, 1], radius: 6, shadows: true, priority: PRIORITY.muzzle, life: 0.06 });
    const again = new LightList();
    lights.draw(again);
    expect(again.requests.some((l) => l.x === 50)).toBe(true);
  });

  test("a 3 v 3 firefight with two HEs stays within every budget and still draws the blasts", () => {
    const h = harness({ players: false, glow: 1500, lit: 900 });
    const sim = h.ctx.sim;
    setRules(sim, { botsAi: true });
    for (let i = 0; i < 3; i++) {
      sim.addSoldier({ name: `a${i}`, team: 0, isBot: true, primary: i === 1 ? "scattergun" : "carbine" });
      sim.addSoldier({ name: `b${i}`, team: 1, isBot: true, primary: i === 1 ? "scattergun" : "carbine" });
    }
    let flamesAfterBlast = 0;
    let fireballs = 0;
    let maxFxLights = 0;
    for (let tick = 0; tick < 64 * 24; tick++) {
      h.step();
      if (tick === 64 * 8 || tick === 64 * 12) {
        const alive = sim.state.soldiers.filter((s) => s.alive);
        const x = alive.reduce((m, s) => m + s.x, 0) / Math.max(1, alive.length);
        const y = alive.reduce((m, s) => m + s.y, 0) / Math.max(1, alive.length);
        const before = kinds(h.ctx.glow).get(GLOW_KIND.Flame) ?? 0;
        h.emit("explode", { grenadeId: 1000 + tick, ownerId: alive[0]?.id ?? 0, x, y, z: 0, radius: 4.5 });
        flamesAfterBlast += (kinds(h.ctx.glow).get(GLOW_KIND.Flame) ?? 0) - before;
        // Its ball of fire: a volume (client/systems/fireballs.ts).
        fireballs += h.build().entities.filter((e) => e.shader === "fire").length;
      }
      if (tick % 4 === 0) {
        const view = h.build();
        expect(view.lights.length).toBeLessThanOrEqual(MAX_LIGHTS);
        expect(view.shocks.length).toBeLessThanOrEqual(MAX_SHOCKS);
        maxFxLights = Math.max(maxFxLights, view.lights.filter((l) => l.shadowRow >= 0).length);
        for (let i = 0; i < view.glow.count * 12; i++) if (!Number.isFinite(view.glow.data[i]!)) throw new Error("NaN in the glow batch");
        for (let i = 0; i < view.lit.count * 12; i++) if (!Number.isFinite(view.lit.data[i]!)) throw new Error("NaN in the lit batch");
      }
      expect(h.ctx.glow.count).toBeLessThanOrEqual(h.ctx.glow.capacity);
      expect(h.ctx.lit.count).toBeLessThanOrEqual(h.ctx.lit.capacity);
    }
    expect(flamesAfterBlast).toBeGreaterThanOrEqual(2);
    expect(fireballs).toBeGreaterThanOrEqual(2);
    expect(maxFxLights).toBeLessThanOrEqual(MAX_FX_LIGHTS);
    expect(MAX_FX_SHOCKS).toBeLessThanOrEqual(MAX_SHOCKS);
    // There was a fight.
    const shots = sim.state.soldiers.reduce((n, s) => n + s.shotCount, 0);
    expect(shots).toBeGreaterThan(20);
  });
});

describe("the fog of war", () => {
  /** The local player in the open, an enemy shut inside the test yard's walled room. */
  function hiddenEnemy() {
    const h = harness({ fog: true });
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    const them = h.ctx.sim.state.soldiers.find((s) => s.isBot)!;
    me.x = 20.5;
    me.y = 12.5;
    them.x = 30.5;
    them.y = 4.5;
    h.tick();
    expect(h.ctx.visibility.canSee(them.x, them.y)).toBe(false);
    return { h, me, them };
  }

  test("an enemy the eye cannot see fires unseen: no flash, no light, no smoke, no brass", () => {
    const { h, them } = hiddenEnemy();
    const glow = h.ctx.glow.count;
    const lit = h.ctx.lit.count;
    h.emit("shot", { soldierId: them.id, weapon: "carbine", x: them.x + 0.5, y: them.y, z: 1.2, angle: 0, burst: 0, mag: 20 });
    expect(h.ctx.glow.count).toBe(glow);
    expect(h.ctx.lit.count).toBe(lit);
    expect(h.build().lights.filter((l) => l.shadowRow >= 0 && l.z > 1 && l.z < 1.3)).toHaveLength(0);
  });

  test("the local player's own shot is always drawn", () => {
    const { h, me } = hiddenEnemy();
    h.emit("shot", { soldierId: me.id, weapon: "carbine", x: me.x + 0.5, y: me.y, z: 1.2, angle: 0, burst: 0, mag: 20 });
    expect(kinds(h.ctx.glow).get(GLOW_KIND.Star)).toBe(1);
  });

  test("a hidden enemy's tracer comes out of the fog where its path can be seen, or not at all", () => {
    const { h, them } = hiddenEnemy();
    // From behind the tall block west of the player (unseen) out into the open yard.
    const vis = h.ctx.visibility;
    const [x0, y0, x1, y1] = [9.5, 2.5, 9.5, 12];
    expect(vis.canSee(x0, y0)).toBe(false);
    expect(vis.canSee(x1, y1)).toBe(true);
    h.emit("bullet", { soldierId: them.id, weapon: "carbine", x0, y0, x1, y1, z: 1.2, tracer: true, end: "range" });
    expect(kinds(h.ctx.glow).get(GLOW_KIND.Tracer)).toBe(1);
    h.ctx.glow.update(1e-4);
    const b = h.ctx.glow.batch();
    const start = b.data[1]!; // the head starts where the path comes into sight
    expect(start).toBeGreaterThan(y0 + 1);
    expect(vis.canSee(x0, start)).toBe(true);
    // A path that never leaves the walled room is not drawn.
    h.emit("bullet", { soldierId: them.id, weapon: "carbine", x0: 29, y0: 4.5, x1: 32, y1: 4.5, z: 1.2, tracer: true, end: "wall" });
    expect(kinds(h.ctx.glow).get(GLOW_KIND.Tracer)).toBe(1);
  });

  test("an enemy's HE out of sight: its light still spills and the screen still shakes, but no fire is drawn", () => {
    const { h, them } = hiddenEnemy();
    h.emit("explode", { grenadeId: 7, ownerId: them.id, x: them.x, y: them.y, z: 0, radius: 4.5 });
    expect(kinds(h.ctx.glow).get(GLOW_KIND.Flame)).toBeUndefined();
    expect(kinds(h.ctx.lit).get(LIT_KIND.Fire)).toBeUndefined();
    const view = h.build();
    expect(view.entities.filter((e) => e.shader === "fire")).toHaveLength(0);
    expect(view.lights.some((l) => l.color[0] > 5 && l.shadowRow >= 0)).toBe(true);
    expect(h.ctx.camera.shakes.length).toBeGreaterThan(0);
  });

  test("a blood pool made out of sight waits until the eye sees the spot", () => {
    const { h, me, them } = hiddenEnemy();
    h.emit("death", { victimId: them.id, victimKind: "soldier", killerId: me.id, source: "carbine", x: them.x, y: them.y, angle: 0, headshot: false });
    let stamped = 0;
    let live = 0;
    for (let t = 0; t < 6; t += 1 / 30) {
      h.tick(1 / 30);
      const view = h.build();
      stamped += view.decals.length;
      live += view.entities.filter((e) => e.shader === "pool").length;
    }
    // Nothing spreads live out of sight, and nothing is stamped yet.
    expect(stamped).toBe(0);
    expect(live).toBe(0);
    // Walk into the room's doorway line of sight: the pool appears, grown.
    me.x = 30.5;
    me.y = 5.5;
    const pools: number[] = [];
    for (let t = 0; t < 1; t += 1 / 30) {
      h.tick(1 / 30);
      for (const s of h.build().decals) if (s.kind === DECAL_KIND.BloodPool) pools.push(s.radius);
    }
    expect(pools).toHaveLength(1);
    expect(pools[0]!).toBeGreaterThan(0.8);
  });
});

describe("smoke clouds are as big as smokeExtent() says", () => {
  const cloud = (age: number): SmokeCloud => ({ id: 3, x: 10, y: 10, age, duration: 16.25, radius: 3.5, carves: [] });

  test("the puffs reach the cloud's radius (no further) at every age, and fade with its density", () => {
    for (let age = 0.25; age < 16.25; age += 0.25) {
      const e = smokeExtent(cloud(age));
      const puffs = smokePuffs(3, age, e);
      expect(puffs).toHaveLength(SMOKE_PUFFS);
      const reach = smokeReach(puffs);
      expect(reach).toBeGreaterThanOrEqual(e.radius * 0.9);
      expect(reach).toBeLessThanOrEqual(e.radius * 1.15 + 0.05);
      for (const p of puffs) expect(p.alpha).toBeCloseTo(puffs[0]!.alpha, 9);
    }
    const full = smokePuffs(3, 5, smokeExtent(cloud(5)))[0]!.alpha;
    const thin = smokePuffs(3, 15.5, smokeExtent(cloud(15.5)))[0]!.alpha;
    expect(thin / full).toBeCloseTo(smokeExtent(cloud(15.5)).density, 6);
    expect(smokePuffs(3, 16.3, smokeExtent(cloud(16.3)))).toHaveLength(0);
  });

  test("the drawn cloud is centred on the sim's cloud and covers its heart", () => {
    const e = smokeExtent(cloud(6));
    const puffs = smokePuffs(3, 6, e);
    const cx = puffs.reduce((m, p) => m + p.dx, 0) / puffs.length;
    const cy = puffs.reduce((m, p) => m + p.dy, 0) / puffs.length;
    expect(Math.hypot(cx, cy)).toBeLessThan(e.radius * 0.2);
    // Every point within half the radius is under several puffs.
    for (let a = 0; a < 6.28; a += 0.5) {
      const x = Math.cos(a) * e.radius * 0.5;
      const y = Math.sin(a) * e.radius * 0.5;
      const over = puffs.filter((p) => Math.hypot(p.dx - x, p.dy - y) < p.size * 0.6).length;
      expect(over).toBeGreaterThanOrEqual(2);
    }
  });
});

describe("no garbage per frame", () => {
  test("what is redrawn every frame reuses its objects: smoke puffs, screen warps, damage arcs", () => {
    const e = smokeExtent({ id: 3, x: 10, y: 10, age: 5, duration: 16.25, radius: 3.5, carves: [] });
    const out: ReturnType<typeof smokePuffs> = [];
    const first = smokePuffs(3, 5, e, out)[0];
    expect(smokePuffs(3, 5.1, e, out)[0]).toBe(first!);
    const shocks = new TimedShocks();
    shocks.ring(1, 1, 8, 0.5, 0.6);
    shocks.haze(1, 1, 2, 1, 3);
    const a: ShockView[] = [];
    shocks.draw(a);
    shocks.update(0.1);
    const b: ShockView[] = [];
    shocks.draw(b);
    expect(b[0]).toBe(a[0]!);
    expect(b[1]).toBe(a[1]!);
    expect(b[0]!.radius).toBeGreaterThan(0.3);
    // Damage arcs: the local player hit twice from one side, drawn on two frames.
    const h = harness();
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    h.emit("hit", { targetId: me.id, targetKind: "soldier", attackerId: 99, source: "carbine", damage: 20, armourDamage: 0, hpLeft: 80, x: me.x, y: me.y, z: 1.2, angle: 0, headshot: false });
    const arc1 = h.build().post.arcs![0];
    h.tick();
    const arc2 = h.build().post.arcs![0];
    expect(arc2).toBe(arc1!);
    expect(arc2!.angle).toBeCloseTo(Math.PI, 6);
  });
});
