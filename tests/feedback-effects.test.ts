/**
 * The feedback round's effects (client): a smoke cloud's puffs shouldered out
 * of the holes carved through it and cut there by the shader (CarvedSmoke),
 * smoke thrown out of a new hole.
 */
import { describe, expect, test } from "bun:test";
import { GLOW_KIND, LIT_KIND, Particles } from "../src/client/particles";
import type { MapDef } from "../src/sim/map-types";
import { carveAside } from "../src/client/systems/effects-carve";
import type { CarveView } from "../src/render/frame";
import { harness, kinds } from "./effects-fixtures";
import { addCloud } from "./world-fixtures";

/** A small yard split by a wall at x = 6 (a wall-height column the blast cannot cross). */
const WALLED: MapDef = {
  id: "walled",
  name: "Walled",
  map: ["HHHHHHHHHHHH", "H.....#....H", "H.....#....H", "H.A...#..B.H", "H.....#....H", "H.....#....H", "HHHHHHHHHHHH"],
};

const tunnel: CarveView = { ax: 10, ay: 5, bx: 16, by: 5, radius: 0.45, fill: 0 };
const blast: CarveView = { ax: 12, ay: 5, bx: 12, by: 5, radius: 3, fill: 0 };

describe("a cloud's puffs and its holes", () => {
  test("a puff in a tunnel is shouldered out sideways, away from its axis; one clear of it stays", () => {
    const out = { x: 0, y: 0 };
    carveAside([tunnel], 13, 5.2, 1.4, out);
    expect(out.x).toBeCloseTo(13, 9);
    expect(out.y).toBeGreaterThan(5.2);
    carveAside([tunnel], 13, 4.8, 1.4, out);
    expect(out.y).toBeLessThan(4.8);
    carveAside([tunnel], 13, 7, 1.4, out);
    expect(out).toEqual({ x: 13, y: 7 });
    // A closed hole moves nothing.
    carveAside([{ ...tunnel, radius: 0 }], 13, 5.2, 1.4, out);
    expect(out).toEqual({ x: 13, y: 5.2 });
  });

  test("a blast's hole shoves its puffs out toward its rim", () => {
    const out = { x: 0, y: 0 };
    carveAside([blast], 13, 5, 1.2, out);
    expect(out.y).toBeCloseTo(5, 9);
    expect(out.x).toBeGreaterThan(14.5);
  });

  test("a bullet's tunnel throws wisps off its walls; a blast's hole a ring of smoke racing out", () => {
    const h = harness();
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    const cloud = addCloud(h.ctx.sim, { x: me.x + 6, y: me.y, age: 5, duration: 15, radius: 3.5 });
    h.emit("smokeCarve", { smokeId: cloud.id, source: "bullet", ax: me.x + 2.5, ay: me.y, bx: me.x + 9.5, by: me.y, radius: 0.45, refill: 1.75 });
    const wisps = kinds(h.ctx.lit).get(LIT_KIND.Smoke) ?? 0;
    expect(wisps).toBeGreaterThan(8);
    h.emit("smokeCarve", { smokeId: cloud.id, source: "blast", ax: me.x + 6, ay: me.y, bx: me.x + 6, by: me.y, radius: 4.5, refill: 3 });
    expect((kinds(h.ctx.lit).get(LIT_KIND.Smoke) ?? 0) - wisps).toBeGreaterThan(12);
  });

  test("the cloud's own puffs are drawn as carved smoke", () => {
    const h = harness();
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    addCloud(h.ctx.sim, { x: me.x + 5, y: me.y, age: 5, duration: 15, radius: 3.5 });
    const view = h.build();
    let carved = 0;
    for (let i = 0; i < view.lit.count; i++) if (Math.floor(view.lit.data[i * 12 + 11]! + 0.001) === LIT_KIND.CarvedSmoke) carved++;
    expect(carved).toBeGreaterThanOrEqual(20);
  });
});

describe("an HE blast shoves the particles round it", () => {
  test("Particles.push adds the velocity it is given, wakes a resting particle and never moves tracers", () => {
    const p = new Particles(8);
    p.setWorld({ heightAt: () => 0 });
    p.spawn({ x: 1, y: 0, z: 0.01, life: 9, size: 0.02, color: [1, 1, 1], kind: LIT_KIND.Casing, walls: true, gravity: 9.8, angle: 0 });
    for (let i = 0; i < 60; i++) p.update(1 / 60);
    expect(p.peek(0)!.resting).toBe(true);
    p.spawnTracer({ x0: 0, y0: 0, z0: 1, x1: 3, y1: 0, speed: 80, tail: 1, width: 0.02, color: [1, 1, 1] });
    const moved = p.push(0, 0, 6, () => ({ vx: 4, vy: 1, vz: 2 }));
    expect(moved).toBe(1);
    const c = p.peek(0)!;
    expect(c.resting).toBe(false);
    expect([c.vx, c.vy, c.vz]).toEqual([4, 1, 2]);
    p.update(0.1);
    expect(p.peek(0)!.x).toBeGreaterThan(1.2);
  });

  test("brass on the floor near a blast skitters away from it; brass behind a wall and bullet holes stay", () => {
    const h = harness();
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    const map = h.ctx.sim.map;
    // Open floor 1.5 m east of the blast.
    const bx = me.x + 3;
    const by = me.y;
    h.ctx.lit.spawn({ x: bx + 1.5, y: by, z: map.groundAt(bx + 1.5, by), life: 20, size: 0.02, color: [1, 1, 1], kind: LIT_KIND.Casing, walls: true, angle: 0 });
    h.ctx.lit.spawn({ x: bx - 1.5, y: by, z: 1, vx: 0, life: 20, size: 0.05, color: [1, 1, 1], kind: LIT_KIND.WallMark });
    h.ctx.lit.spawn({ x: bx + 30, y: by, z: 0, life: 20, size: 0.02, color: [1, 1, 1], kind: LIT_KIND.Casing, walls: true, angle: 0 });
    h.emit("explode", { grenadeId: 1, ownerId: me.id, x: bx, y: by, z: map.groundAt(bx, by), radius: 4.5 });
    const casing = h.ctx.lit.peek(0)!;
    expect(casing.vx).toBeGreaterThan(3);
    expect(Math.abs(casing.vy)).toBeLessThan(1e-6);
    expect(casing.vz).toBeGreaterThan(1);
    const mark = h.ctx.lit.peek(1)!;
    expect([mark.vx, mark.vy, mark.vz]).toEqual([0, 0, 0]);
    const far = h.ctx.lit.peek(2)!;
    expect([far.vx, far.vy, far.vz]).toEqual([0, 0, 0]);
  });

  test("a wall between the blast and the brass shields it", () => {
    const h = harness({ map: WALLED });
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    h.ctx.lit.spawn({ x: 7.5, y: 3.5, z: 0, life: 20, size: 0.02, color: [1, 1, 1], kind: LIT_KIND.Casing, walls: true, angle: 0 });
    h.ctx.lit.spawn({ x: 4.5, y: 3.5, z: 0, life: 20, size: 0.02, color: [1, 1, 1], kind: LIT_KIND.Casing, walls: true, angle: 0 });
    h.emit("explode", { grenadeId: 1, ownerId: me.id, x: 5.5, y: 3.5, z: 0, radius: 4.5 });
    expect(h.ctx.lit.peek(0)!.vx).toBe(0);
    expect(h.ctx.lit.peek(1)!.vx).toBeLessThan(-3);
  });
});

describe("a flash that worked", () => {
  test("a flashed enemy gets a glint at its eyes; the local player, a faint flash and the unseen get none", () => {
    const h = harness();
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    const them = h.ctx.sim.state.soldiers.find((s) => s.id !== me.id)!;
    const glow = () => h.ctx.glow.count;
    h.emit("blind", { soldierId: me.id, amount: 0.9, fromX: me.x + 2, fromY: me.y });
    expect(glow()).toBe(0);
    h.emit("blind", { soldierId: them.id, amount: 0.1, fromX: them.x + 2, fromY: them.y });
    expect(glow()).toBe(0);
    h.emit("blind", { soldierId: them.id, amount: 0.9, fromX: them.x + 2, fromY: them.y });
    const n = glow();
    expect(n).toBeGreaterThan(3);
    const k = kinds(h.ctx.glow);
    expect(k.get(GLOW_KIND.Glow)).toBe(1);
    expect(k.get(GLOW_KIND.Ring)).toBe(1);
  });
});
