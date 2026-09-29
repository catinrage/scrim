/**
 * Explosions move loose things (feedback round; the rule is the sim's,
 * sim/blast-push.ts): an HE blast shoves the particles lying or drifting
 * round it — brass, dropped magazines, chips and debris skitter away, dust
 * and smoke are blown outward — by `blastPush` (falling off with distance,
 * stopped by walls and by a crate between a floor blast and them) at the
 * speeds PUSH suggests. The sim moves the weapons and grenades on the floor;
 * the soldier system moves the bodies.
 */
import { blastPush, PUSH, pushVelocity, type BlastPush } from "../../sim/projectiles/blast-push";
import type { SimEventMap } from "../../sim/events";
import { LIT_KIND, type PushVelocity } from "../particles";
import type { FxEnv } from "./effects-core";

/** Share of PUSH.particle each lit kind is shoved at (absent: never shoved — wall marks, tracers, flame, flares). */
export const PUSHED_KINDS: Readonly<Partial<Record<number, number>>> = {
  [LIT_KIND.Casing]: 1,
  [LIT_KIND.Slab]: 0.9,
  [LIT_KIND.Chunk]: 0.9,
  [LIT_KIND.Brick]: 0.6,
  [LIT_KIND.Puff]: 0.5,
  [LIT_KIND.Dust]: 0.5,
  [LIT_KIND.Smoke]: 0.45,
  [LIT_KIND.CarvedSmoke]: 0.45,
};

const push: BlastPush = { strength: 0, dx: 0, dy: 0 };
const vel: PushVelocity = { vx: 0, vy: 0, vz: 0 };

/** An HE went off: shove the particles round it. Returns how many moved (before the blast's own are spawned). */
export function pushParticles(fx: FxEnv, e: SimEventMap["explode"]): number {
  const map = fx.ctx.sim.map;
  return fx.ctx.lit.push(e.x, e.y, PUSH.radius, (px, py, pz, kind, i) => {
    const share = PUSHED_KINDS[Math.floor(kind + 0.001)];
    if (share === undefined) return null;
    // A particle's height is over the floor it lies on: the blast reaches its base.
    const ground = map.groundAt(px, py);
    if (!blastPush(map, e.x, e.y, e.z, px, py, Math.max(ground, pz - 0.1), i, push)) return null;
    return pushVelocity(push, PUSH.particle * share, vel);
  });
}
