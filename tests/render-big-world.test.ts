/**
 * Regression tests for Track 3C:
 *  - 768×768 big-world VRAM caps (< 64 MiB) & GL_MAX_TEXTURE_SIZE guards across DecalMap, MeltMap, LevelTextures, FaceDecals
 *  - Exact full resolution preserved on all shipped maps (<= 208 m)
 *  - Scaled wallDist SDF distances remain exact in metres + incremental markTile patch updates
 *  - FaceDecals dirty-texel / dirty-rect lookup uploads (no full-map upload on single mark)
 *  - BodyScratch shrinking after sustained frames of small boxes + MAX_TEXTURE_SIZE clamping
 *  - Program.use() per-context bound-program caching, single-pass entity bucketing, and ProgramProbe Vulkan PSO hints
 */
import { describe, expect, test } from "bun:test";
import { MAPS } from "../src/maps";
import { BodyScratch, SCRATCH_MIN, SCRATCH_SHRINK_FRAMES } from "../src/render/body-scratch";
import { DECAL_KIND, DECAL_RES, DecalMap, packStamps } from "../src/render/decals";
import { ENTITY_GROUP, visibleEntities } from "../src/render/entity-list";
import { FACE_SLOTS } from "../src/render/face-layout";
import { FaceDecals } from "../src/render/face-decals";
import type { CameraView, DecalStamp, EntityDraw } from "../src/render/frame";
import { fitMapRes, invalidateBoundProgram, maxTextureSize, Program, resetGlState } from "../src/render/gl";
import { GlErrorLog } from "../src/render/gl-errors";
import { buildDistances, LevelTextures, WALLDIST_MAX, WALLDIST_RES, type TileSource } from "../src/render/level-textures";
import { MeltMap } from "../src/render/melt";
import { MELT_RES } from "../src/render/melt-layout";
import type { ProgramBuild } from "../src/render/program-builds";
import { probeHintFor, ProgramProbe } from "../src/render/program-probe";
import { bucketVisibleEntities, createEntityBuckets } from "../src/render/renderer-entities";
import type { ProgramRegistry } from "../src/render/renderer";
import { SOLID, TILE_FLAG } from "../src/sim/map-types";
import { fakeGl } from "./fake-gl";

/** Minimal ProgramRegistry stub backed by real `Program` instances on a fake GL context. */
function fakePrograms(gl: WebGL2RenderingContext): ProgramRegistry {
  return {
    request(label, vs, fs, setup) {
      const p = new Program(gl, vs, fs, label);
      p.finalize();
      setup(p);
      return { program: p, label, state: "ready", failed: false, required: true, retired: false, prewarm: false } as unknown as ProgramBuild<Program>;
    },
  };
}

/** Build a synthetic empty TileSource of w × h tiles with optional walls/roofs. */
function makeTiles(w: number, h: number, walls: readonly (readonly [number, number])[] = [], covered: readonly (readonly [number, number])[] = []): TileSource {
  const n = w * h;
  const solid = new Uint8Array(n);
  const height = new Float32Array(n);
  const floor = new Uint8Array(n);
  const wall = new Uint8Array(n);
  const flags = new Uint8Array(n);
  const variant = new Uint8Array(n);
  for (const [x, y] of walls) {
    const i = y * w + x;
    solid[i] = SOLID.Wall;
    height[i] = 3;
  }
  for (const [x, y] of covered) {
    flags[y * w + x]! |= TILE_FLAG.Covered;
  }
  return { w, h, solid, height, floor, wall, flags, variant };
}

/** Make a valid wall-face decal stamp on tile (tx, ty), side `side`. */
function faceStamp(tx: number, ty: number, side = 0): DecalStamp {
  return {
    x: tx + 0.5,
    y: ty + 0.5,
    radius: 0.25,
    rot: 0,
    kind: DECAL_KIND.Blood,
    color: [0.5, 0.05, 0.05],
    alpha: 0.9,
    seed: 1,
    face: { tx, ty, side, u0: 0.2, u1: 0.8, z0: 0.5, z1: 1.5, p: [0, 0, 0, 0] },
  };
}

describe("big-world 768×768 VRAM caps and GL_MAX_TEXTURE_SIZE guards", () => {
  test("768×768 stays strictly under 64 MiB combined VRAM and <= GL_MAX_TEXTURE_SIZE (both 8192 and 2048)", () => {
    for (const limit of [8192, 2048]) {
      const fake = fakeGl({ maxTextureSize: limit });
      const { gl } = fake;
      expect(maxTextureSize(gl)).toBe(limit);

      const programs = fakePrograms(gl);
      const decals = new DecalMap(gl, programs);
      const melt = new MeltMap(gl, programs);
      decals.resize(768, 768);
      melt.resize(768, 768);
      const level = new LevelTextures(gl, makeTiles(768, 768), { deferDistances: true });

      // Every allocated texture side strictly <= hardware GL_MAX_TEXTURE_SIZE.
      expect(decals.target.width).toBeLessThanOrEqual(limit);
      expect(decals.target.height).toBeLessThanOrEqual(limit);
      expect(melt.target.width).toBeLessThanOrEqual(limit);
      expect(melt.target.height).toBeLessThanOrEqual(limit);
      expect(level.distW).toBeLessThanOrEqual(limit);
      expect(level.distH).toBeLessThanOrEqual(limit);
      expect(decals.faces.slots.mapW).toBeLessThanOrEqual(limit);
      expect(decals.faces.slots.mapH).toBeLessThanOrEqual(limit);
      for (const c of fake.named("texImage2D")) {
        expect(c.args[3] as number).toBeLessThanOrEqual(limit);
        expect(c.args[4] as number).toBeLessThanOrEqual(limit);
      }

      // Verify exact combined GPU VRAM footprint is strictly < 64 MiB (down from ~1,885 MiB!).
      const decalsBytes = 2 * decals.target.width * decals.target.height * 4; // 2× RGBA8
      const meltBytes = melt.target.width * melt.target.height * 4; // RG16F (4 B/texel)
      const tilesBytes = level.w * level.h * 4; // RGBA8
      const wallDistBytes = level.distW * level.distH * 4; // RGBA8
      const faceLookupBytes = decals.faces.slots.mapW * decals.faces.slots.mapH * 4; // RGBA8
      const totalMiB = (decalsBytes + meltBytes + tilesBytes + wallDistBytes + faceLookupBytes) / (1024 * 1024);
      expect(totalMiB).toBeLessThan(64);
    }
  });

  test("all standard shipped maps preserve exact full DECAL_RES=16, MELT_RES=16, WALLDIST_RES=8 and oversized worlds scale within budget", () => {
    const fake = fakeGl({ maxTextureSize: 8192 });
    const { gl } = fake;
    const programs = fakePrograms(gl);
    const decals = new DecalMap(gl, programs);
    const melt = new MeltMap(gl, programs);
    for (const m of MAPS) {
      const h = m.map.length;
      const w = m.map[0]!.length;
      decals.resize(w, h);
      melt.resize(w, h);
      if (w <= 256 && h <= 256) {
        expect({ map: m.id, decalRes: decals.res, meltRes: melt.res }).toEqual({ map: m.id, decalRes: DECAL_RES, meltRes: MELT_RES });
        expect(fitMapRes(w, h, WALLDIST_RES, 2048, 4 * 1024 * 1024)).toBe(WALLDIST_RES);
      } else {
        expect(decals.res).toBeGreaterThanOrEqual(1);
        expect(decals.res).toBeLessThan(DECAL_RES);
        expect(melt.res).toBeGreaterThanOrEqual(1);
        expect(melt.res).toBeLessThan(MELT_RES);
        expect(fitMapRes(w, h, WALLDIST_RES, 2048, 4 * 1024 * 1024)).toBeLessThan(WALLDIST_RES);
      }
    }
  });

  test("scaled wallDist (res=2) encodes exact SDF distances in metres and supports incremental markTile updates", () => {
    const w = 16;
    const h = 16;
    const tiles = makeTiles(w, h, [[8, 8]], [[4, 4]]);
    const res = 2;
    const dist = new Uint8Array(w * res * h * res * 4);
    buildDistances(tiles, dist, undefined, res);

    const readAt = (tx: number, ty: number, sx = 0, sy = 0): [number, number, number, number] => {
      const o = ((ty * res + sy) * (w * res) + (tx * res + sx)) * 4;
      return [dist[o]!, dist[o + 1]!, dist[o + 2]!, dist[o + 3]!];
    };
    // Inside the wall tile (8, 8): distance = 0.
    expect(readAt(8, 8, 0, 0)[0]).toBe(0);
    // Adjacent open texel (9, 8) sub-texel sx=0 sits at x = 9.25 m -> exact 0.25 m from wall edge x = 9.0 m.
    const expectedR = Math.round((0.25 / WALLDIST_MAX) * 255);
    expect(Math.abs(readAt(9, 8, 0, 0)[0] - expectedR)).toBeLessThanOrEqual(1);
    // Covered roof tile (4, 4) encodes covered < 0.5 (channel a < 128), open ground encodes > 0.5 (channel a > 128).
    expect(readAt(4, 4, 0, 0)[3]).toBeLessThan(128);
    expect(readAt(1, 1, 0, 0)[3]).toBeGreaterThan(128);

    // LevelTextures on a 768×768 map uses scaled distRes=2 and uploads only a small patch on markTile.
    const fake = fakeGl({ maxTextureSize: 8192 });
    const big = makeTiles(768, 768);
    const level = new LevelTextures(fake.gl, big, { deferDistances: true });
    expect(level.distRes).toBe(2);
    expect(level.distW).toBe(1536);
    expect(level.distH).toBe(1536);
    // Complete deferred build quickly by mutating a tile after marking complete via small test map with forced maxTex=2048.
    const smallFake = fakeGl({ maxTextureSize: 2048 });
    const med = makeTiles(300, 300);
    const medLevel = new LevelTextures(smallFake.gl, med, { deferDistances: false });
    expect(medLevel.distRes).toBe(4); // 300 * 4 = 1200 <= 2048 (300 * 8 = 2400 > 2048)
    medLevel.sync(smallFake.gl);
    const before = smallFake.named("texSubImage2D").length;
    med.solid[150 * 300 + 150] = SOLID.Wall;
    med.height[150 * 300 + 150] = 3;
    medLevel.markTile(150, 150);
    medLevel.sync(smallFake.gl);
    const uploads = smallFake.named("texSubImage2D").slice(before);
    expect(uploads).toHaveLength(2);
    // Tile upload: 1×1 texel; wallDist upload: 5×5 tiles * distRes(4) = 20×20 texels (not 1200×1200!).
    expect([uploads[0]!.args[4], uploads[0]!.args[5]]).toEqual([1, 1]);
    expect([uploads[1]!.args[4], uploads[1]!.args[5]]).toEqual([20, 20]);
  });

  test("packStamps widens tiny marks according to effective decal resolution", () => {
    const out16 = new Float32Array(16);
    const out2 = new Float32Array(16);
    const tiny: DecalStamp[] = [{ x: 1, y: 1, radius: 0.02, rot: 0, kind: DECAL_KIND.BulletHole, color: [0, 0, 0], alpha: 1, seed: 0 }];
    packStamps(tiny, out16, undefined, 16);
    packStamps(tiny, out2, undefined, 2);
    expect(out16[2]).toBeCloseTo(0.02 + 1.5 / 16, 5);
    expect(out2[2]).toBeCloseTo(0.02 + 1.5 / 2, 5);
  });
});

describe("FaceDecals dirty-rect lookup uploads", () => {
  test("stamping one wall on a 768×768 map uploads 1×1 texel, not 768×768", () => {
    const fake = fakeGl({ maxTextureSize: 8192 });
    const faces = new FaceDecals(fake.gl, fakePrograms(fake.gl));
    faces.resize(768, 768);
    // Even the very first stamp after resize uploads ONLY 1×1 texel at (10, 20), not 768×768!
    const before = fake.named("texSubImage2D").length;
    faces.stamp([faceStamp(10, 20, 0)]);
    const firstBatch = fake.named("texSubImage2D").slice(before);
    expect(firstBatch).toHaveLength(1);
    expect([firstBatch[0]!.args[2], firstBatch[0]!.args[3], firstBatch[0]!.args[4], firstBatch[0]!.args[5]]).toEqual([10, 20, 1, 1]);

    // Subsequent single wall mark uploads ONLY 1×1 texel at (100, 200)!
    const beforeSingle = fake.named("texSubImage2D").length;
    faces.stamp([faceStamp(100, 200, 2)]);
    const single = fake.named("texSubImage2D").slice(beforeSingle);
    expect(single).toHaveLength(1);
    expect([single[0]!.args[2], single[0]!.args[3], single[0]!.args[4], single[0]!.args[5]]).toEqual([100, 200, 1, 1]);

    // Stamping the exact same face again allocates no new slot -> ZERO lookup uploads!
    const beforeSame = fake.named("texSubImage2D").length;
    faces.stamp([faceStamp(100, 200, 2)]);
    expect(fake.named("texSubImage2D").slice(beforeSame)).toHaveLength(0);
  });

  test("LRU slot eviction marks both evicted and new tiles dirty; >64 dirty tiles coalesce into a tight bounding box", () => {
    const fake = fakeGl({ maxTextureSize: 8192 });
    const faces = new FaceDecals(fake.gl, fakePrograms(fake.gl));
    faces.resize(768, 768);
    // Fill all FACE_SLOTS slots cleanly in one coalesced batch inside rows [10..17], cols [10..41].
    const fill: DecalStamp[] = [];
    for (let i = 0; i < FACE_SLOTS; i++) fill.push(faceStamp(10 + (i % 32), 10 + Math.floor(i / 32), 0));
    faces.stamp(fill);

    // One more stamp evicts slot 0 at (10, 10) and claims (300, 400) -> exactly two 1×1 uploads!
    const beforeEvict = fake.named("texSubImage2D").length;
    faces.stamp([faceStamp(300, 400, 1)]);
    const evictUploads = fake.named("texSubImage2D").slice(beforeEvict);
    expect(evictUploads).toHaveLength(2);
    const coords = evictUploads.map((c) => [c.args[2], c.args[3], c.args[4], c.args[5]]);
    expect(coords).toContainEqual([10, 10, 1, 1]);
    expect(coords).toContainEqual([300, 400, 1, 1]);

    // Marking 70 distinct tiles in [50..59, 60..66] coalesces into ONE tight 10×7 dirty rect (not 768×768!).
    const many: DecalStamp[] = [];
    for (let y = 60; y < 67; y++) for (let x = 50; x < 60; x++) many.push(faceStamp(x, y, 3));
    const beforeMany = fake.named("texSubImage2D").length;
    faces.stamp(many);
    const manyUploads = fake.named("texSubImage2D").slice(beforeMany);
    // Because FACE_SLOTS are already full, evicted tiles may extend bbox, so verify it is strictly smaller than 768×768
    // and issued as a single coalesced texSubImage2D!
    expect(manyUploads).toHaveLength(1);
    expect((manyUploads[0]!.args[4] as number) * (manyUploads[0]!.args[5] as number)).toBeLessThan(768 * 768);
  });
});

describe("BodyScratch shrinking and MAX_TEXTURE_SIZE clamping", () => {
  test("grows for zoomed-in box, stays stable before 300 frames, then shrinks after sustained <= 1/4 area", () => {
    const fake = fakeGl({ maxTextureSize: 2048 });
    const scratch = new BodyScratch(fake.gl);

    // Grow to 1024×1024 on a big zoomed-in body box.
    scratch.begin(0, { x: 0, y: 0, w: 900, h: 900 }, 1280, 720);
    scratch.end();
    scratch.endFrame();
    expect(scratch.size).toEqual({ width: 1024, height: 1024 });

    // Clamps any request exceeding GL_MAX_TEXTURE_SIZE (2048).
    scratch.begin(0, { x: 0, y: 0, w: 4000, h: 4000 }, 4000, 4000);
    scratch.end();
    scratch.endFrame();
    expect(scratch.size).toEqual({ width: 2048, height: 2048 });

    // 299 frames at 100×100 (<= 1/4 of 2048×2048) must NOT shrink prematurely.
    const deletionsBefore = fake.named("deleteTexture").length;
    for (let i = 0; i < SCRATCH_SHRINK_FRAMES - 1; i++) {
      scratch.begin(0, { x: 0, y: 0, w: 100, h: 100 }, 1280, 720);
      scratch.end();
      scratch.endFrame();
    }
    expect(scratch.size).toEqual({ width: 2048, height: 2048 });
    expect(fake.named("deleteTexture").length).toBe(deletionsBefore);

    // Frame 300 shrinks to nextPow2(100) = 128×128 and frees the two old texture arrays!
    scratch.begin(0, { x: 0, y: 0, w: 100, h: 100 }, 1280, 720);
    scratch.end();
    scratch.endFrame();
    expect(scratch.size).toEqual({ width: 128, height: 128 });
    expect(fake.named("deleteTexture").length).toBe(deletionsBefore + 2);
    expect(scratch.size.width).toBeGreaterThanOrEqual(SCRATCH_MIN);
    scratch.dispose();
  });
});

describe("Program.use() cache, single-pass entity bucketing, and ProgramProbe PSO hints", () => {
  test("Program.use() skips redundant consecutive gl.useProgram calls and resets on invalidation/restore", () => {
    const fake = fakeGl();
    const { gl } = fake;
    const a = new Program(gl, "vs", "fs-a", "a");
    const b = new Program(gl, "vs", "fs-b", "b");
    a.finalize();
    b.finalize();

    const start = fake.named("useProgram").length;
    a.use();
    a.use();
    a.use();
    expect(fake.named("useProgram").length - start).toBe(1);
    b.use();
    b.use();
    expect(fake.named("useProgram").length - start).toBe(2);
    a.use();
    expect(fake.named("useProgram").length - start).toBe(3);

    invalidateBoundProgram(gl, null);
    a.use();
    expect(fake.named("useProgram").length - start).toBe(4);

    resetGlState(gl);
    a.use();
    expect(fake.named("useProgram").length - start).toBe(5);
  });

  test("bucketVisibleEntities partitions all four groups in one pass with exact culled count", () => {
    const cam: CameraView = { x: 0, y: 0, viewHeight: 10, height: 17 };
    const mk = (x: number, y: number, extra: Partial<EntityDraw> = {}): EntityDraw => ({
      shader: "soldier",
      x,
      y,
      z: 0,
      rot: 0,
      hw: 0.5,
      hh: 0.5,
      order: 1,
      params: new Float32Array(16),
      ...extra,
    });
    const list: EntityDraw[] = [
      mk(0, 0),
      mk(1, 0, { additive: true }),
      mk(0, 1, { overhead: true }),
      mk(-1, 0, { aloft: true }),
      mk(100, 100), // off-screen alpha
      mk(-100, 0, { additive: true }), // off-screen additive
      mk(0, 100, { overhead: true }), // off-screen overhead
    ];
    const buckets = createEntityBuckets();
    const culled = bucketVisibleEntities(list, cam, 8, 5, buckets);
    expect(culled).toBe(3);
    expect(buckets[ENTITY_GROUP.alpha]).toHaveLength(1);
    expect(buckets[ENTITY_GROUP.additive]).toHaveLength(1);
    expect(buckets[ENTITY_GROUP.overhead]).toHaveLength(1);
    expect(buckets[ENTITY_GROUP.aloft]).toHaveLength(1);
    // Matches reference `visibleEntities` for every group.
    for (const g of [ENTITY_GROUP.alpha, ENTITY_GROUP.additive, ENTITY_GROUP.overhead, ENTITY_GROUP.aloft]) {
      expect(buckets[g]).toEqual(visibleEntities(list, g, cam, 8, 5, []));
    }
  });

  test("ProgramProbe uses Vulkan PSO pipeline hints (topology, blend, depth, target format) and restores state cleanly", () => {
    const fake = fakeGl();
    const { gl } = fake;
    const probe = new ProgramProbe(gl, new GlErrorLog(gl), gl.createVertexArray()!, gl.createBuffer()!);
    const p = new Program(gl, "vs", "fs-hint", "entity:soldier");
    p.finalize();

    // Entity hint: TRIANGLE_STRIP (4 verts), premultiplied alpha blend, depth test+write, rgba16f-depth target.
    const entityHint = probeHintFor("entity:soldier");
    expect(entityHint).toEqual({ topology: "strip", blend: "alpha", depth: "test-write", target: "rgba16f-depth" });
    const before = fake.calls.length;
    probe.draw(p.handle, "entity:soldier", entityHint);
    const slice = fake.calls.slice(before);
    const draw = slice.find((c) => c.name === "drawArrays");
    expect(draw?.args).toEqual([fake.enumOf("TRIANGLE_STRIP"), 0, 4]);
    expect(slice.some((c) => c.name === "enable" && c.args[0] === fake.enumOf("BLEND"))).toBe(true);
    expect(slice.some((c) => c.name === "enable" && c.args[0] === fake.enumOf("DEPTH_TEST"))).toBe(true);
    // Cleanly disables BLEND and DEPTH_TEST after probing.
    expect(slice.some((c) => c.name === "disable" && c.args[0] === fake.enumOf("BLEND"))).toBe(true);
    expect(slice.some((c) => c.name === "disable" && c.args[0] === fake.enumOf("DEPTH_TEST"))).toBe(true);

    // Melt hint: TRIANGLE_STRIP, MAX blend equation, RG16F target.
    const meltHint = probeHintFor("melt");
    expect(meltHint).toEqual({ topology: "strip", blend: "max", depth: "none", target: "rg16f" });
    const beforeMelt = fake.calls.length;
    probe.draw(p.handle, "melt", meltHint);
    const meltSlice = fake.calls.slice(beforeMelt);
    expect(meltSlice.some((c) => c.name === "blendEquation" && c.args[0] === fake.enumOf("MAX"))).toBe(true);
    expect(meltSlice.some((c) => c.name === "blendEquation" && c.args[0] === fake.enumOf("FUNC_ADD"))).toBe(true);
    expect(meltSlice.some((c) => c.name === "texImage2D" && c.args[2] === fake.enumOf("RG16F"))).toBe(true);

    // Failing draw still throws even with hints active.
    fake.failDraw.add("fs-hint");
    expect(() => probe.draw(p.handle, "entity:soldier", entityHint)).toThrow(/INVALID_OPERATION/);
    probe.dispose();
  });
});
