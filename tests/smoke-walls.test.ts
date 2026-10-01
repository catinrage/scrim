/**
 * Smoke and blasts stay out of walls, as they are seen (the playtest round,
 * ROADMAP Phase 0b): a cloud's flood reaches the frame (SmokeView.flood, the
 * uniform block's uSmokeFlood rows) and every look of it reads it — the veil
 * (client/smoke-veil.ts and its GLSL twin), the light through smoke
 * (client/smoke-light.ts), the eye's row (client/sight.ts, glsl/occlusion.ts)
 * — softened just before a wall's face (client/smoke-flood.ts); a blast's
 * fire, smoke and dust start on its side of a wall, and every soft quad and
 * its scorch are cut at a wall (glsl/wall-cut.ts).
 */
import { describe, expect, test } from "bun:test";
import { FrameBuilder } from "../src/client/frame-builder";
import { createPost } from "../src/client/post";
import { GLOW_KIND, LIT_KIND } from "../src/client/particles";
import { sightAlong } from "../src/client/sight";
import { smokeDisc } from "../src/client/sight-carve";
import { FLOOD_EDGE, floodSoft } from "../src/client/smoke-flood";
import { rowDensity } from "../src/client/smoke-light";
import { smokeVeil } from "../src/client/smoke-veil";
import { Rng } from "../src/core/rng";
import { MAX_SMOKES, packFrame, UBO_FLOATS, UBO_OFFSET } from "../src/render/frame-uniforms";
import { DECAL_FS } from "../src/render/glsl/decals";
import { OCCLUSION_FS } from "../src/render/glsl/occlusion";
import { LIT_PARTICLE_FS, LIT_PARTICLE_VS, PARTICLE_FS } from "../src/render/glsl/particles";
import { SMOKE_VEIL } from "../src/render/glsl/smoke-veil";
import { smokeSeeReach } from "../src/sim/los";
import type { MapDef } from "../src/sim/map-types";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import { harness } from "./effects-fixtures";
import { addCloud } from "./world-fixtures";

/** Two corridors (y 1–3 and 5–7) either side of a 2.2 m wall (y 4) with a doorway at x 10. */
const CORRIDORS: MapDef = {
  id: "test-corridors",
  name: "Corridors",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHH",
    "HA...................H",
    "H....................H",
    "H....................H",
    "H#########.##########H",
    "H....................H",
    "H....................H",
    "H...................BH",
    "HHHHHHHHHHHHHHHHHHHHHH",
  ],
};
const MAP = parseMap(CORRIDORS);

const cloudSim = () => {
  const sim = new Sim(MAP, { seed: 1, rules: { botsAi: false } });
  const cloud = addCloud(sim, { x: 4.5, y: 3.4, age: 5 });
  return { sim, cloud };
};

describe("a cloud's look at a wall", () => {
  test("the soft cut: whole a little before a wall's face, none at the face or past it", () => {
    const { cloud } = cloudSim();
    const f = cloud.flood;
    expect(floodSoft(f, 4.5, 2.5)).toBe(1);
    expect(floodSoft(f, 4.5, 4 - (FLOOD_EDGE.to - 0.5) - 1e-6)).toBeCloseTo(1, 6);
    expect(floodSoft(f, 4.5, 3.9)).toBeGreaterThan(0);
    expect(floodSoft(f, 4.5, 3.9)).toBeLessThan(1);
    expect(floodSoft(f, 4.5, 4)).toBe(0);
    expect(floodSoft(f, 4.5, 4.5)).toBe(0);
    expect(floodSoft(f, 4.5, 5.5)).toBe(0);
    expect(floodSoft(undefined, 4.5, 5.5)).toBe(1);
    let last = 1;
    for (let y = 3.5; y <= 4; y += 0.01) {
      const v = floodSoft(f, 4.5, y);
      expect(v).toBeLessThanOrEqual(last + 1e-12);
      last = v;
    }
  });

  test("the veil: deep in its own corridor, nothing past the wall, nothing on the wall's top", () => {
    const { sim } = cloudSim();
    const clouds = sim.world.sightBlockers();
    expect(smokeVeil(clouds, 4.5, 3, 1.2, { ground: sim.map })).toBeLessThan(0.05);
    expect(smokeVeil(clouds, 4.5, 5.5, 1.2, { ground: sim.map })).toBe(1);
    expect(smokeVeil(clouds, 4.5, 4.5, 2.2, { ground: sim.map })).toBe(1);
    // With the camera's tilt, from above the far corridor too.
    const cam = { x: 4.5, y: 12, height: 20 };
    expect(smokeVeil(clouds, 4.5, 5.6, 0.1, { ground: sim.map, cam })).toBe(1);
  });

  test("the light through smoke: none of it past the wall", () => {
    const { cloud } = cloudSim();
    const view = smokeDisc(cloud)!;
    expect(rowDensity([view], 1, 4.5, 3)).toBeGreaterThan(0.5);
    expect(rowDensity([view], 1, 4.5, 5.5)).toBe(0);
  });

  test("the eye's row (the CPU reference of the GPU's) is the sim's line of sight over 4000 random rays", () => {
    const { sim, cloud } = cloudSim();
    const view = smokeDisc(cloud)!;
    expect(view.flood).toBe(cloud.flood);
    const rng = new Rng(9);
    let cut = 0;
    for (let k = 0; k < 4000; k++) {
      const ox = rng.range(1.2, 20.8);
      const oy = rng.range(1.2, 7.8);
      if (sim.map.isSolid(Math.floor(ox), Math.floor(oy))) continue;
      const a = rng.range(-Math.PI, Math.PI);
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      const reach = sightAlong(sim.map, ox, oy, dx, dy, [view], undefined, [], 30).hard;
      const noSmoke = sightAlong(sim.map, ox, oy, dx, dy, [], undefined, [], 30).hard;
      const sim_ = Math.min(noSmoke, smokeSeeReach(cloud, ox, oy, dx, dy, noSmoke));
      expect(Math.abs(reach - sim_)).toBeLessThan(1e-9);
      if (reach < noSmoke - 1e-9) cut++;
    }
    expect(cut).toBeGreaterThan(200);
  });
});

describe("the frame carries the floods", () => {
  test("the FrameBuilder's clouds keep theirs; the uniform block holds each window and its rows", () => {
    const h = harness({ map: CORRIDORS });
    addCloud(h.ctx.sim, { x: 4.5, y: 3.4, age: 5 });
    const plain = { id: 1, x: 12, y: 6, age: 5, duration: 16, radius: 2, carves: [] };
    const view = h.build();
    const smokes = [...view.smokes, { x: plain.x, y: plain.y, radius: plain.radius, density: 1 }];
    expect(smokes[0]!.flood).toBeDefined();
    const d = new Float32Array(UBO_FLOATS);
    packFrame({ ...view, smokes }, d, { width: 1280, height: 720, mapW: MAP.w, mapH: MAP.h });
    const f = smokes[0]!.flood!;
    expect([...d.subarray(UBO_OFFSET.uSmokeFloodA, UBO_OFFSET.uSmokeFloodA + 4)]).toEqual([f.x0, f.y0, f.w, f.h]);
    for (let j = 0; j < f.h; j++) expect(d[UBO_OFFSET.uSmokeFloodB + j]).toBe(f.rows[j]!);
    // The one with no flood: no window (the whole disc).
    expect(d[UBO_OFFSET.uSmokeFloodA + 4 + 2]).toBe(0);
    expect(UBO_OFFSET.uSmokeFloodB - UBO_OFFSET.uSmokeFloodA).toBe(MAX_SMOKES * 4);
  });

  test("the shaders read them: the veil, the eye's row, the puffs; soft things and the scorch are cut at walls", () => {
    expect(SMOKE_VEIL).toContain("floodAt(i, q)");
    expect(OCCLUSION_FS).toContain("floodTile(cloud, t)");
    expect(OCCLUSION_FS).toContain("uSmokeFloodA[i].z > 0.5");
    expect(LIT_PARTICLE_VS).toContain("floodClouds(aPos.xy");
    expect(LIT_PARTICLE_FS).toContain("floodPuff(vWorld.xy, vFlood)");
    for (const fs of [LIT_PARTICLE_FS, PARTICLE_FS]) expect(fs).toContain("wallBetween(vCut.xy, vWorld.xy)");
    expect(DECAL_FS).toContain("vKind == K_SCORCH && wallBetween(vC, vW)");
  });
});

describe("a blast's look at a wall", () => {
  test("an HE against a wall: no fire, smoke, dust or glow starts or lands past it", () => {
    const h = harness({ map: CORRIDORS, glow: 3000, lit: 3000 });
    h.emit("explode", { grenadeId: 99, ownerId: -1, x: 4.5, y: 3.75, z: 0, radius: 4.5, item: "he" });
    for (let i = 0; i < 90; i++) h.tick(1 / 60);
    let past = 0;
    let near = 0;
    for (const pool of [h.ctx.lit, h.ctx.glow]) {
      for (let i = 0; i < pool.count; i++) {
        const p = pool.peek(i)!;
        if (p.z >= 2.2) continue;
        if (p.y >= 4) past++;
        else near++;
      }
    }
    expect(near).toBeGreaterThan(30);
    expect(past).toBe(0);
  });

  test("a rocket's blast high on a wall: its fireball stays on its side at any height, above the wall's top too", () => {
    const h = harness({ map: CORRIDORS, glow: 3000, lit: 3000 });
    h.emit("explode", { grenadeId: 98, ownerId: -1, x: 4.5, y: 3.8, z: 1.5, radius: 4.5, def: "rpg-rocket" });
    h.tick(1 / 60);
    // Its ball of fire (a volume: client/systems/fireballs.ts) on its side, cut at the wall's line at any height
    // (render/glsl/entity-fire.ts: its uExtra[5].z); the flash at its heart on its side too.
    const balls = h.build().entities.filter((e) => e.shader === "fire");
    expect(balls).toHaveLength(1);
    expect(balls[0]!.params[1]).toBeLessThan(4);
    expect(balls[0]!.extra![22]).toBe(1);
    for (let j = 0; j < h.ctx.glow.count; j++) {
      const p = h.ctx.glow.peek(j)!;
      if (p.kind === GLOW_KIND.Flame) expect(p.y).toBeLessThan(4);
    }
  });
});

describe("the builder keeps a frame's clouds whole", () => {
  test("a cloud's flood survives the FrameBuilder's budget", () => {
    const h = harness({ map: CORRIDORS });
    for (let i = 0; i < 3; i++) addCloud(h.ctx.sim, { x: 3.5 + i * 5, y: 2.5, age: 5 });
    const view = new FrameBuilder(createPost()).build(h.ctx, h.frame(), []);
    expect(view.smokes.every((s) => s.flood && s.flood.w > 0)).toBe(true);
  });
});
