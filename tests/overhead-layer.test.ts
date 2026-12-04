/**
 * The overhead layer (overhead round): canopies and roofs are drawn after the particles under them, so a tracer
 * under a palm's fronds or an arcade's roof is covered by them as a soldier is; what flies above every canopy is
 * drawn after it. The particle batches' split, the renderer's order, and what the real Game draws on Dust Yard with
 * the layer on and off.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { OVERHEAD } from "../src/client/overhead";
import { Particles } from "../src/client/particles";
import { DUST_YARD } from "../src/maps/dust-yard";
import type { EntityDraw, FrameView } from "../src/render/frame";
import { ENTITY_GROUP, entityGroup } from "../src/render/entity-list";
import { GPU_PASSES } from "../src/render/gpu-timer";
import { GRENADE_FS } from "../src/render/glsl/entity-grenade";
import { PALM_FS } from "../src/render/glsl/entity-props";
import { DEBUG_EXT } from "../src/client/debug-ext";
import { COVERED_ROOF_HEIGHT, SOLID, TILE_FLAG } from "../src/sim/map-types";
import { headlessGame } from "./game-fixtures";

const spec = (z: number) => ({ x: 0, y: 0, z, life: 1, size: 0.1, color: [1, 1, 1] as [number, number, number] });
const zs = (p: { count: number; data: Float32Array }) => Array.from({ length: p.count }, (_, i) => Math.round(p.data[i * 12 + 2]! * 100) / 100);

describe("the particle batches' split at the overhead layer", () => {
  test("the particles above it go last, each group in its order, the frame's own too; `low` counts the rest", () => {
    const p = new Particles(16);
    for (const z of [1, 7, 2, 6.5]) p.spawn(spec(z));
    p.emit({ x: 0, y: 0, z: 9, size: 0.1, color: [1, 1, 1], alpha: 1, kind: 0 });
    p.emit({ x: 0, y: 0, z: 0.5, size: 0.1, color: [1, 1, 1], alpha: 1, kind: 0 });
    const b = p.batch(4.5);
    expect(b.count).toBe(6);
    expect(b.low).toBe(3);
    expect(zs(b)).toEqual([1, 2, 0.5, 7, 6.5, 9]);
  });

  test("with no overhead layer drawn nothing moves", () => {
    const p = new Particles(16);
    for (const z of [1, 7, 2]) p.spawn(spec(z));
    const b = p.batch();
    expect(b.low).toBe(3);
    expect(zs(b)).toEqual([1, 7, 2]);
  });
});

describe("the renderer's order", () => {
  test("alpha entities, the particles under the layer, the overhead layer, the particles above it, then the weather", async () => {
    const src = await Bun.file(new URL("../src/render/renderer.ts", import.meta.url)).text();
    const at = (s: string) => {
      const i = src.indexOf(s);
      expect(i).toBeGreaterThan(0);
      return i;
    };
    const order = [
      at("drawEntityBucket(this.entityEnv, this.entityBuckets[ENTITY_GROUP.alpha], ENTITY_GROUP.alpha,"),
      at("drawParticles(gl, gpu.litStream, lit, 0, litLow);"),
      at("drawParticles(gl, gpu.glowStream, glow, 0, glowLow);"),
      at("drawEntityBucket(this.entityEnv, this.entityBuckets[ENTITY_GROUP.overhead], ENTITY_GROUP.overhead,"),
      at("drawParticles(gl, gpu.litStream, lit, litLow, view.lit.count - litLow);"),
      at("drawParticles(gl, gpu.glowStream, glow, glowLow, view.glow.count - glowLow);"),
      at("drawEntityBucket(this.entityEnv, this.entityBuckets[ENTITY_GROUP.aloft], ENTITY_GROUP.aloft,"),
      at("gpu.weather.draw("),
    ];
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(GPU_PASSES.indexOf("overhead")).toBe(GPU_PASSES.indexOf("glow") + 1);
  });

  test("an entity's group: aloft wins, then additive, then overhead, else alpha", () => {
    const e = { additive: false, overhead: true } as EntityDraw;
    expect(entityGroup(e)).toBe(ENTITY_GROUP.overhead);
    expect(entityGroup({ ...e, additive: true })).toBe(ENTITY_GROUP.additive);
    expect(entityGroup({ ...e, overhead: false })).toBe(ENTITY_GROUP.alpha);
    expect(entityGroup({ ...e, aloft: true })).toBe(ENTITY_GROUP.aloft);
    expect(entityGroup({ ...e, additive: true, aloft: true })).toBe(ENTITY_GROUP.aloft);
  });

  test("the palm draws its trunk or its crown alone; a grenade in flight writes no depth where it is empty", () => {
    expect(PALM_FS).toContain("float part = uP[1].w;");
    // The crown alone (part 2) skips the trunk and its roots; every part leaves through the one propOut.
    expect(PALM_FS).toContain("if (part <= 1.5 && col.a < 0.99) {");
    expect(PALM_FS).toContain("if (part <= 1.5) layRaw(col, contactShadow(B, tr * 2.2, 0.35));");
    expect(PALM_FS.split("propOut(").length - 1).toBe(2);
    expect(GRENADE_FS).toContain("if (outColor.a < 0.02) discard;");
  });
});

/** Dust Yard over its palm on the square and the arcade's east end, one frame drawn. */
function yardFrame(): FrameView {
  const { game, renderer } = headlessGame({ map: DUST_YARD, bots: [0, 0], settings: { botsAi: false, fogOfWar: false } });
  game.teleport(28.5, 11.5);
  game.cameraOverride = { x: 28.5, y: 11, viewHeight: 15 };
  game.advance(1 / 60);
  return renderer.frames.at(-1)!;
}

const shaderOf = (f: FrameView, id: string) => f.entities.filter((e) => e.shader === id);

describe("what the game draws overhead", () => {
  afterEach(() => {
    OVERHEAD.enabled = true;
  });

  test("the roof layer, the awnings, the lanterns and the palms' crowns are overhead; the palms' trunks are not", () => {
    const f = yardFrame();
    const roofs = shaderOf(f, "roof-layer");
    expect(roofs.length).toBeGreaterThan(0);
    for (const r of roofs) {
      expect(r.overhead).toBe(true);
      expect(r.z).toBe(COVERED_ROOF_HEIGHT);
    }
    for (const a of shaderOf(f, "awning")) expect(a.overhead).toBe(true);
    const lanterns = shaderOf(f, "lamp").filter((l) => l.params[3] === 0);
    expect(lanterns.length).toBeGreaterThan(0);
    for (const l of lanterns) expect(l.overhead).toBe(true);
    const palms = shaderOf(f, "palm");
    const trunks = palms.filter((p) => p.params[7] === 1);
    const crowns = palms.filter((p) => p.params[7] === 2);
    expect(trunks.length).toBeGreaterThan(0);
    expect(crowns.length).toBe(trunks.length);
    for (const t of trunks) expect(t.overhead).toBe(false);
    for (const c of crowns) expect(c.overhead).toBe(true);
    // Soldiers and grenades stay under it: drawn before the particles.
    for (const s of shaderOf(f, "soldier")) expect(s.overhead).toBe(false);
  });

  test("a tracer under the palm's crown is drawn before it; a glint at a shell's apex after it", () => {
    const { game, renderer } = headlessGame({ map: DUST_YARD, bots: [0, 0], settings: { botsAi: false, fogOfWar: false } });
    game.teleport(22.5, 15.6);
    game.cameraOverride = { x: 27, y: 16, viewHeight: 10 };
    game.glow.spawnTracer({ x0: 22.5, y0: 15.6, z0: 1.2, x1: 34, y1: 15.6, speed: 300, tail: 4, width: 0.05, color: [1, 0.6, 0.2] });
    game.lit.spawnTracer({ x0: 22.5, y0: 15.6, z0: 1.2, x1: 34, y1: 15.6, speed: 300, tail: 4, width: 0.03, color: [4, 0, 0], kind: 10 });
    game.glow.spawn({ x: 28, y: 16, z: 20, life: 1, size: 0.3, color: [1, 1, 1] });
    game.advance(1 / 60);
    const f = renderer.frames.at(-1)!;
    expect(shaderOf(f, "palm").some((p) => p.overhead)).toBe(true);
    const at = (b: FrameView["glow"], test: (z: number, kind: number) => boolean) =>
      Array.from({ length: b.count }, (_, i) => i).filter((i) => test(b.data[i * 12 + 2]!, Math.floor(b.data[i * 12 + 11]! + 0.001)));
    const glowTracer = at(f.glow, (_z, k) => k === 5);
    const litTracer = at(f.lit, (_z, k) => k === 10);
    const glint = at(f.glow, (z) => z > 19);
    expect(glowTracer.length).toBe(1);
    expect(litTracer.length).toBe(1);
    expect(glint.length).toBe(1);
    expect(glowTracer[0]!).toBeLessThan(f.glow.low!);
    expect(litTracer[0]!).toBeLessThan(f.lit.low!);
    expect(glint[0]!).toBeGreaterThanOrEqual(f.glow.low!);
  });

  test("a changed tile rebuilds the roof layer (a pillar under the arcade's roof broken open)", () => {
    const { game } = headlessGame({ map: DUST_YARD, bots: [0, 0], settings: { botsAi: false, fogOfWar: false } });
    game.advance(1 / 60);
    const rects = () => (DEBUG_EXT.overhead!.rects as () => { x0: number; y0: number; x1: number; y1: number }[])();
    const covers = (x: number, y: number) => rects().some((r) => x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1);
    // (28, 9) is a pillar on the arcade's courtyard side: no roof over it; made a covered floor, it has one.
    expect(covers(28, 9)).toBe(false);
    game.sim.map.setTile({ i: 9 * game.sim.map.w + 28, hp: 0, solid: SOLID.Floor, height: 0, wall: 0, flags: TILE_FLAG.Covered });
    game.advance(1 / 60);
    expect(covers(28, 9)).toBe(true);
  });

  test("off, it draws as before: no roof layer, whole palms, nothing overhead", () => {
    OVERHEAD.enabled = false;
    const f = yardFrame();
    expect(shaderOf(f, "roof-layer")).toEqual([]);
    for (const p of shaderOf(f, "palm")) expect(p.params[7]).toBe(0);
    expect(f.entities.filter((e) => e.overhead)).toEqual([]);
    expect(f.lit.low ?? f.lit.count).toBe(f.lit.count);
  });
});
