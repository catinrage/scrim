/**
 * A flash worked (feedback round: "flash bangs do not have any effect on
 * bots"): when a flashbang blinds a soldier other than the local player, a
 * white glint flares at its eyes and a faint ring pulses off it, scaled by
 * how blind it is — with the soldier's blinded pose (rig/blind.ts) and its
 * name tag's white star (ui/floaters.ts), the player sees who is blind. An
 * enemy the eye cannot see gets none.
 */
import { eyeHeight } from "../../sim/stance";
import type { SimEventMap } from "../../sim/events";
import { livePose } from "../rig/anchors";
import { worldPoint } from "../rig/space";
import { GLOW_KIND } from "../particles";
import { TIER, type FxEnv } from "./effects-core";

/** Below this the glint is not worth drawing. */
const GLINT_FROM = 0.2;
/** Head height (m) when the soldier has no drawn pose yet. */
const HEAD_Z = 1.75;

/** A soldier (not the local one) was blinded by `e.amount`: a glint at its eyes. */
export function flashGlint(fx: FxEnv, e: SimEventMap["blind"]): void {
  const { ctx, rng } = fx;
  if (e.soldierId === ctx.localId || e.amount < GLINT_FROM) return;
  const s = ctx.sim.soldier(e.soldierId);
  if (!s || !s.alive || fx.hiddenSoldier(s.team, s.x, s.y, eyeHeight(s))) return;
  const pose = livePose(s.id);
  const head = pose ? worldPoint(pose.head) : { x: s.x, y: s.y, z: HEAD_Z };
  const k = Math.min(1, e.amount);
  ctx.glow.spawn({ x: head.x, y: head.y, z: head.z + 0.05, life: 0.32, size: 0.2 + 0.25 * k, sizeEnd: 0.08, color: [3.2 * k, 3.2 * k, 3.4 * k], kind: GLOW_KIND.Glow, fadeIn: 1e-4, fadeOut: 0.28 });
  ctx.glow.spawn({ x: head.x, y: head.y, z: head.z, life: 0.45, size: 0.15, sizeEnd: 0.6 + 0.5 * k, color: [0.9 * k, 0.9 * k, 1.0 * k], kind: GLOW_KIND.Ring, fadeIn: 1e-4 });
  const motes = fx.budget(ctx.glow, Math.round(3 + 4 * k), TIER.Cosmetic);
  for (let i = 0; i < motes; i++) {
    const a = rng.range(0, Math.PI * 2);
    const v = rng.range(0.3, 0.9);
    ctx.glow.spawn({ x: head.x, y: head.y, z: head.z + 0.1, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(0.2, 0.7), life: rng.range(0.5, 0.9), size: 0.025, color: [2.4, 2.4, 2.6], kind: GLOW_KIND.Spark, stretch: 0.01, drag: 2 });
  }
}
