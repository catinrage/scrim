import { describe, expect, test } from "bun:test";
import { Camera } from "../src/client/camera";
import { FrameBuilder, type DrawLists } from "../src/client/frame-builder";
import { Interpolator } from "../src/client/interpolate";
import { Particles } from "../src/client/particles";
import { createPost } from "../src/client/post";
import {
  glowKnee,
  glowTransmit,
  markSmokeLights,
  pathDepth,
  rowDepth,
  rowStep,
  rowTransmit,
  ROW_FLOATS,
  SMOKE_LIGHT,
  smokeMask,
  smokeRow,
  transmit,
  type SmokeLitLight,
  type SmokeMarked,
} from "../src/client/smoke-light";
import { VEIL } from "../src/client/smoke-veil";
import type { ClientContext, FrameInfo } from "../src/client/system";
import type { CarveView, FrameView, SmokeView } from "../src/render/frame";
import { LIGHT_FALLOFF, packFrame, UBO_FLOATS, UBO_OFFSET } from "../src/render/frame-uniforms";
import { OCCLUSION_FS } from "../src/render/glsl/occlusion";
import { LIGHTING } from "../src/render/glsl/lighting";
import { SMOKE_LIGHT_GLOW, SMOKE_LIGHT_READ, SMOKE_LIGHT_ROWS } from "../src/render/glsl/smoke-light";
import { OCC_ROWS, OCC_TEX_ROWS, SHARED_EYE_ROW0, SMOKE_ROW0, SMOKE_ROW_TEXELS } from "../src/render/occlusion-layout";
import { MAX_SHARED_EYES } from "../src/render/frame-uniforms";
import { SCENE_CLEAR_FS, SCENE_FS } from "../src/render/glsl/scene";
import { lightsCrossSmoke, withoutWeather } from "../src/render/weather-free";
import { MAX_LIGHTS } from "../src/render/frame-uniforms";
import { CARVE } from "../src/sim/smoke-carve";

/** A full cloud (radius 3.5 m) at (x, y), with holes. */
const cloud = (x = 0, y = 0, carves: CarveView[] = [], density = 1): SmokeView => ({ x, y, radius: 3.5, density, carves });
const R = 3.5;
/** A cone light at (x, y), 1.3 m up, aimed level along (cx, cy). */
const flashlight = (x: number, y: number, cx = 1, cy = 0): SmokeLitLight => ({ x, y, z: 1.3, radius: 14, coneX: cx, coneY: cy, coneOuter: Math.cos(0.42) });
const lamp = (x: number, y: number, z: number, radius = 5): SmokeLitLight => ({ x, y, z, radius, coneX: 1, coneY: 0, coneOuter: -2 });
/** A bullet's tunnel from (ax, ay) to (bx, by), fresh (fill 0) or at its open radius `radius`. */
const tunnel = (ax: number, ay: number, bx: number, by: number, radius: number = CARVE.bullet.radius): CarveView => ({ ax, ay, bx, by, radius, fill: 0 });

/** Light reaching (x, y, z) from `l` through `smokes`, as the GPU reads it. */
const T = (l: SmokeLitLight, smokes: SmokeView[], x: number, y: number, z = 0): number => rowTransmit(l, smokes, smokeMask(l, smokes), 0, x, y, z);

describe("light through smoke (client/smoke-light.ts)", () => {
  test("clear air lets every light through; a light that touches no cloud carries no smoke rows", () => {
    const l = flashlight(-10, 0);
    expect(T(l, [], 3, 0)).toBe(1);
    // 30 m off, a cloud is out of the flashlight's reach.
    expect(smokeMask(l, [cloud(25, 0)])).toBe(0);
    expect(T(l, [cloud(25, 0)], 3, 0)).toBe(1);
  });

  test("a flashlight through a cloud: bright at the rim, gone past the heart, nothing on the far side", () => {
    const c = [cloud()];
    const l = flashlight(-R - 1, 0);
    // Entering the rim, most of it is still there; half way to the heart, little; beyond, nothing.
    expect(T(l, c, -R + 0.3, 0, 0.5)).toBeGreaterThan(0.85);
    expect(T(l, c, -R * 0.5, 0, 0.5)).toBeLessThan(0.2);
    expect(T(l, c, 0, 0, 0.5)).toBeLessThan(0.01);
    expect(T(l, c, R + 1, 0)).toBeLessThan(1e-4);
    // Along the beam it only ever falls.
    let last = 1;
    for (let x = -R - 1; x <= R + 2; x += 0.1) {
      const t = T(l, c, x, 0, 0.3);
      expect(t).toBeLessThanOrEqual(last + 1e-6);
      last = t;
    }
  });

  test("the rows' reading agrees with the exact integral of the same smoke", () => {
    const c = [cloud(0, 0), cloud(4, 2.5, [tunnel(-4, 1, 4, -1)], 0.8)];
    const l = flashlight(-6, 0.5, 1, 0.1);
    const mask = smokeMask(l, c);
    let worst = 0;
    for (let i = 0; i < 400; i++) {
      const a = (i * 2.399) % (Math.PI * 2);
      const r = 0.3 + ((i * 0.618) % 1) * 12;
      const x = l.x + Math.cos(a) * r;
      const y = l.y + Math.sin(a) * r;
      const z = (i % 5) * 0.5;
      const row = rowTransmit(l, c, mask, 0, x, y, z);
      const exact = transmit(pathDepth(l, c, mask, 0, x, y, z));
      worst = Math.max(worst, Math.abs(row - exact));
    }
    expect(worst).toBeLessThan(0.06);
  });

  test("a fresh bullet tunnel down the beam lets the light through; refilled, it is dark again", () => {
    const l = flashlight(-R - 1, 0);
    const fresh = [cloud(0, 0, [tunnel(-R, 0, R, 0)])];
    expect(T(l, fresh, R + 1, 0, 1.2)).toBeGreaterThan(0.8);
    // A metre beside the tunnel the smoke still stops it.
    expect(T(l, fresh, R + 1, 1.2, 1.2)).toBeLessThan(1e-3);
    // Closing: a thinner hole passes less; filled (radius 0), none.
    const closing = [cloud(0, 0, [tunnel(-R, 0, R, 0, 0.12)])];
    expect(T(l, closing, R + 1, 0.25, 1.2)).toBeLessThan(T(l, fresh, R + 1, 0.25, 1.2) * 0.5);
    expect(T(l, [cloud(0, 0, [tunnel(-R, 0, R, 0, 0)])], R + 1, 0, 1.2)).toBeCloseTo(T(l, [cloud()], R + 1, 0, 1.2), 10);
  });

  test("a tunnel across the beam is a gap in the smoke: more light behind it, still dark past the heart", () => {
    const l = flashlight(-R - 1, 0);
    const across = [cloud(0, 0, [tunnel(-1.8, -R, -1.8, R)])];
    expect(T(l, across, -1, 0)).toBeGreaterThan(T(l, [cloud()], -1, 0) * 5);
    expect(T(l, across, 1.5, 0)).toBeLessThan(1e-3);
  });

  test("a tunnel dug from inside the cloud stays shut round its shooter, for his light too", () => {
    // Fired from the heart, east to the rim: his flashlight keeps little of its light down his own tunnel.
    const own = [cloud(0, 0, [tunnel(0, 0, R, 0)])];
    const l = flashlight(0.05, 0);
    const down = T(l, own, R + 1, 0, 1.2);
    expect(down).toBeLessThan(0.3);
    expect(down).toBeGreaterThan(T(l, [cloud()], R + 1, 0, 1.2) * 100);
  });

  test("an HE's hole clears the heart for light as for sight", () => {
    const blast = [cloud(0, 0, [{ ax: 0, ay: 0, bx: 0, by: 0, radius: CARVE.blast.radius, fill: 0 }])];
    expect(T(flashlight(-R - 1, 0), blast, R + 1, 0)).toBeGreaterThan(0.9);
  });

  test("a lamp above the smoke lights the cloud's top, and reaches the floor under it only through the column", () => {
    const c = [cloud()];
    const street = lamp(0.4, 0, 5.0, 14);
    // The top of the layer, straight under the lamp: clear; the floor under the heart: the whole column.
    expect(T(street, c, 0, 0, VEIL.top + 0.05)).toBe(1);
    const floor = T(street, c, 0, 0.3, 0);
    expect(floor).toBeLessThan(transmit(VEIL.full * 0.9));
    expect(floor).toBeGreaterThan(transmit(VEIL.full + (VEIL.top - VEIL.full)) * 0.2);
    // The floor well beside the cloud, the path passing over its rim above the smoke: all of it; nearer,
    // the path grazes the cloud's thin upper band on the way down.
    expect(T(street, c, 0.4, R + 6, 0)).toBe(1);
    const near = T(street, c, 0.4, R + 2.5, 0);
    expect(near).toBeGreaterThan(0.5);
    expect(near).toBeLessThan(1);
  });

  test("a cloud stops light a little way in whichever side the light comes from: a lamp inside it lights a small ball", () => {
    const c = [cloud()];
    const inside = lamp(0, 0, 1.8, 4.6);
    expect(T(inside, c, 0.2, 0, 1.6)).toBeGreaterThan(0.3);
    expect(T(inside, c, 1.5, 0, 0)).toBeLessThan(0.01);
    expect(T(inside, c, 0, 2.5, 0)).toBeLessThan(1e-3);
  });

  test("a thinning cloud stops less", () => {
    const l = flashlight(-R - 1, 0);
    expect(T(l, [cloud(0, 0, [], 0.3)], -R * 0.5, 0)).toBeGreaterThan(T(l, [cloud()], -R * 0.5, 0));
  });
});

describe("which lights carry smoke rows (per-light culling on the CPU)", () => {
  test("a light whose reach misses every cloud is left alone; one inside a cloud or reaching one is marked", () => {
    const smokes = [cloud(0, 0), cloud(30, 0)];
    expect(smokeMask(lamp(-10, 0, 1.8, 4.6), smokes)).toBe(0);
    expect(smokeMask(lamp(0.5, 0.5, 1.8, 4.6), smokes)).toBe(1);
    expect(smokeMask(lamp(-7, 0, 1.8, 4.6), smokes)).toBe(1);
    expect(smokeMask(lamp(15, 0, 2, 14), smokes)).toBe(3);
  });

  test("a cone aimed away from the cloud is left alone; aimed past its edge, it is marked", () => {
    const smokes = [cloud(0, 0)];
    expect(smokeMask(flashlight(-6, 0, -1, 0), smokes)).toBe(0);
    expect(smokeMask(flashlight(-6, 0, 0, 1), smokes)).toBe(0);
    expect(smokeMask(flashlight(-6, 0, 1, 0), smokes)).toBe(1);
    // Aimed 50° off the cloud's centre: the cone (24°) still reaches the disc (35° wide from 6 m).
    expect(smokeMask(flashlight(-6, 0, Math.cos(0.87), Math.sin(0.87)), smokes)).toBe(1);
    expect(smokeMask(flashlight(-6, 0, Math.cos(1.2), Math.sin(1.2)), smokes)).toBe(0);
    // Standing inside the cloud, any aim.
    expect(smokeMask(flashlight(1, 0, -1, 0), smokes)).toBe(1);
  });

  test("gone and unborn clouds light nothing up", () => {
    expect(smokeMask(lamp(0, 0, 1.8), [{ x: 0, y: 0, radius: 0, density: 1 }, { x: 0, y: 0, radius: 3, density: 0 }])).toBe(0);
  });

  test("markSmokeLights marks each light, counts them, and takes the highest ground their clouds stand on", () => {
    const smokes = [cloud(0, 0), cloud(12, 0)];
    const lights: (SmokeLitLight & SmokeMarked)[] = [{ ...lamp(-1, 0, 1.8) }, { ...lamp(40, 0, 1.8) }, { ...lamp(6, 0, 2, 14) }];
    const ground = { groundAt: (x: number) => (x > 6 ? 0.95 : 0) };
    expect(markSmokeLights(lights, smokes, ground)).toBe(2);
    expect(lights.map((l) => l.smokeMask)).toEqual([1, 0, 3]);
    expect(lights.map((l) => l.smokeGround)).toEqual([0, 0, 0.95]);
    expect(markSmokeLights(lights, [], ground)).toBe(0);
    expect(lights.every((l) => l.smokeMask === 0)).toBe(true);
  });
});

describe("the smoke row's layout", () => {
  test("a ray that meets no cloud is all zeros; one that does starts where it enters and ends where it leaves (or at the light's reach)", () => {
    const smokes = [cloud()];
    const l = flashlight(-6, 0);
    expect([...smokeRow(l, smokes, 1, 0, 1)]).toEqual(new Array(ROW_FLOATS).fill(0));
    const row = smokeRow(l, smokes, 1, 1, 0);
    expect(row[0]).toBeCloseTo(6 - R, 5);
    expect(row[1]).toBeCloseTo(6 + R, 5);
    // Monotonic, and the whole chord's smoke at the end: the profile's integral across a diameter.
    for (let k = 3; k < ROW_FLOATS; k++) expect(row[k]!).toBeGreaterThanOrEqual(row[k - 1]!);
    expect(row[ROW_FLOATS - 1]).toBeGreaterThan(R * 1.4);
    expect(row[ROW_FLOATS - 1]).toBeLessThan(R * 1.6);
    const short = smokeRow({ ...l, radius: 7 }, smokes, 1, 1, 0);
    expect(short[1]).toBeCloseTo(7, 5);
  });

  test("rowDepth counts the full layer whole, the fading band in part, nothing above it, and follows the path's slope", () => {
    // One metre of smoke per metre of the level ray (density 1), at the row's own steps.
    const row = [0, 6, ...Array.from({ length: SMOKE_LIGHT.samples }, (_, k) => 6 * rowStep(k + 1))];
    // Level at 1.3 m: the level integral.
    expect(rowDepth(row, 3, 1.3, 1.3, 0)).toBeCloseTo(3, 6);
    // Level above the top: none.
    expect(rowDepth(row, 3, VEIL.top + 0.1, VEIL.top + 0.1, 0)).toBe(0);
    // In the fading band: SMOKE_LIGHT.fade of it.
    expect(rowDepth(row, 3, 2.3, 2.3, 0)).toBeCloseTo(3 * SMOKE_LIGHT.fade, 6);
    // Down a slope from 1.3 m to the floor: the same level integral times the path's slope.
    expect(rowDepth(row, 3, 1.3, 0, 0)).toBeCloseTo(3 * Math.hypot(3, 1.3) / 3, 6);
    // A cloud on a crate top: the layer starts there.
    expect(rowDepth(row, 3, 2.3, 2.3, 0.95)).toBeCloseTo(3, 6);
  });
});

describe("the smoke's own glow", () => {
  test("the light on the smoke itself fades slower than the beam, and never brightens with depth", () => {
    expect(glowTransmit(0)).toBe(1);
    let last = 1;
    for (let d = 0.05; d < 8; d += 0.05) {
      const g = glowTransmit(d);
      expect(g).toBeGreaterThanOrEqual(transmit(d));
      expect(g).toBeLessThanOrEqual(last + 1e-12);
      last = g;
    }
    // A metre of full smoke in: the beam is nearly gone, the smoke there still glows with its scattered light.
    expect(transmit(1)).toBeLessThan(0.1);
    expect(glowTransmit(1)).toBeGreaterThan(transmit(1) * 2);
    expect(glowTransmit(6)).toBeLessThan(0.05);
  });

  test("the glow saturates softly: itself when faint, never past glowMax", () => {
    expect(glowKnee(0.05)).toBeCloseTo(0.05, 3);
    expect(glowKnee(SMOKE_LIGHT.glowMax)).toBeCloseTo(SMOKE_LIGHT.glowMax / Math.SQRT2, 6);
    expect(glowKnee(1000)).toBeLessThan(SMOKE_LIGHT.glowMax);
    let last = 0;
    for (let l = 0.1; l < 20; l += 0.1) {
      expect(glowKnee(l)).toBeGreaterThan(last);
      last = glowKnee(l);
    }
  });
});

describe("the GLSL twin and the frame", () => {
  test("the rows sit above the occlusion rows, three texels per light: s0, s1 and ten steps", () => {
    expect(SMOKE_ROW0).toBe(OCC_ROWS);
    expect(SHARED_EYE_ROW0).toBe(OCC_ROWS + SMOKE_ROW_TEXELS * MAX_LIGHTS);
    expect(OCC_TEX_ROWS).toBe(SHARED_EYE_ROW0 + MAX_SHARED_EYES);
    expect(ROW_FLOATS).toBe(SMOKE_ROW_TEXELS * 4);
    expect(SMOKE_LIGHT.samples + 2).toBe(ROW_FLOATS);
  });

  test("the shaders carry the same numbers and the same rules", () => {
    for (const [chunk, name, v] of [
      [SMOKE_LIGHT_READ, "SL_K", SMOKE_LIGHT.extinction],
      [SMOKE_LIGHT_READ, "SL_SPREAD", SMOKE_LIGHT.spread],
      [SMOKE_LIGHT_READ, "SL_FULL", VEIL.full],
      [SMOKE_LIGHT_READ, "SL_TOP", VEIL.top],
      [SMOKE_LIGHT_READ, "SL_FADE", SMOKE_LIGHT.fade],
      [SMOKE_LIGHT_READ, "SL_DIFFUSE", SMOKE_LIGHT.diffuse],
      [SMOKE_LIGHT_READ, "SL_DIFFUSE_K", SMOKE_LIGHT.extinction / SMOKE_LIGHT.diffuseReach],
      [SMOKE_LIGHT_ROWS, "SL_SPREAD", SMOKE_LIGHT.spread],
      [SMOKE_LIGHT_GLOW, "SL_GLOW_MAX", SMOKE_LIGHT.glowMax],
      [SMOKE_LIGHT_GLOW, "SL_GLOW_Z", VEIL.full],
    ] as const) {
      expect(chunk).toContain(`#define ${name} ${v.toFixed(4)}`);
    }
    expect(SMOKE_LIGHT_ROWS).toContain(`#define SL_SAMPLES ${SMOKE_LIGHT.samples}`);
    expect(SMOKE_LIGHT_ROWS).toContain(`#define SL_SUBSTEPS ${SMOKE_LIGHT.substeps}`);
    expect(SMOKE_LIGHT_READ).toContain(`#define SL_TEX_ROWS ${OCC_TEX_ROWS.toFixed(1)}`);
    // The reader takes the steps as x·√x (slStepAt) and inverts them with f^(2/3): a spread of 1.5.
    expect(SMOKE_LIGHT.spread).toBe(1.5);
    expect(SMOKE_LIGHT_READ).toContain("return x * sqrt(x);");
    // The occlusion pass writes the rows; every lit surface reads them; the veil's holes are the same.
    expect(OCCLUSION_FS).toContain("smokeRowTexel(i, j - i * SL_TEXELS, d)");
    expect(SMOKE_LIGHT_ROWS).toContain("carveRoot(k, q)");
    expect(LIGHTING).toContain("if (smoky) fall *= lightSmoke(i, P) * gLightVeil;");
  });

  test("the lean program copies leave the light crossing smoke out; the renderer draws them only while no light crosses smoke", async () => {
    expect(withoutWeather("#version 300 es\nvoid main() {}").split("\n").slice(1, 3)).toEqual(["#define NO_WEATHER", "#define NO_SMOKE_LIGHT"]);
    expect(SCENE_CLEAR_FS).toContain("#define NO_SMOKE_LIGHT");
    expect(SCENE_FS).not.toContain("#define NO_SMOKE_LIGHT");
    expect(lightsCrossSmoke([{}, { smokeMask: 0 }])).toBe(false);
    expect(lightsCrossSmoke([{}, { smokeMask: 2 }])).toBe(true);
    const occlusion = await Bun.file(new URL("../src/render/occlusion.ts", import.meta.url)).text();
    expect(occlusion).toContain("if (!lightsCrossSmoke(view.lights) && !hasShared) gl.viewport(0, 0, OCC_ANGLES, OCC_ROWS);");
  });

  test("packFrame hands each light's smoke rows, clouds and ground to the shaders, and counts them", () => {
    const view = {
      time: 0,
      dt: 0,
      camera: { x: 0, y: 0, viewHeight: 15, height: 20 },
      sky: { sunDir: [0, 0, 1], sunColor: [1, 1, 1], sunSoftness: 1, skyColor: [0, 0, 0], groundColor: [0, 0, 0], coveredAmbient: 0, aoStrength: 0, timeOfDay: 0, windX: 0, windY: 0, gust: 0, heat: 0 },
      fog: { enabled: 0, eyeX: 0, eyeY: 0, eyeZ: 1.6, outsideDim: 0, desaturate: 0, cool: 0, aim: 0, focusCos: 0, focusDim: 0 },
      lights: [
        { x: 1, y: 2, z: 1.3, color: [1, 1, 1], radius: 14, coneX: 1, coneY: 0, coneInner: 0.98, coneOuter: 0.91, shadowRow: 1, smokeMask: 5, smokeGround: 0.95 },
        { x: 9, y: 9, z: 1.8, color: [1, 1, 1], radius: 4, coneX: 1, coneY: 0, coneInner: -2, coneOuter: -2, shadowRow: 2 },
      ],
      shocks: [],
      smokes: [],
      entities: [],
      glow: { count: 0, data: new Float32Array(0) },
      lit: { count: 0, data: new Float32Array(0) },
      decals: [],
      clearDecals: false,
      post: createPost(),
    } as unknown as FrameView;
    const d = new Float32Array(UBO_FLOATS);
    packFrame(view, d, { width: 1280, height: 720, mapW: 64, mapH: 48 });
    expect([...d.subarray(UBO_OFFSET.uLightD, UBO_OFFSET.uLightD + 4)]).toEqual([Math.fround(LIGHT_FALLOFF), 1, Math.fround(0.95), 5]);
    expect([...d.subarray(UBO_OFFSET.uLightD + 4, UBO_OFFSET.uLightD + 8)]).toEqual([Math.fround(LIGHT_FALLOFF), 0, 0, 0]);
    expect(d[UBO_OFFSET.uSmokeLit]).toBe(1);
  });

  test("the FrameBuilder marks the lights that cross the frame's smoke, and only those", () => {
    const map = { w: 64, h: 48, groundAt: () => 0 };
    const smokes = [{ id: 1, x: 10, y: 10, age: 5, duration: 15, radius: 3.5, carves: [] }];
    const camera = new Camera();
    camera.snap(10, 10);
    const ctx = { sim: { world: { sightBlockers: () => smokes }, map }, camera, aspect: () => 16 / 9, glow: new Particles(4), lit: new Particles(4) } as unknown as ClientContext;
    const lamps = {
      name: "lamps",
      draw: (_c: ClientContext, _f: FrameInfo, out: DrawLists) => {
        out.lights.add({ x: 5, y: 10, z: 1.3, color: [1, 1, 1], radius: 14, cone: { x: 1, y: 0, inner: 0.98, outer: 0.91 }, shadows: true });
        out.lights.add({ x: 5, y: 10, z: 1.3, color: [1, 1, 1], radius: 14, cone: { x: -1, y: 0, inner: 0.98, outer: 0.91 }, shadows: true });
        out.lights.add({ x: 20, y: 16, z: 1.8, color: [1, 1, 1], radius: 3.5 });
      },
    };
    const frameInfo = { dt: 1 / 60, realDt: 1 / 60, time: 1, alpha: 0, ticks: 1, interp: new Interpolator(), aim: { x: 0, y: 0 } } as FrameInfo;
    const view = new FrameBuilder(createPost()).build(ctx, frameInfo, [lamps]);
    expect(view.lights.map((l) => l.smokeMask)).toEqual([1, 0, 0]);
  });
});
