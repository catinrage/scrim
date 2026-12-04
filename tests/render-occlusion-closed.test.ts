/**
 * The occlusion rows fail closed (defect E1; plan principle 7: the fog of war fails closed). The rows are what stops
 * a light at a wall and what the fog of war hides by. They used to start as "nothing in the way" (OCC_FAR), so while
 * the pass that draws them could not draw, every light shone through the walls and the fog hid nothing. Now they
 * read "everything blocked" (OCC_BLOCKED) until the pass has drawn them, and whenever it cannot.
 */
import { describe, expect, test } from "bun:test";
import { rowSeesAt } from "../src/client/sight";
import type { FrameView } from "../src/render/frame";
import type { Program } from "../src/render/gl";
import { OCCLUSION_FS } from "../src/render/glsl/occlusion";
import type { LevelTextures } from "../src/render/level-textures";
import { OcclusionMap } from "../src/render/occlusion";
import { OCC_ANGLES, OCC_BLOCKED, OCC_FAR, OCC_ROWS } from "../src/render/occlusion-layout";
import type { ProgramBuild } from "../src/render/program-builds";
import type { ProgramRegistry } from "../src/render/renderer-programs";
import { EYE_HEIGHT } from "../src/sim/types";
import { fakeGl, fakeRenderer, pumpToIdle, type FakeGl, type GlCall } from "./fake-gl";

const VIEW = { lights: [] } as unknown as FrameView;
const LEVEL = { tiles: { tiles: true } } as unknown as LevelTextures;

/** An occlusion map over a recording GL; `usable` false: its program failed to build or to draw (it has none). */
function occlusion(usable = true) {
  const fake = fakeGl();
  const used = { program: "occlusion" };
  const program = { use: () => fake.gl.useProgram(used as unknown as WebGLProgram) } as unknown as Program;
  const requests: unknown[][] = [];
  const registry: ProgramRegistry = {
    request: (...args) => {
      requests.push(args);
      return { program: usable ? program : null } as unknown as ProgramBuild<Program>;
    },
  };
  const map = new OcclusionMap(fake.gl, registry);
  return { fake, map, requests, used };
}

const clearsOf = (_fake: FakeGl, calls: readonly GlCall[]): unknown[][] => calls.filter((c) => c.name === "clearColor").map((c) => [...c.args]);
const BLOCKED = [OCC_BLOCKED, OCC_BLOCKED, OCC_BLOCKED, 0];

describe("the occlusion rows fail closed", () => {
  test("blocked means nothing is seen or lit past the origin's own spot", () => {
    expect(OCC_BLOCKED).toBe(0);
    const row = new Float32Array(OCC_ANGLES * 4).fill(OCC_BLOCKED);
    for (let a = -Math.PI; a < Math.PI; a += 0.37) {
      for (const dist of [0.1, 0.5, 2, 15, 80]) {
        for (const z of [0, 0.9, 1.6, 3]) expect({ a, dist, z, seen: rowSeesAt(row, a, dist, EYE_HEIGHT, z) }).toEqual({ a, dist, z, seen: false });
      }
    }
    // (What the rows used to start as: everything seen, at any distance.)
    expect(rowSeesAt(new Float32Array(OCC_ANGLES * 4).fill(OCC_FAR), 0.3, 80, EYE_HEIGHT, 0)).toBe(true);
  });

  test("the rows start blocked, never far: before the pass has drawn, no light passes a wall and the fog hides", () => {
    const { fake, requests } = occlusion();
    const names = fake.calls.map((c) => c.name);
    expect(clearsOf(fake, fake.calls)[0]).toEqual(BLOCKED);
    expect(clearsOf(fake, fake.calls).some((c) => c[0] === OCC_FAR)).toBe(false);
    // Cleared while its own framebuffer is bound.
    const bind = fake.calls.findIndex((c) => c.name === "bindFramebuffer" && c.args[1] !== null);
    expect(bind).toBeGreaterThanOrEqual(0);
    expect(names.indexOf("clear")).toBeGreaterThan(bind);
    expect(fake.named("clear")[0]!.args).toEqual([fake.enumOf("COLOR_BUFFER_BIT")]);
    // The game cannot draw a frame without the pass: its program is required (the error screen, not a silent frame).
    expect(requests).toHaveLength(1);
    expect(requests[0]![0]).toBe("occlusion");
    expect(requests[0]![2]).toBe(OCCLUSION_FS);
    expect(requests[0]!.slice(4)).toEqual(["boot", "required"]);
  });

  test("every update clears the rows to blocked before the pass draws them: a draw that fails leaves them blocked", () => {
    const { fake, map, used } = occlusion();
    const from = fake.calls.length;
    map.update(VIEW, LEVEL);
    const calls = fake.calls.slice(from);
    const order = calls.map((c) => c.name).filter((n) => ["bindFramebuffer", "clearColor", "clear", "viewport", "useProgram", "drawArrays"].includes(n));
    // (bind, its viewport: the whole texture) · the clear · back to the frame's clear colour · the rows' viewport · the draw
    expect(order).toEqual(["bindFramebuffer", "viewport", "clearColor", "clear", "clearColor", "viewport", "useProgram", "drawArrays"]);
    expect(clearsOf(fake, calls)).toEqual([BLOCKED, [0, 0, 0, 1]]);
    expect(calls.find((c) => c.name === "useProgram")!.args[0]).toBe(used);
    expect(calls.find((c) => c.name === "drawArrays")!.args).toEqual([fake.enumOf("TRIANGLES"), 0, 3]);
    // The pass draws the occlusion rows only (no light crosses smoke); the clear covered the smoke rows too.
    expect(calls.filter((c) => c.name === "viewport").map((c) => c.args)[1]).toEqual([0, 0, OCC_ANGLES, OCC_ROWS]);
  });

  test("without a usable program the rows are still cleared to blocked, and nothing is drawn", () => {
    const { fake, map } = occlusion(false);
    const from = fake.calls.length;
    for (let i = 0; i < 3; i++) map.update(VIEW, LEVEL);
    const calls = fake.calls.slice(from);
    expect(calls.filter((c) => c.name === "clear")).toHaveLength(3);
    expect(clearsOf(fake, calls).filter((c) => c[3] === 0)).toEqual([BLOCKED, BLOCKED, BLOCKED]);
    expect(calls.some((c) => c.name.startsWith("draw") || c.name === "useProgram")).toBe(false);
  });

  test("in the renderer: a failed occlusion program stops the game, and its rows were never anything but blocked", () => {
    const realConsoleError = console.error;
    const lines: string[] = [];
    console.error = (...args: unknown[]) => void lines.push(args.map(String).join(" "));
    try {
      const { renderer, fake } = fakeRenderer({ eager: true }, { failDraw: [OCCLUSION_FS] });
      expect(() => pumpToIdle(renderer)).toThrow('The shader program "occlusion" failed');
      expect(fake.named("clearColor").some((c) => c.args[0] === OCC_FAR)).toBe(false);
      // … together with the visible error.
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain('shader program "occlusion" failed on Fake GL (the game cannot draw without it)');
    } finally {
      console.error = realConsoleError;
    }
  });
});
