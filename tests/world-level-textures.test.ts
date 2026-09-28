/**
 * The wall-distance field (render/level-textures.ts) on a big map: open
 * ground far from everything is filled tile by tile, and every texel still
 * equals the plain measure (the distance to the nearest flagged tile within
 * reach, capped), channel by channel.
 */
import { describe, expect, test } from "bun:test";
import { buildDistances, WALLDIST_MAX, WALLDIST_RES } from "../src/render/level-textures";
import { parseMap } from "../src/sim/map-parser";
import { SOLID, TILE_FLAG, type MapData } from "../src/sim/map-types";

/** The field measured texel by texel, every channel, the way the shader reads it. */
function reference(m: MapData): Uint8Array {
  const R = WALLDIST_RES;
  const W = m.w * R;
  const out = new Uint8Array(W * m.h * R * 4);
  const flag = (tx: number, ty: number, layer: number, outside: number): number => {
    if (tx < 0 || ty < 0 || tx >= m.w || ty >= m.h) return outside;
    const i = ty * m.w + tx;
    const s = m.solid[i]!;
    const covered = (m.flags[i]! & TILE_FLAG.Covered) !== 0;
    return [s !== SOLID.Floor, s >= SOLID.Wall, s === SOLID.Tall, covered, !covered && s === SOLID.Floor][layer] ? 1 : 0;
  };
  const measure = (x: number, y: number, tx: number, ty: number, layer: number, outside: number) => {
    let best = WALLDIST_MAX;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (!flag(tx + dx, ty + dy, layer, outside)) continue;
        const qx = Math.max(Math.abs(x - (tx + dx + 0.5)) - 0.5, 0);
        const qy = Math.max(Math.abs(y - (ty + dy + 0.5)) - 0.5, 0);
        best = Math.min(best, Math.sqrt(qx * qx + qy * qy));
      }
    }
    return best;
  };
  const enc = (d: number) => Math.round(Math.min(1, Math.max(0, d / WALLDIST_MAX)) * 255);
  for (let ty = 0; ty < m.h; ty++) {
    for (let tx = 0; tx < m.w; tx++) {
      const inCover = (m.flags[ty * m.w + tx]! & TILE_FLAG.Covered) !== 0;
      for (let sy = 0; sy < R; sy++) {
        for (let sx = 0; sx < R; sx++) {
          const x = tx + (sx + 0.5) / R;
          const y = ty + (sy + 0.5) / R;
          const o = ((ty * R + sy) * W + tx * R + sx) * 4;
          out[o] = enc(measure(x, y, tx, ty, 0, 1));
          out[o + 1] = enc(measure(x, y, tx, ty, 1, 1));
          out[o + 2] = enc(measure(x, y, tx, ty, 2, 1));
          const edge = inCover ? -measure(x, y, tx, ty, 4, 0) : measure(x, y, tx, ty, 3, 0);
          out[o + 3] = Math.round(Math.min(1, Math.max(0, 0.5 + edge / (2 * WALLDIST_MAX))) * 255);
        }
      }
    }
  }
  return out;
}

describe("wall-distance field", () => {
  test("open ground filled at once equals the texel-by-texel measure", () => {
    const m = parseMap({
      id: "field",
      name: "field",
      map: [
        "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
        "HA...........................H",
        "H............................H",
        "H....n.......................H",
        "H...............#............H",
        "H..........................--H",
        "H.......................---#-H",
        "H............................H",
        "H....HH......................H",
        "H............................H",
        "H............................H",
        "HHHHHHHHHHHHHHHHHHHHHHHHHHHHHH",
      ],
    });
    const out = new Uint8Array(m.w * WALLDIST_RES * m.h * WALLDIST_RES * 4);
    buildDistances(m, out);
    const ref = reference(m);
    let differ = 0;
    for (let i = 0; i < out.length; i++) if (out[i] !== ref[i]) differ++;
    expect(differ).toBe(0);
  });
});
