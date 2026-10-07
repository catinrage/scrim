/**
 * No light through a wall (the playtest's flashlight): a flashlight aimed at
 * a long high wall lights the floor in front of it and nothing beyond — not
 * the ground on the far side, not the rain, splashes or snow in the air over
 * it. The occlusion rows' CPU twin (client/sight.ts: occlusionRows, rowSeesAt
 * — the shader's rowLight) says so for every point in the cone, and every
 * GLSL light loop reads those rows: the surfaces through LIGHTING, the rain's
 * drops and splashes and the snow's flakes through the same row reading
 * (glsl/light-rows.ts), which they used to skip (the far side's drops and
 * flakes shone in the beam as if the wall were not there).
 */
import { describe, expect, test } from "bun:test";
import { FLASHLIGHT_LAMP } from "../src/sim/content/items-equipment";
import { occlusionRows, rowSeesAt, type RowLight } from "../src/client/sight";
import { LIGHTING } from "../src/render/glsl/lighting";
import { LIGHT_ROWS } from "../src/render/glsl/light-rows";
import { PRECIP_COMMON, RAIN_VS, SPLASH_VS } from "../src/render/glsl/weather-precip";
import { SNOW_VS } from "../src/render/glsl/weather-snow";
import { OCC_ANGLES } from "../src/render/occlusion-layout";
import { GameMap } from "../src/sim/game-map";
import { clearLine } from "../src/sim/los";
import { parseMap } from "../src/sim/map-parser";

/** '#' a long 2.2 m wall (row 5), 'H' a long 3 m wall (row 9) and the border; sand everywhere else. */
const YARD = new GameMap(
  parseMap({
    id: "light-rows-test",
    name: "walls",
    map: [
      "HHHHHHHHHHHHHHHHHHHH",
      "HA.................H",
      "H..................H",
      "H..................H",
      "H..................H",
      "H.##############...H",
      "H..................H",
      "H..................H",
      "H..................H",
      "H.HHHHHHHHHHHHHH...H",
      "H..................H",
      "H..................H",
      "H..................H",
      "HHHHHHHHHHHHHHHHHHHH",
    ],
  }),
);
/** A rifle's flashlight height (rig/draw.ts, the carbine's light). */
const FLASHLIGHT_Z = 1.47;
/** Heights of what the beam could light beyond the wall: the ground, a splash, drops and flakes up the rain box. */
const HEIGHTS = [0, 0.3, 1, FLASHLIGHT_Z, 2.5, 4, 8];

/** Light 1's row (the flashlight's) with the flashlight at (x, y). */
function rowOf(x: number, y: number): Float32Array {
  const light: RowLight = { x, y, z: FLASHLIGHT_Z, radius: FLASHLIGHT_LAMP.range, shadowRow: 1 };
  const rows = occlusionRows(YARD, null, [], [light]);
  return rows.subarray(OCC_ANGLES * 4, OCC_ANGLES * 8);
}

/** Every point of the flashlight's cone (aimed north, −y) at `heights`, from `from` to its reach; `lit` its verdict. */
function coneSees(x: number, y: number, from: number, to: number, heights: readonly number[]): { lit: number; n: number } {
  const row = rowOf(x, y);
  const half = FLASHLIGHT_LAMP.outer;
  let lit = 0;
  let n = 0;
  for (let k = -8; k <= 8; k++) {
    const a = -Math.PI / 2 + (half * k) / 8;
    for (let d = from; d <= to; d += 0.25) {
      for (const z of heights) {
        n++;
        if (rowSeesAt(row, a, d, FLASHLIGHT_Z, z)) lit++;
      }
    }
  }
  return { lit, n };
}

describe("a flashlight aimed at a long high wall", () => {
  test("a 2.2 m wall: the floor in front is lit, nothing beyond it at any height", () => {
    // 1.2 m in front of the wall's face (y 6), aimed north across it.
    const x = 8.5;
    const y = 7.2;
    const front = coneSees(x, y, 0.3, 1.1, [0]);
    expect(front.lit).toBe(front.n);
    // Past the wall's far face (y 5) — within the beam's 14 m, the ground and the air over it up to 8 m.
    const beyond = coneSees(x, y, 2.3, FLASHLIGHT_LAMP.range, HEIGHTS);
    expect(beyond.n).toBeGreaterThan(1000);
    expect(beyond.lit).toBe(0);
    // The line rule agrees on the far side's ground.
    expect(clearLine(YARD, x, y, FLASHLIGHT_Z, x, 3.5, 0)).toBe(false);
  });

  test("a 3 m wall: the same, from right up against it and from a few steps back", () => {
    for (const y of [10.35, 11.5, 12.8]) {
      const face = y - 10;
      const beyond = coneSees(8.5, y, face + 1.05, FLASHLIGHT_LAMP.range, HEIGHTS);
      expect(beyond.lit).toBe(0);
    }
  });
});

describe("every light loop reads the light's wall shadow", () => {
  test("the surfaces and the rain, splashes and snow share one row reading", () => {
    expect(LIGHTING).toContain(LIGHT_ROWS);
    expect(PRECIP_COMMON).toContain(LIGHT_ROWS);
  });

  test("a drop, a splash and a flake take each lamp's light only past its wall shadow (lightShadow)", () => {
    for (const vs of [RAIN_VS, SPLASH_VS, SNOW_VS]) {
      const start = vs.indexOf("vec3 precipLight(vec3 p)");
      expect(start).toBeGreaterThan(-1);
      const body = vs.slice(start, vs.indexOf("\n}\n", start));
      expect(body).toContain("lightShadow(i, p)");
      expect(vs).toContain("precipLight(");
    }
  });
});
