import { describe, expect, test } from "bun:test";
import { FRAME_BLOCK_GLSL, LIGHT_FALLOFF, MAX_LIGHTS, MAX_SHOCKS, MAX_SMOKES, packFrame, UBO_FLOATS, UBO_OFFSET } from "../src/render/frame-uniforms";
import type { FrameView } from "../src/render/frame";
import { buildDistances, packTiles, WALLDIST_MAX, WALLDIST_RES } from "../src/render/level-textures";
import { MAX_SMOKES as SIM_MAX_SMOKES } from "../src/sim/smoke-clouds";
import { parseMap } from "../src/sim/map-parser";
import { HEIGHT_UNITS_PER_METRE, SOLID_HEIGHT } from "../src/sim/map-types";
import { skyAt, TIME_PRESETS } from "../src/client/sky";
import { createPost } from "../src/client/post";

function view(): FrameView {
  return {
    time: 3.5,
    dt: 1 / 60,
    camera: { x: 10, y: 5, viewHeight: 15, height: 20.4 },
    sky: skyAt(TIME_PRESETS.golden),
    fog: { enabled: 1, eyeX: 1, eyeY: 2, eyeZ: 1.6, outsideDim: 0.5, desaturate: 0.6, cool: 0.4, aim: 0.3, focusCos: 0.26, focusDim: 0.2 },
    lights: [{ x: 4, y: 6, z: 2, color: [1, 0.5, 0.25], radius: 5, coneX: 1, coneY: 0, coneInner: -2, coneOuter: -2, shadowRow: 1 }],
    shocks: [{ x: 7, y: 8, radius: 2, width: 0.4, strength: 0.3, kind: 0 }],
    smokes: [{ x: 9, y: 3, radius: 3.5, density: 0.75 }],
    entities: [],
    glow: { count: 0, data: new Float32Array(0) },
    lit: { count: 0, data: new Float32Array(0) },
    decals: [],
    clearDecals: false,
    post: createPost(),
  };
}

describe("frame uniform block", () => {
  test("is all vec4s, sized for 16 lights, 8 shocks and 16 smokes, and fits WebGL2's minimum UBO size", () => {
    expect(UBO_FLOATS % 4).toBe(0);
    expect(UBO_FLOATS * 4).toBeLessThanOrEqual(16384);
    expect(UBO_OFFSET.uLightB - UBO_OFFSET.uLightA).toBe(MAX_LIGHTS * 4);
    expect(UBO_OFFSET.uShockB - UBO_OFFSET.uShockA).toBe(MAX_SHOCKS * 4);
    expect(UBO_OFFSET.uSmoke - UBO_OFFSET.uShockB).toBe(MAX_SHOCKS * 4);
    expect(UBO_OFFSET.uWorld - UBO_OFFSET.uSmoke).toBe(MAX_SMOKES * 4);
  });

  test("the eye's row reads every smoke cloud the sim keeps (fog of war = bots' sight)", () => {
    expect(MAX_SMOKES).toBe(SIM_MAX_SMOKES);
  });

  test("the layout keeps the M0 offsets (append-only: moving a field breaks every shader track)", () => {
    expect(UBO_OFFSET.uCam).toBe(0);
    expect(UBO_OFFSET.uEnv).toBe(10 * 4);
    expect(UBO_OFFSET.uLightA).toBe(11 * 4);
    expect(UBO_OFFSET.uShockA).toBe((11 + 3 * MAX_LIGHTS) * 4);
  });

  test("the GLSL block declares every field in layout order", () => {
    const names = Object.keys(UBO_OFFSET);
    let at = -1;
    for (const name of names) {
      const i = FRAME_BLOCK_GLSL.indexOf(`vec4 ${name}`);
      expect(i).toBeGreaterThan(at);
      at = i;
    }
    expect(FRAME_BLOCK_GLSL).toContain("uLightA[MAX_LIGHTS]");
    expect(FRAME_BLOCK_GLSL).toContain("uShockB[MAX_SHOCKS]");
    expect(FRAME_BLOCK_GLSL).toContain("uSmoke[MAX_SMOKES]");
    for (const [define, n] of [["MAX_LIGHTS", MAX_LIGHTS], ["MAX_SHOCKS", MAX_SHOCKS], ["MAX_SMOKES", MAX_SMOKES]] as const) {
      expect(FRAME_BLOCK_GLSL).toContain(`#define ${define} ${n}`);
    }
  });

  test("packFrame writes camera, sun, lights and shocks where the shaders read them", () => {
    const d = new Float32Array(UBO_FLOATS);
    const v = view();
    packFrame(v, d, { width: 1600, height: 900, mapW: 41, mapH: 21 });
    const at = (name: keyof typeof UBO_OFFSET, i = 0) => [...d.subarray(UBO_OFFSET[name] + i * 4, UBO_OFFSET[name] + i * 4 + 4)];
    expect(at("uCam")[0]).toBeCloseTo(10, 5);
    expect(at("uCam")[3]).toBeCloseTo(7.5, 5);
    expect(at("uCam")[2]).toBeCloseTo(7.5 * (1600 / 900), 4);
    expect(at("uCam2")).toEqual([Math.fround(20.4), 3.5, 41, 21]);
    expect(at("uCam3")[1]).toBe(0); // LOOP_ZERO must stay zero
    expect(at("uCam3")[2]).toBe(1);
    expect(at("uCam3")[3]).toBe(1);
    expect(at("uSunDir")[3]).toBe(18);
    expect(at("uLightA", 0)).toEqual([4, 6, 2, 5]);
    expect(at("uLightB", 0)).toEqual([1, 0.5, 0.25, 1]);
    // A light's own falloff (fix round), LIGHT_FALLOFF when it names none.
    expect(at("uLightD", 0)[0]).toBeCloseTo(LIGHT_FALLOFF, 6);
    v.lights = [{ ...v.lights[0]!, falloff: 0.05 }];
    packFrame(v, d, { width: 1600, height: 900, mapW: 41, mapH: 21 });
    expect(at("uLightD", 0)[0]).toBeCloseTo(0.05, 6);
    expect(at("uShockA", 0)).toEqual([7, 8, 2, Math.fround(0.3)]);
    // A whole ring names no fan; one cut down to a fan: the way it points, over the cosine of its half angle.
    expect(at("uShockB", 0)).toEqual([Math.fround(0.4), 0, 0, 0]);
    v.shocks = [{ ...v.shocks[0]!, angle: Math.PI / 2, arc: Math.PI / 3 }];
    packFrame(v, d, { width: 1600, height: 900, mapW: 41, mapH: 21 });
    expect(at("uShockB", 0)[2]).toBeCloseTo(0, 5);
    expect(at("uShockB", 0)[3]).toBeCloseTo(2, 5);
    expect(at("uEye")).toEqual([1, 2, Math.fround(1.6), 1]);
    expect(at("uFog2")[2]).toBe(1); // smoke count
    expect(at("uSmoke", 0)).toEqual([9, 3, 3.5, 0.75]);
  });

  test("more lights than the budget are dropped, not overflowed", () => {
    const d = new Float32Array(UBO_FLOATS);
    const v = view();
    v.lights = Array.from({ length: MAX_LIGHTS + 9 }, () => v.lights[0]!);
    packFrame(v, d, { width: 100, height: 100, mapW: 4, mapH: 4 });
    expect(d[UBO_OFFSET.uCam3 + 2]).toBe(MAX_LIGHTS);
  });
});

describe("level textures", () => {
  const map = parseMap({ id: "t", name: "t", map: ["A.n#H", ".-.#."] });

  test("tile heights are stored exactly in 1/80 m", () => {
    const out = new Uint8Array(map.w * map.h * 4);
    packTiles(map, out);
    const heightAt = (x: number, y: number) => out[(y * map.w + x) * 4]! / HEIGHT_UNITS_PER_METRE;
    expect(heightAt(0, 0)).toBe(0);
    expect(heightAt(2, 0)).toBe(SOLID_HEIGHT[1]!);
    expect(heightAt(3, 0)).toBe(SOLID_HEIGHT[2]!);
    expect(heightAt(4, 0)).toBe(SOLID_HEIGHT[3]!);
  });

  test("wall distance is 0 inside solids, grows away from them, and marks covered tiles", () => {
    const map = parseMap({ id: "d", name: "d", map: ["A......", "..n..#.", ".......", ".-.....", "......."] });
    const R = WALLDIST_RES;
    const W = map.w * R;
    const out = new Uint8Array(W * map.h * R * 4);
    buildDistances(map, out);
    const texel = (x: number, y: number, c: number) => out[((Math.floor(y * R) * W + Math.floor(x * R)) * 4) + c]! / 255;
    expect(texel(2.5, 1.5, 0)).toBe(0);
    // The texel centre at x = 1.5625 is 0.4375 from the low wall at x = 2.
    expect(texel(1.5, 1.5, 0) * WALLDIST_MAX).toBeCloseTo(0.4375, 2);
    // G: distance to wall-height solids ignores the low wall (the map edge is 1.56 away).
    expect(texel(1.5, 1.5, 1) * WALLDIST_MAX).toBeGreaterThan(1.2);
    expect(texel(4.5, 1.5, 1) * WALLDIST_MAX).toBeCloseTo(0.4375, 2);
    // A: inside the covered tile is below 0.5, far outside above.
    expect(texel(1.5, 3.5, 3)).toBeLessThan(0.5);
    expect(texel(5.5, 1.5, 3)).toBeGreaterThan(0.5);
  });

  test("pillars inside an arcade are not open sky: the floor beside them stays fully roofed", () => {
    // An arcade row: covered paving with a wall pillar in the middle, open sand beyond both ends.
    const map = parseMap({ id: "arc", name: "arc", map: ["A........", "..---#---", "..-------", "........."] });
    const R = WALLDIST_RES;
    const W = map.w * R;
    const out = new Uint8Array(W * map.h * R * 4);
    buildDistances(map, out);
    const alpha = (x: number, y: number) => out[(Math.floor(y * R) * W + Math.floor(x * R)) * 4 + 3]! / 255;
    // Right against the pillar's west and south faces: still deep under the roof (coveredAt needs < 0.47).
    expect(alpha(4.97, 1.5)).toBeLessThan(0.4);
    expect(alpha(5.5, 2.03)).toBeLessThan(0.4);
    // The open ends of the arcade are soft edges; the sand outside is open.
    expect(alpha(2.03, 2.5)).toBeGreaterThan(0.4);
    expect(alpha(5.5, 3.6)).toBeGreaterThan(0.53);
  });
});

describe("sky", () => {
  test("the sun direction is a unit vector above the horizon at every hour", () => {
    for (let h = 0; h < 24; h += 0.5) {
      const s = skyAt(h);
      expect(Math.hypot(...s.sunDir)).toBeCloseTo(1, 6);
      expect(s.sunDir[2]).toBeGreaterThan(0);
    }
  });

  test("golden hour is low (about 22°) and warm; noon is high", () => {
    const g = skyAt(TIME_PRESETS.golden);
    expect(Math.asin(g.sunDir[2]) * (180 / Math.PI)).toBeCloseTo(22, 3);
    expect(g.sunColor[0]).toBeGreaterThan(g.sunColor[2]);
    expect(skyAt(TIME_PRESETS.noon).sunDir[2]).toBeGreaterThan(0.9);
  });
});
