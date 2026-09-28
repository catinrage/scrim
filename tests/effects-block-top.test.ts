/**
 * A bullet that runs out of range over a low block lands on its top (the
 * `impact` z is the top, nz 1): its dust, sparks and chips start there and
 * are thrown up off it, not from the floor inside the block (fix round).
 */
import { expect, test } from "bun:test";
import type { Particles } from "../src/client/particles";
import { harness } from "./effects-fixtures";

/** Heights of every live particle in a pool. */
function heights(pool: Particles): number[] {
  const out: number[] = [];
  for (let i = 0; i < pool.count; i++) out.push(pool.peek(i)!.z);
  return out;
}

test("an impact on a low block's top sprays from the top and up off it", () => {
  const h = harness({ players: true });
  const map = h.ctx.sim.map;
  // The test yard's low wall (row 13, x 11–15): 0.95 m.
  const top = map.heightAt(12, 13);
  expect(top).toBeCloseTo(0.95, 6);
  for (const surface of ["stone", "sand"] as const) {
    h.ctx.lit.clear();
    h.ctx.glow.clear();
    h.emit("impact", { soldierId: h.ctx.localId, weapon: "scattergun", x: 12.5, y: 13.5, z: top, nx: 0, ny: 0, nz: 1, surface, ricochet: false });
    for (let t = 0; t < 1; t += 1 / 60) {
      h.tick(1 / 60);
      if (h.ctx.lit.count > 0) break;
    }
    const zs = [...heights(h.ctx.lit), ...heights(h.ctx.glow)];
    expect(zs.length).toBeGreaterThan(0);
    for (const z of zs) expect(z).toBeGreaterThanOrEqual(top - 1e-6);
    // A moment later some of it is in the air above the top (thrown up, not lying flat on it).
    for (let i = 0; i < 6; i++) h.tick(1 / 60);
    expect(Math.max(...heights(h.ctx.lit), ...heights(h.ctx.glow))).toBeGreaterThan(top + 0.05);
  }
});
