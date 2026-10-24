import { describe, expect, test } from "bun:test";
import { CASTER_BINS, CASTER_GRID_W, casterGrid } from "../src/render/caster-bins";
import type { CameraView, LightView } from "../src/render/frame";
import { MAX_LIGHTS, MAX_SMOKE_LIGHTS, PLAY_LIGHTS, packFrame, UBO_FLOATS, UBO_OFFSET } from "../src/render/frame-uniforms";
import { skyAt, TIME_PRESETS } from "../src/client/sky";
import { QUALITY } from "../src/client/quality";
import { FrameBuilder } from "../src/client/frame-builder";
import { createPost } from "../src/client/post";
import { LIGHT_BIN_SLOTS, LIGHT_NONE, packLightBins } from "../src/render/light-bins";

/** A cell's lights as the shaders read them (glsl/common.ts lightBin). */
function cellList(d: Float32Array, at: number, cell: number): number[] {
  const out: number[] = [];
  for (let s = 0; s < LIGHT_BIN_SLOTS; s++) {
    const i = (Math.round(d[at + cell * 4 + Math.floor(s / 4)]!) >> (6 * (s % 4))) & 63;
    if (i >= LIGHT_NONE) break;
    out.push(i);
  }
  return out;
}

let seed = 5;
const rand = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** A spectator's widest view, and every lamp of a town's walls in it: more than the play view's sixteen. */
const cam: CameraView = { x: 60, y: 40, viewHeight: 44, height: 20 };
const aspect = 16 / 9;
const lamp = (x: number, y: number, radius = 5): LightView => ({ x, y, z: 2.4, color: [2, 2, 2], radius, coneX: 1, coneY: 0, coneInner: -2, coneOuter: -2, shadowRow: -1 });
const town = (): LightView[] => Array.from({ length: MAX_LIGHTS }, () => lamp(22 + rand() * 76, 19 + rand() * 42, 3 + rand() * 5));

describe("the lights binned over the view", () => {
  test("every point of a zoomed-out view finds in its cell each of the frame's lights that reaches it", () => {
    const lights = town();
    const grid = casterGrid(cam, aspect);
    const d = new Float32Array(CASTER_BINS * 4);
    packLightBins(d, 0, lights, lights.length, grid);
    let checked = 0;
    for (let n = 0; n < 4000; n++) {
      const x = cam.x + (rand() - 0.5) * cam.viewHeight * aspect;
      const y = cam.y + (rand() - 0.5) * cam.viewHeight;
      const list = cellList(d, 0, Math.floor((y - grid[1]) / grid[3]) * CASTER_GRID_W + Math.floor((x - grid[0]) / grid[2]));
      if (list.length === LIGHT_BIN_SLOTS) continue;
      for (let i = 0; i < lights.length; i++) {
        if (Math.hypot(lights[i]!.x - x, lights[i]!.y - y) > lights[i]!.radius) continue;
        expect(list).toContain(i);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });

  test("a cell more lights reach than it has room for keeps the first, the most important", () => {
    const lights = Array.from({ length: LIGHT_BIN_SLOTS + 6 }, (_, i) => lamp(60 + i * 0.01, 40, 4));
    const d = new Float32Array(CASTER_BINS * 4);
    const grid = casterGrid(cam, aspect);
    packLightBins(d, 0, lights, lights.length, grid);
    const cell = Math.floor((40 - grid[1]) / grid[3]) * CASTER_GRID_W + Math.floor((60 - grid[0]) / grid[2]);
    expect(cellList(d, 0, cell)).toEqual(Array.from({ length: LIGHT_BIN_SLOTS }, (_, i) => i));
  });

  test("the frame block carries them all, in its 16 KB, and only the first lights may cross smoke", () => {
    expect(UBO_FLOATS * 4).toBeLessThanOrEqual(16384);
    const lights = town().map((l) => ({ ...l, smokeMask: 1 }));
    const view = { camera: cam, lights, sky: skyAt(TIME_PRESETS.golden), fog: { enabled: 0 }, smokes: [], shocks: [], post: {} } as unknown as Parameters<typeof packFrame>[0];
    const d = new Float32Array(UBO_FLOATS);
    packFrame(view, d, { width: 1600, height: 900, mapW: 120, mapH: 80 });
    expect(d[UBO_OFFSET.uCam3 + 2]).toBe(MAX_LIGHTS);
    expect(d[UBO_OFFSET.uLightD + (MAX_SMOKE_LIGHTS - 1) * 4 + 1]).toBe(1);
    expect(d[UBO_OFFSET.uLightD + MAX_SMOKE_LIGHTS * 4 + 1]).toBe(0);
    const listed = new Set<number>();
    for (let cell = 0; cell < CASTER_BINS; cell++) for (const i of cellList(d, UBO_OFFSET.uLightBins, cell)) listed.add(i);
    expect(listed.size).toBe(MAX_LIGHTS);
  });

  test("the play view carries no more lights than a cell lists, so no cell drops one at its square edge", () => {
    expect(PLAY_LIGHTS).toBeLessThanOrEqual(LIGHT_BIN_SLOTS);
    for (const q of Object.values(QUALITY)) expect(q.lights).toBeLessThanOrEqual(LIGHT_BIN_SLOTS);
    expect(new FrameBuilder(createPost()).lightBudget).toBeLessThanOrEqual(LIGHT_BIN_SLOTS);
  });
});
