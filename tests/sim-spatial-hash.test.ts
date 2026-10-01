/**
 * The spatial hash (foundation §3.3, P1.2) against brute force: random
 * things, reaches and layers, on and off the map, moved up to HASH_PAD
 * between syncs; `near` and `along` must return exactly what a scan of
 * everything returns, and `verify()` must find the buckets sound.
 */
import { describe, expect, test } from "bun:test";
import { Rng } from "../src/core/rng";
import { Sim } from "../src/sim/sim";
import { LAYER, type Entity } from "../src/sim/world/entity";
import { kindOf } from "../src/sim/world/kinds";
import { HASH_CELL, HASH_PAD, SpatialHash, type HashSlot } from "../src/sim/world/spatial-hash";
import { DUST_YARD } from "./golden/maps";
import { RANGE } from "./sim-fixtures";
import { withTestKind } from "./test-kinds";

interface Blob extends Entity {
  r: number;
}

const BLOB = withTestKind<Blob>({ id: "test-blob", layers: LAYER.Body | LAYER.Interact, extent: (e) => e.r, interpolate: false, roundScoped: false });
const TRIGGER = withTestKind<Blob>({ id: "test-trigger", layers: LAYER.Trigger, extent: (e) => e.r, interpolate: false, roundScoped: false });
const UNINDEXED = withTestKind<Blob>({ id: "test-unindexed", layers: 0, extent: (e) => e.r, interpolate: false, roundScoped: false });

/** Distance from (px, py) to the segment (x0, y0)–(x1, y1). */
function segmentDistance(px: number, py: number, x0: number, y0: number, x1: number, y1: number): number {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len2 = dx * dx + dy * dy;
  const k = len2 > 0 ? Math.min(1, Math.max(0, ((px - x0) * dx + (py - y0) * dy) / len2)) : 0;
  return Math.hypot(px - (x0 + dx * k), py - (y0 + dy * k));
}

describe("SpatialHash", () => {
  test("gathers every thing whose reach comes within the query's, once each, and keeps its buckets sound", () => {
    const rng = new Rng(11);
    const W = 40;
    const H = 24;
    const hash = new SpatialHash<{ x: number; y: number; e: number; layers: number }>(W, H);
    const things = new Map<number, { x: number; y: number; e: number; layers: number }>();
    const out: HashSlot<{ x: number; y: number; e: number; layers: number }>[] = [];
    for (let round = 0; round < 300; round++) {
      // Put, move or remove a few things (some far off the map, some big).
      for (let k = 0; k < 6; k++) {
        const id = rng.int(0, 60);
        if (rng.chance(0.15)) {
          hash.remove(id);
          things.delete(id);
          continue;
        }
        const t = { x: rng.range(-12, W + 12), y: rng.range(-12, H + 12), e: rng.chance(0.2) ? rng.range(2, 9) : rng.range(0, 0.6), layers: 1 << rng.int(0, 3) };
        things.set(id, t);
        hash.put(id, t, t.x, t.y, t.e, t.layers);
      }
      expect(hash.problems()).toEqual([]);
      expect(hash.size).toBe(things.size);
      const layers = rng.chance(0.3) ? 0b111 : 1 << rng.int(0, 3);
      const reach = rng.range(0, 7);
      const px = rng.range(-15, W + 15);
      const py = rng.range(-15, H + 15);
      out.length = 0;
      const near = hash.gatherNear(px, py, reach, layers, out).map((s) => s.id);
      expect(new Set(near).size).toBe(near.length);
      for (const [id, t] of things) {
        if ((t.layers & layers) !== 0 && Math.hypot(t.x - px, t.y - py) <= reach + t.e) expect({ id, near: near.includes(id) }).toEqual({ id, near: true });
      }
      const qx = rng.chance(0.2) ? px : rng.range(-15, W + 15);
      const qy = rng.chance(0.2) ? py : rng.range(-15, H + 15);
      out.length = 0;
      const along = hash.gatherAlong(px, py, qx, qy, reach, layers, out).map((s) => s.id);
      expect(new Set(along).size).toBe(along.length);
      for (const [id, t] of things) {
        if ((t.layers & layers) !== 0 && segmentDistance(t.x, t.y, px, py, qx, qy) <= reach + t.e) expect({ id, along: along.includes(id) }).toEqual({ id, along: true });
      }
    }
  });

  test("a thing sits in every cell its reach overlaps, edge cells for what is off the map", () => {
    const hash = new SpatialHash<string>(16, 8);
    expect([hash.cols, hash.rows]).toEqual([16 / HASH_CELL, 8 / HASH_CELL]);
    hash.put(1, "a", 3.9, 1, 0.2, 1);
    expect(hash.slotRange(1)).toEqual([0, 0, 1, 0]);
    hash.put(2, "b", -30, 50, 0.3, 1);
    expect(hash.slotRange(2)).toEqual([0, 1, 0, 1]);
    hash.put(1, "a", 8, 4, 4.5, 1);
    expect(hash.slotRange(1)).toEqual([0, 0, 3, 1]);
    expect(hash.problems()).toEqual([]);
  });
});

describe("World.near / along / verify", () => {
  test("return exactly what a scan of every soldier and entity returns, ids ascending, with things moved between syncs", () => {
    const rng = new Rng(5);
    const sim = new Sim(RANGE, { seed: 9 });
    const W = sim.map.w;
    const H = sim.map.h;
    const spot = () => ({ x: rng.range(-4, W + 4), y: rng.range(-4, H + 4) });
    for (let i = 0; i < 24; i++) sim.addSoldier({ name: `s${i}`, team: (i % 2) as 0 | 1, ...spot() });
    const kinds = [BLOB, TRIGGER, UNINDEXED];
    const blobs: Blob[] = [];
    const blob = () => {
      const kind = kinds[rng.int(0, 3)]!;
      blobs.push(sim.world.spawn(kind, { ...spot(), z: 0, vx: 0, vy: 0, vz: 0, angle: 0, owner: -1, team: -1, r: rng.chance(0.2) ? rng.range(1, 6) : rng.range(0, 0.5) }));
    };
    for (let i = 0; i < 60; i++) blob();
    const out: number[] = [];
    const layersOf = (id: number): number => {
      const e = sim.world.get(id);
      if (e) return kindOf(e).layers;
      return sim.state.soldiers.some((s) => s.id === id) ? LAYER.Body : 0;
    };
    // Everything: the soldiers, the blobs, and what the range holds itself (its rack's weapon).
    const everything = () => [
      ...sim.state.soldiers.map((s) => ({ id: s.id, x: s.x, y: s.y, e: s.radius })),
      ...sim.state.entities.filter((e) => !e.dead).map((e) => ({ id: e.id, x: e.x, y: e.y, e: kindOf(e).extent(e) })),
    ];
    // Inside a step the hash is synced only as each phase starts: queries there see things moved since.
    sim.world.beginStep();
    for (let round = 0; round < 400; round++) {
      // Everything drifts up to HASH_PAD from where it was last synced; now and then some go, some come, and a sync.
      if (round % 7 === 0) {
        sim.world.endStep();
        expect(sim.world.verify()).toEqual([]);
        sim.world.beginStep();
        for (const s of sim.state.soldiers) {
          s.x += rng.range(-1, 1) * HASH_PAD * Math.SQRT1_2;
          s.y += rng.range(-1, 1) * HASH_PAD * Math.SQRT1_2;
        }
        for (const e of blobs) {
          e.x += rng.range(-1, 1) * HASH_PAD * Math.SQRT1_2;
          e.y += rng.range(-1, 1) * HASH_PAD * Math.SQRT1_2;
        }
      }
      if (round % 13 === 0) {
        const live = blobs.filter((b) => !b.dead);
        sim.world.remove(live[rng.int(0, live.length)]!, "test");
        blob();
      }
      const layers = [LAYER.Body, LAYER.Interact, LAYER.Trigger, LAYER.Body | LAYER.Trigger][rng.int(0, 4)]!;
      const x = rng.range(-6, W + 6);
      const y = rng.range(-6, H + 6);
      const r = rng.chance(0.1) ? 0 : rng.range(0, 8);
      const want = everything()
        .filter((t) => (layersOf(t.id) & layers) !== 0 && Math.hypot(t.x - x, t.y - y) <= r + t.e)
        .map((t) => t.id)
        .sort((a, b) => a - b);
      expect(sim.world.near(x, y, r, layers, out)).toEqual(want);
      const x1 = rng.range(-6, W + 6);
      const y1 = rng.range(-6, H + 6);
      const pad = rng.range(0, 2);
      const wantAlong = everything()
        .filter((t) => (layersOf(t.id) & layers) !== 0 && segmentDistance(t.x, t.y, x, y, x1, y1) <= pad + t.e)
        .map((t) => t.id)
        .sort((a, b) => a - b);
      expect(sim.world.along(x, y, x1, y1, pad, layers, out)).toEqual(wantAlong);
    }
    sim.world.endStep();
    expect(sim.world.verify()).toEqual([]);
  });

  test("outside a step every query sees the soldiers as they are: joined, left, moved by hand", () => {
    const sim = new Sim(RANGE, { seed: 9 });
    const out: number[] = [];
    const a = sim.addSoldier({ name: "a", team: 0, x: 5.5, y: 4.5 });
    expect(sim.world.near(5.5, 4.5, 0.5, LAYER.Body, out)).toEqual([a.id]);
    sim.removeSoldier(a.id);
    expect(sim.world.near(5.5, 4.5, 0.5, LAYER.Body, out)).toEqual([]);
    const b = sim.addSoldier({ name: "b", team: 0, x: 20.5, y: 4.5 });
    sim.step(new Map());
    b.x = 40.5;
    expect(sim.world.near(40.5, 4.5, 0.5, LAYER.Body, out)).toEqual([b.id]);
    expect(sim.world.along(35, 4.5, 45, 4.5, 0, LAYER.Body, out)).toEqual([b.id]);
    expect(sim.world.verify()).toEqual([]);
  });
});

describe("the hash in a fight", () => {
  test("a 4 v 4 bot fight on Dust Yard: the buckets match a fresh build after every tick (respawns, drops, grenades)", () => {
    const sim = new Sim(DUST_YARD, { seed: 77 });
    for (let i = 0; i < 4; i++) {
      sim.addSoldier({ name: `r${i}`, team: 0, isBot: true });
      sim.addSoldier({ name: `t${i}`, team: 1, isBot: true });
    }
    let deaths = 0;
    sim.events.on("death", () => deaths++);
    for (let t = 0; t < 64 * 40; t++) {
      sim.step(new Map());
      const problems = sim.world.verify();
      if (problems.length > 0) throw new Error(`tick ${sim.state.tick}: ${problems.join("; ")}`);
    }
    expect(deaths).toBeGreaterThan(0);
  });
});
