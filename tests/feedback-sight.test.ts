/**
 * Smoke carving on the client (feedback round, CS2-style): the fog of war's
 * eye row sees down the holes bullets and blasts carve through smoke, by the
 * sim's own rule. client/sight-carve.ts is the CPU reference of the GPU
 * row's walk (glsl/smoke-carve.ts); it must say what the sim's
 * `smokeSeeReach` says, and the frame must carry the same holes to the GPU.
 */
import { describe, expect, test } from "bun:test";
import { canSeePoint, SIGHT_EPS, sightReach, smokeCut } from "../src/client/sight";
import { limitCarves, smokeDisc } from "../src/client/sight-carve";
import { Rng } from "../src/core/rng";
import type { CarveView, FrameView } from "../src/render/frame";
import { FRAME_BLOCK_GLSL, MAX_CARVES, packFrame, UBO_FLOATS, UBO_OFFSET } from "../src/render/frame-uniforms";
import { OCCLUSION_FS } from "../src/render/glsl/occlusion";
import { LIT_PARTICLE_FS, LIT_PARTICLE_VS } from "../src/render/glsl/particles";
import { GameMap } from "../src/sim/game-map";
import { lineOfSight, smokeSeeReach } from "../src/sim/los";
import { CARVE } from "../src/sim/smoke-carve";
import type { SmokeCarve, SmokeCloud } from "../src/sim/state";
import { skyAt } from "../src/client/sky";
import { createPost } from "../src/client/post";
import { FIELD } from "./sim-yards";

const map = new GameMap(FIELD);

/** A dense cloud at (30, 20), 5 s old, with these holes. */
function cloud(carves: SmokeCarve[], x = 30, y = 20): SmokeCloud {
  return { id: 1, x, y, age: 5, duration: 16.25, radius: 3.5, carves };
}

/** A bullet's tunnel along y = `y` through the cloud at (30, 20), carved `ago` s before now. */
const tunnel = (y: number, ago: number): SmokeCarve => ({ ax: 26.4, ay: y, bx: 33.6, by: y, radius: CARVE.bullet.radius, at: 5 - ago, refill: CARVE.bullet.refill });

/** Random holes through the cloud: tunnels at any angle and age, sometimes a blast's disc. */
function randomCarves(rng: Rng): SmokeCarve[] {
  const out: SmokeCarve[] = [];
  const n = rng.int(1, 7);
  for (let i = 0; i < n; i++) {
    if (rng.chance(0.15)) {
      out.push({ ax: 30 + rng.range(-5, 5), ay: 20 + rng.range(-5, 5), bx: 0, by: 0, radius: CARVE.blast.radius, at: 5 - rng.range(0, 3), refill: CARVE.blast.refill });
      out[out.length - 1]!.bx = out[out.length - 1]!.ax;
      out[out.length - 1]!.by = out[out.length - 1]!.ay;
      continue;
    }
    const a = rng.range(0, Math.PI * 2);
    const off = rng.range(-3, 3);
    const cx = 30 - Math.sin(a) * off;
    const cy = 20 + Math.cos(a) * off;
    out.push({ ax: cx - Math.cos(a) * 3.5, ay: cy - Math.sin(a) * 3.5, bx: cx + Math.cos(a) * 3.5, by: cy + Math.sin(a) * 3.5, radius: CARVE.bullet.radius, at: 5 - rng.range(0, 1.75), refill: CARVE.bullet.refill });
  }
  return out;
}

describe("the eye row's smoke cut (CPU reference) and the sim's line of sight", () => {
  test("the cut through a carved cloud is the sim's smokeSeeReach, on 4000 random rays", () => {
    const rng = new Rng(7);
    let cut = 0;
    for (let i = 0; i < 4000; i++) {
      const c = cloud(randomCarves(rng));
      const disc = smokeDisc(c)!;
      const ox = 30 + rng.range(-9, 9);
      const oy = 20 + rng.range(-9, 9);
      const a = rng.range(-Math.PI, Math.PI);
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      const max = rng.range(1, 30);
      const cpu = smokeCut(ox, oy, dx, dy, [disc], max);
      const sim = Math.min(max, smokeSeeReach(c, ox, oy, dx, dy, max));
      expect(cpu).toBeCloseTo(sim, 9);
      if (cpu < max) cut++;
    }
    // The rays did meet dense smoke (and holes), not just open ground.
    expect(cut).toBeGreaterThan(500);
  });

  test("down a fresh tunnel the eye sees the far side; beside it, only a little way in", () => {
    const disc = smokeDisc(cloud([tunnel(20, 0.1)]))!;
    // From the shooter's spot west of the cloud, straight down the tunnel: past the cloud.
    expect(smokeCut(20, 20, 1, 0, [disc], 40)).toBe(40);
    // A metre to the side: 0.75 m into the smoke, as with no hole.
    const enter = 30 - Math.sqrt(3.5 * 3.5 - 1) - 20;
    expect(smokeCut(20, 21, 1, 0, [disc], 40)).toBeCloseTo(enter + 0.75, 6);
    // Across the tunnel: through 0.9 m of hole, but the smoke either side still hides.
    expect(smokeCut(30, 14, 0, 1, [disc], 40)).toBeCloseTo(2.5 + 0.75, 6);
  });

  test("as the tunnel fills back in the eye loses it, and once filled the cloud hides as before", () => {
    // Along the tunnel's axis from the west (the field's east wall is 39 m away).
    const at = (ago: number, y = 20) => sightReach(map, 20, y, 1, 0, [smokeDisc(cloud([tunnel(20, ago)]))!]);
    expect(at(0.5)).toBeCloseTo(39, 6);
    // A ray 0.3 m off the axis: inside the hole while it is wide, in the smoke once it has closed in past it.
    expect(at(0.2, 20.3)).toBeCloseTo(39, 6);
    expect(at(1.5, 20.3)).toBeLessThan(8);
    // Filled in: the cloud hides as it did before.
    expect(at(CARVE.bullet.refill)).toBeCloseTo(6.5 + 0.75, 6);
  });

  test("the CPU row sees what the sim's lineOfSight sees round an eye looking into carved smoke", () => {
    const rng = new Rng(3);
    for (const eye of [
      { x: 20, y: 20 },
      { x: 30, y: 20.2 },
      { x: 36, y: 17 },
    ]) {
      const c = cloud([tunnel(20, 0.3), tunnel(21.3, 1.2), { ax: 31, ay: 22, bx: 31, by: 22, radius: CARVE.blast.radius, at: 3, refill: CARVE.blast.refill }]);
      const discs = [smokeDisc(c)!];
      let n = 0;
      let bad = 0;
      for (let k = 0; k < 3000; k++) {
        const x = eye.x + rng.range(-16, 16);
        const y = eye.y + rng.range(-9, 9);
        const d = Math.hypot(x - eye.x, y - eye.y);
        if (d < 0.5 || map.isSolid(Math.floor(x), Math.floor(y))) continue;
        n++;
        const reach = sightReach(map, eye.x, eye.y, (x - eye.x) / d, (y - eye.y) / d, discs);
        // The row's slack (SIGHT_EPS) only matters right at the edge of what it sees.
        if (Math.abs(d - reach) < SIGHT_EPS * 2) continue;
        if (canSeePoint(map, eye.x, eye.y, x, y, discs) !== lineOfSight(map, [c], eye.x, eye.y, x, y)) bad++;
      }
      expect(n).toBeGreaterThan(2500);
      expect(bad).toBe(0);
    }
  });
});

describe("the frame carries the holes to the GPU", () => {
  const view = (smokes: FrameView["smokes"]): FrameView => ({
    time: 1,
    dt: 1 / 60,
    camera: { x: 30, y: 20, viewHeight: 15, height: 20.4 },
    sky: skyAt(12),
    fog: { enabled: 1, eyeX: 20, eyeY: 20, eyeZ: 1.6, outsideDim: 0.5, desaturate: 0.6, cool: 0.4, aim: 0, focusCos: 0.26, focusDim: 0.2 },
    lights: [],
    shocks: [],
    smokes,
    entities: [],
    glow: { count: 0, data: new Float32Array(0) },
    lit: { count: 0, data: new Float32Array(0) },
    decals: [],
    clearDecals: false,
    post: createPost(),
  });

  test("smokeDisc keeps the open holes with their radius now and how far they have filled", () => {
    const d = smokeDisc(cloud([tunnel(20, 0), tunnel(21, CARVE.bullet.refill / 2), tunnel(22, CARVE.bullet.refill)]))!;
    expect(d.carves).toHaveLength(2);
    expect(d.carves[0]!.radius).toBeCloseTo(CARVE.bullet.radius, 9);
    expect(d.carves[0]!.fill).toBe(0);
    expect(d.carves[1]!.radius).toBeCloseTo(CARVE.bullet.radius * 0.75, 9);
    expect(d.carves[1]!.fill).toBeCloseTo(0.5, 9);
  });

  test("packFrame writes each hole's axis, open radius, cloud index and fill, and the count", () => {
    const hole = (y: number, fill: number): CarveView => ({ ax: 26, ay: y, bx: 34, by: y, radius: 0.4, fill });
    const d = new Float32Array(UBO_FLOATS);
    packFrame(view([{ x: 0, y: 0, radius: 3, density: 1 }, { x: 30, y: 20, radius: 3.5, density: 1, carves: [hole(20, 0.25), hole(21, 0.5)] }]), d, { width: 1600, height: 900, mapW: 60, mapH: 40 });
    const at = (name: keyof typeof UBO_OFFSET, i = 0) => [...d.subarray(UBO_OFFSET[name] + i * 4, UBO_OFFSET[name] + i * 4 + 4)];
    expect(at("uCarve")[0]).toBe(2);
    expect(at("uCarveA", 1)).toEqual([26, 21, 34, 21]);
    expect(at("uCarveB", 0)).toEqual([Math.fround(0.4), 1, 0.25, 0]);
    expect(at("uCarveB", 1)[2]).toBe(0.5);
  });

  test("never more than MAX_CARVES: the least filled in are kept", () => {
    const hole = (fill: number): CarveView => ({ ax: 0, ay: 0, bx: 1, by: 0, radius: 0.3, fill });
    const discs = [0, 1, 2].map((c) => ({ x: c, y: 0, radius: 3, density: 1, carves: Array.from({ length: 16 }, (_, i) => hole((i * 3 + c) / 48)) }));
    limitCarves(discs);
    const kept = discs.flatMap((d) => d.carves);
    expect(kept).toHaveLength(MAX_CARVES);
    expect(Math.max(...kept.map((k) => k.fill))).toBeLessThan(MAX_CARVES / 48);
    const d = new Float32Array(UBO_FLOATS);
    packFrame(view(discs.map((x) => ({ ...x, carves: [...x.carves, ...x.carves] }))), d, { width: 100, height: 100, mapW: 60, mapH: 40 });
    expect(d[UBO_OFFSET.uCarve]).toBe(MAX_CARVES);
  });

  test("the shaders read them: the frame block declares them, the eye row and the cloud's smoke walk them", () => {
    expect(FRAME_BLOCK_GLSL).toContain(`#define MAX_CARVES ${MAX_CARVES}`);
    expect(FRAME_BLOCK_GLSL).toContain("uCarveA[MAX_CARVES]");
    expect(FRAME_BLOCK_GLSL).toContain("uCarveB[MAX_CARVES]");
    expect(OCCLUSION_FS).toContain("carvedReach(i, o, d, enter");
    expect(LIT_PARTICLE_VS).toContain("carveMask(");
    expect(LIT_PARTICLE_FS).toContain("carveOpen(vWorld.xy, vCarves, vRoots)");
    expect(LIT_PARTICLE_VS).toContain("carveRootMask(vCarves");
  });
});
