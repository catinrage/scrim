import { describe, expect, test } from "bun:test";
import { localVeil, smokeVeil, soldierVeil, TAG_VEIL, tagOpacity, tagVeil, VEIL, veilColumn, veilProfile } from "../src/client/smoke-veil";
import { SMOKE_VEIL } from "../src/render/glsl/smoke-veil";
import { CARVE } from "../src/sim/smoke-carve";
import type { SmokeCarve, SmokeCloud } from "../src/sim/state";
import { EYE_HEIGHT } from "../src/sim/types";

/** A full cloud (radius 3.5 m, 5 s old) at (0, 0), with holes. */
const cloud = (carves: SmokeCarve[] = [], age = 5): SmokeCloud => ({ id: 1, x: 0, y: 0, age, duration: 15, radius: 3.5, carves });
const R = 3.5;

describe("the smoke veil over a point (client/smoke-veil.ts)", () => {
  test("hides a soldier at the heart of a cloud, and anything lower more", () => {
    const c = [cloud()];
    expect(soldierVeil(c, 0, 0)).toBeLessThan(0.02);
    expect(smokeVeil(c, 0, 0, 1.0)).toBeLessThan(soldierVeil(c, 0, 0));
    expect(smokeVeil(c, 0, 0, 0)).toBeLessThan(1e-4);
  });

  test("leaves a ghost at the fuzzy rim, nothing outside the cloud", () => {
    const c = [cloud()];
    const at = (r: number): number => soldierVeil(c, r * R, 0);
    expect(at(1.0)).toBe(1);
    expect(at(1.3)).toBe(1);
    expect(at(0.85)).toBeGreaterThan(0.25);
    expect(at(0.85)).toBeLessThan(0.95);
    // Deeper is always fainter.
    let last = 1;
    for (let r = 1; r >= 0; r -= 0.05) {
      const t = at(r);
      expect(t).toBeLessThanOrEqual(last + 1e-12);
      last = t;
    }
    // By the sim's rule (SMOKE_SEE_DEPTH 0.75 m into it), a soldier is hidden: here a faint ghost at most.
    expect(at((R - 0.75) / R)).toBeLessThan(0.3);
  });

  test("follows smokeExtent: nothing before the cloud swells, thinner as it thins out", () => {
    expect(soldierVeil([cloud([], 0)], 0, 0)).toBe(1);
    const late = soldierVeil([cloud([], 14.2)], 0, 0);
    expect(late).toBeGreaterThan(soldierVeil([cloud()], 0, 0));
    expect(soldierVeil([cloud([], 15)], 0, 0)).toBe(1);
  });

  test("things above the cloud's top are not veiled; a cloud on a crate top starts there", () => {
    const c = [cloud()];
    expect(smokeVeil(c, 0, 0, VEIL.top + 0.01)).toBe(1);
    const crate = { groundAt: () => 0.95 };
    expect(smokeVeil(c, 0, 0, 0.95 + VEIL.top, { ground: crate })).toBe(1);
    expect(smokeVeil(c, 0, 0, 2.0, { ground: crate })).toBeLessThan(smokeVeil(c, 0, 0, 2.0));
  });

  test("a bullet's tunnel shows what is in it while it is open, and closes again (CS2)", () => {
    const tunnel = (at: number): SmokeCloud => cloud([{ ax: -3.5, ay: 0, bx: 3.5, by: 0, radius: CARVE.bullet.radius, at, refill: CARVE.bullet.refill }]);
    // Fresh: a soldier on the tunnel's line is in the clear; a metre beside it he is still hidden.
    expect(soldierVeil([tunnel(5)], 0, 0)).toBeGreaterThan(0.95);
    expect(soldierVeil([tunnel(5)], 0, 1)).toBeLessThan(0.05);
    // Half refilled it shows less; refilled, nothing.
    const half = soldierVeil([tunnel(5 - CARVE.bullet.refill * 0.8)], 0, 0.3);
    expect(half).toBeLessThan(soldierVeil([tunnel(5)], 0, 0.3));
    expect(soldierVeil([tunnel(5 - CARVE.bullet.refill)], 0, 0)).toBeCloseTo(soldierVeil([cloud()], 0, 0), 10);
  });

  test("whoever fires from inside a cloud is not shown by his own tunnel; what it runs past is", () => {
    // The sim carves from the shooter's centre (sim/items/hitscan.ts): here from (0, 0) south to the rim.
    const own = cloud([{ ax: 0, ay: 0, bx: 0, by: 3.5, radius: CARVE.bullet.radius, at: 5, refill: CARVE.bullet.refill }]);
    expect(soldierVeil([own], 0, 0)).toBeLessThan(0.05);
    expect(soldierVeil([own], 0, 2)).toBeGreaterThan(0.95);
    // Dug from outside, a tunnel opens right at the rim it came in by.
    const from = cloud([{ ax: -3.5, ay: 0, bx: 0, by: 0, radius: CARVE.bullet.radius, at: 5, refill: CARVE.bullet.refill }]);
    expect(soldierVeil([from], -3.3, 0)).toBe(1);
    expect(soldierVeil([from], -2.5, 0)).toBeGreaterThan(0.95);
  });

  test("an HE's hole clears the heart", () => {
    const blast = cloud([{ ax: 0.5, ay: 0, bx: 0.5, by: 0, radius: CARVE.blast.radius, at: 5, refill: CARVE.blast.refill }]);
    expect(soldierVeil([blast], 0, 0)).toBeGreaterThan(0.99);
  });

  test("clouds add up; the view ray's tilt toward the camera counts", () => {
    const a = cloud();
    const b = { ...cloud(), id: 2, x: 5 };
    // Between two clouds' rims: both veil a little.
    const one = soldierVeil([a], 2.95, 0);
    const two = soldierVeil([a, b], 2.95, 0);
    expect(two).toBeLessThan(one);
    // Just outside the rim, a soldier near the screen's edge is seen through the cloud the ray climbs into.
    const cam = { x: -12, y: 0, height: 20.4 };
    expect(soldierVeil([a], 3.6, 0)).toBe(1);
    expect(soldierVeil([a], 3.6, 0, { cam })).toBeLessThan(1);
  });

  test("round the local eye the smoke thins: you see yourself and who is right by you", () => {
    const c = [cloud()];
    const eye = { x: 0, y: 0 };
    const hidden = soldierVeil(c, 0, 0);
    expect(soldierVeil(c, 0, 0, { eye })).toBeGreaterThan(hidden * 20);
    expect(soldierVeil(c, 0.4, 0, { eye })).toBeGreaterThan(0.1);
    // A couple of metres off, as hidden as without the bubble.
    expect(soldierVeil(c, 0, 2, { eye })).toBeCloseTo(soldierVeil(c, 0, 2), 10);
  });

  test("the local player never fades below VEIL.localMin", () => {
    expect(localVeil(soldierVeil([cloud()], 0, 0))).toBe(VEIL.localMin);
    expect(localVeil(1)).toBe(1);
  });
});

describe("the veil's profile", () => {
  test("the column integral matches a sum over the height profile", () => {
    const v = (z: number): number => (z < 0 ? 0 : z <= VEIL.full ? 1 : z >= VEIL.top ? 0 : 1 - ((z - VEIL.full) / (VEIL.top - VEIL.full)) ** 2 * (3 - 2 * ((z - VEIL.full) / (VEIL.top - VEIL.full))));
    for (const z0 of [-0.5, 0, 0.8, EYE_HEIGHT, 2.0, 2.5, VEIL.top]) {
      let sum = 0;
      const dz = 1e-4;
      for (let z = z0 + dz / 2; z < VEIL.top; z += dz) sum += v(z) * dz;
      expect(veilColumn(z0)).toBeCloseTo(sum, 3);
    }
  });

  test("full density inside VEIL.inner, none from VEIL.outer", () => {
    expect(veilProfile(0)).toBe(1);
    expect(veilProfile(VEIL.inner)).toBe(1);
    expect(veilProfile(VEIL.outer)).toBe(0);
    expect(veilProfile((VEIL.inner + VEIL.outer) / 2)).toBeCloseTo(0.5, 10);
  });

  test("the GLSL twin carries the same numbers", () => {
    for (const [name, v] of [
      ["VEIL_K", VEIL.extinction],
      ["VEIL_INNER", VEIL.inner],
      ["VEIL_OUTER", VEIL.outer],
      ["VEIL_FULL", VEIL.full],
      ["VEIL_TOP", VEIL.top],
      ["VEIL_EDGE", VEIL.carveEdge],
      ["VEIL_LOCAL", VEIL.localMin],
      ["VEIL_DEPTH_CUT", VEIL.depthCut],
      ["VEIL_BUBBLE_IN", VEIL.bubble.inner],
      ["VEIL_BUBBLE_OUT", VEIL.bubble.outer],
      ["VEIL_BUBBLE_THIN", VEIL.bubble.thin],
      ["VEIL_ROOT_IN", VEIL.root.in],
      ["VEIL_ROOT_OUT", VEIL.root.out],
    ] as const) {
      expect(SMOKE_VEIL).toContain(`#define ${name} ${v.toFixed(4)}`);
    }
    expect(VEIL.carveEdge).toBe(CARVE.edge);
  });
});

describe("name tags in smoke", () => {
  test("hidden once the body is a ghost, whole once it is plain", () => {
    expect(tagOpacity(0)).toBe(0);
    expect(tagOpacity(TAG_VEIL.hide)).toBe(0);
    expect(tagOpacity(TAG_VEIL.full)).toBe(1);
    expect(tagOpacity(1)).toBe(1);
    const mid = tagOpacity((TAG_VEIL.hide + TAG_VEIL.full) / 2);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
  });

  test("teammates keep their tags in smoke; an enemy's (and the spectator's view of anyone) fades", () => {
    const c = [cloud()];
    expect(tagVeil(c, 0, 0, 0, 0)).toBe(1);
    expect(tagVeil(c, 1, 0, 0, 0)).toBe(0);
    expect(tagVeil(c, 1, -1, 0, 0)).toBe(0);
    expect(tagVeil(c, 1, 0, 6, 0)).toBe(1);
    expect(tagVeil([], 1, 0, 0, 0)).toBe(1);
  });

  test("an enemy's tag goes with his body walking into a cloud", () => {
    const c = [cloud()];
    expect(tagOpacity(soldierVeil(c, 5, 0))).toBe(1);
    expect(tagOpacity(soldierVeil(c, 0, 0))).toBe(0);
    expect(tagOpacity(soldierVeil(c, (R - 0.75), 0))).toBeLessThan(0.3);
  });
});
