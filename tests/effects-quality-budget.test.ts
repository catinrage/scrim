/**
 * The particle tiers thin against the graphics quality's budget (client/quality.ts, `Particles.limit`), not the
 * pool's capacity (client/systems/effects-core.ts `budgeted`): on Low and Medium the cosmetic bits give way before
 * the pool is full, so a tracer — a vital particle — still gets its slot at the end of a long firefight.
 */
import { describe, expect, test } from "bun:test";
import { GLOW_KIND, LIT_KIND, Particles } from "../src/client/particles";
import { GRAPHICS_QUALITIES, QUALITY } from "../src/client/quality";
import { budgeted, TIER, type Tier } from "../src/client/systems/effects-core";
import { harness, kinds } from "./effects-fixtures";

/** Pour `tier` particles into `pool` the way every effect does: ask the budget, spawn what it allows. */
function pour(pool: Particles, tier: Tier, kind: number, tries = 20_000): void {
  for (let i = 0; i < tries; i++) {
    if (budgeted(pool, 1, tier) > 0) pool.spawn({ x: 20, y: 10, z: 1, life: 30, size: 0.1, color: [1, 1, 1], kind });
  }
}

describe("particle tiers and the graphics quality", () => {
  test("at every quality the cosmetic and ordinary bits stop short of the budget, leaving room for the vital ones", () => {
    for (const q of GRAPHICS_QUALITIES) {
      const pool = new Particles(QUALITY.high.litParticles);
      pool.budget = QUALITY[q].litParticles;
      expect(pool.limit).toBe(QUALITY[q].litParticles);
      // One at a time, a tier's bits stop half way through its thinning band: 60 % of the budget, then 78.5 %.
      pour(pool, TIER.Cosmetic, LIT_KIND.Dust);
      expect({ q, cosmetic: pool.count / pool.limit }).toEqual({ q, cosmetic: expect.closeTo(0.6, 2) });
      pour(pool, TIER.Normal, LIT_KIND.Chunk);
      expect({ q, normal: pool.count / pool.limit }).toEqual({ q, normal: expect.closeTo(0.785, 2) });
      expect(pool.free).toBeGreaterThan(pool.limit * 0.2);
      expect(budgeted(pool, 1, TIER.Vital)).toBe(1);
    }
  });

  test("on Low, after a long firefight has filled the pools with dust and sparks, a tracer round still streaks", () => {
    const h = harness();
    const { glow, lit } = h.ctx;
    glow.budget = QUALITY.low.glowParticles;
    lit.budget = QUALITY.low.litParticles;
    pour(glow, TIER.Cosmetic, GLOW_KIND.Spark);
    pour(glow, TIER.Normal, GLOW_KIND.Spark);
    pour(lit, TIER.Cosmetic, LIT_KIND.Dust);
    pour(lit, TIER.Normal, LIT_KIND.Chunk);
    const me = h.ctx.sim.soldier(h.ctx.localId)!;
    h.emit("bullet", { soldierId: me.id, weapon: "carbine", x0: me.x + 0.6, y0: me.y, x1: me.x + 12, y1: me.y, z: 1.2, tracer: true, end: "range" });
    // Its emissive core (lit) and its halo (glow).
    expect(kinds(lit).get(LIT_KIND.Tracer)).toBe(1);
    expect(kinds(glow).get(GLOW_KIND.Tracer)).toBe(1);
  });
});
