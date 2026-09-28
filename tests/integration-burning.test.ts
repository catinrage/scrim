/**
 * Burning debris (lead, M6; PLAN §3 "Point, cone and flash lights … burning
 * debris"): an HE leaves a few burning bits round it, each a small shadowed
 * light that outlives the blast's own light and glow, then goes out.
 */
import { describe, expect, test } from "bun:test";
import { harness } from "./effects-fixtures";

describe("burning debris", () => {
  test("an HE leaves burning bits: small shadowed lights round it, short of the walls, that burn out", () => {
    const h = harness();
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    const bx = me.x + 3;
    const by = me.y;
    h.emit("explode", { grenadeId: 1, ownerId: me.id, x: bx, y: by, z: 0, radius: 4.5 });
    // Past the blast's flash (0.4 s) and its fire glow (1.4 s).
    for (let t = 0; t < 1.6; t += 1 / 60) h.tick();
    const burning = h.build().lights.filter((l) => l.shadowRow >= 0 && Math.hypot(l.x - bx, l.y - by) > 0.5);
    expect(burning.length).toBeGreaterThanOrEqual(2);
    for (const l of burning) {
      const d = Math.hypot(l.x - bx, l.y - by);
      expect(d).toBeLessThanOrEqual(3.7);
      expect(h.ctx.sim.map.isSolid(Math.floor(l.x), Math.floor(l.y))).toBe(false);
      expect(l.color[0]).toBeGreaterThan(l.color[2]);
    }
    for (let t = 0; t < 4; t += 1 / 60) h.tick();
    expect(h.build().lights.filter((l) => Math.hypot(l.x - bx, l.y - by) > 0.5)).toHaveLength(0);
  });
});
