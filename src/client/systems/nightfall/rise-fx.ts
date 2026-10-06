/**
 * A body standing up Hollow, as it is seen (the sim's `rise`: sim/events-nightfall.ts): no glow (the owner's rule of
 * 2026-10-02: nothing grows a light at night) — dust and grit, lit as the world lights them:
 *
 * - **risen** (a survivor that fell, getting up where it lies): the ground round it breaks — a ring of dust thrown out
 *   low, clods of grit flung and rolling —, and dust hangs round it as it staggers up (the rig: down on its knees and
 *   up again, while the `rising` status holds it);
 * - **woke** (a survivor turning where it stands): a shudder — a puff of dust off its clothes and a little grit at its
 *   feet.
 *
 * Another side's are drawn only where the local eye sees them (the rule the other effects keep). Cosmetic: its own
 * RNG, nothing here is the sim's.
 */
import type { RGB } from "../../../core/math";
import { Rng } from "../../../core/rng";
import type { SimEventMap } from "../../../sim/events";
import { TURN_HOW } from "../../../sim/nightfall/types";
import { LIT_KIND } from "../../particles";
import { seenByEye } from "../../renderers/fog";
import type { ClientContext, ClientSystem } from "../../system";
import { budgeted, TIER } from "../effects-core";

const TAU = Math.PI * 2;
/** Dust off the floor and the grit in it (linear albedo: lit by the world's light alone). */
const DUST: RGB = [0.2, 0.185, 0.16];
const GRIT: RGB = [0.085, 0.075, 0.06];
/** How high over the floor (m) the body is judged seen. */
const BODY_Z = 0.4;

export function riseFxSystem(): ClientSystem {
  const rng = new Rng(0x41_5e_77);
  let off: (() => void) | null = null;

  /** The ground breaks round a body that gets up from it. */
  function broken(ctx: ClientContext, e: SimEventMap["rise"]): void {
    const ring = budgeted(ctx.lit, 12, TIER.Cosmetic);
    for (let i = 0; i < ring; i++) {
      const a = (i / Math.max(1, ring)) * TAU + rng.range(-0.2, 0.2);
      const v = rng.range(0.9, 1.9);
      ctx.lit.spawn({ x: e.x + Math.cos(a) * 0.35, y: e.y + Math.sin(a) * 0.35, z: 0.06, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0.1, 0.45), life: rng.range(0.9, 1.5), size: 0.16, sizeEnd: rng.range(0.55, 0.85), color: DUST, alpha: 0.3, drag: 2.8, walls: true, kind: LIT_KIND.Puff, fadeIn: 0.03 });
    }
    const clods = budgeted(ctx.lit, 9, TIER.Normal);
    for (let i = 0; i < clods; i++) {
      const a = rng.range(0, TAU);
      const v = rng.range(0.8, 2.6);
      ctx.lit.spawn({ x: e.x, y: e.y, z: 0.1, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(1, 2.6), life: rng.range(2.5, 4), size: rng.range(0.016, 0.034), color: GRIT, gravity: 9.8, drag: 0.4, kind: LIT_KIND.Slab, stretch: rng.range(1, 1.8), walls: true, restitution: 0.25, friction: 0.6, slide: 8, angle: rng.range(0, TAU), spin: rng.range(-12, 12), fadeIn: 1e-4, fadeOut: 1 });
    }
    // Dust that hangs round it as it staggers up.
    for (let i = 0; i < 3; i++) {
      ctx.lit.spawn({ x: e.x + rng.range(-0.25, 0.25), y: e.y + rng.range(-0.25, 0.25), z: 0.4 + i * 0.3, vz: rng.range(0.15, 0.35), life: rng.range(1.4, 2.2), size: 0.35, sizeEnd: rng.range(0.9, 1.3), color: DUST, alpha: 0.18, drag: 1.6, kind: LIT_KIND.Puff, fadeIn: 0.2 });
    }
  }

  /** A shudder where it stands: a puff off it, a little grit at its feet. */
  function shudder(ctx: ClientContext, e: SimEventMap["rise"]): void {
    const puffs = budgeted(ctx.lit, 5, TIER.Cosmetic);
    for (let i = 0; i < puffs; i++) {
      const a = rng.range(0, TAU);
      ctx.lit.spawn({ x: e.x + Math.cos(a) * 0.2, y: e.y + Math.sin(a) * 0.2, z: rng.range(0.6, 1.4), vx: Math.cos(a) * 0.5, vy: Math.sin(a) * 0.5, vz: rng.range(0, 0.3), life: rng.range(0.8, 1.3), size: 0.18, sizeEnd: 0.6, color: DUST, alpha: 0.2, drag: 2.2, kind: LIT_KIND.Puff, fadeIn: 0.05 });
    }
  }

  return {
    name: "nightfall-rise",
    attach(ctx) {
      off = ctx.sim.events.on("rise", (e) => {
        const team = ctx.sim.soldier(e.soldierId)?.team ?? -1;
        if (!seenByEye(ctx, e.soldierId, team, e.x, e.y, BODY_Z)) return;
        if (e.how === TURN_HOW.Risen) broken(ctx, e);
        else shudder(ctx, e);
      });
    },
    update() {},
    draw() {},
    dispose() {
      off?.();
      off = null;
    },
  };
}
