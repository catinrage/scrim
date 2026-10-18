/**
 * The fallen drawn by the forces that hold (sim/forces/forces.ts: a pull): the sim moves soldiers, grenades and the
 * weapons on the floor; the bodies are the client's, and take the same rule — the force's own share where the body
 * lies, if its point reaches it — at a body's share of what a loose thing gains (it is heavy, and drags). The motion
 * is the corpse's own (rig/corpse-push.ts): it skids, turns a little and rocks as it is dragged, and stops at walls.
 */
import type { GameMap } from "../../sim/game-map";
import { atDevouringCore } from "../../sim/forces/devour";
import { forceAt, type Draw, type Field } from "../../sim/forces/forces";
import type { RigPose } from "./body";
import { shoveCorpse, type CorpseMotion } from "./corpse-push";
import { DRAW_SCALE } from "./space";

/** The share of a loose thing's pull a body takes. */
export const CORPSE_PULL = 0.6;
/** How much it turns as it is dragged, of what a blast's shove turns it. */
const DRAG_SPIN = 0.15;
/** The height a body lying on the floor is reached at (m over its floor). */
const LYING_Z = 0.15;

const draw: Draw = { dx: 0, dy: 0, dz: 0, share: 0, dist: 0 };

/** One frame (`dt` s) of the forces `fields` on a fallen body: `pose` as its rig has it (body space), `m` its motion. */
export function pullCorpse(map: GameMap, fields: readonly Field[], pose: RigPose, m: CorpseMotion, seed: number, dt: number): void {
  const x = pose.pelvis.x * DRAW_SCALE.xy + m.x;
  const y = pose.pelvis.y * DRAW_SCALE.xy + m.y;
  for (const f of fields) {
    if (atDevouringCore({ map }, f, x, y, map.groundAt(x, y) + LYING_Z)) { m.consumed = true; return; }
    // Along the floor: a body lies, it is not lifted.
    if (!forceAt(map, f, x, y, f.z, map.groundAt(x, y) + LYING_Z, draw)) continue;
    const v = f.def.accel * draw.share * CORPSE_PULL * dt;
    if (v > 1e-5) shoveCorpse(m, draw.dx * v, draw.dy * v, 0, seed, DRAG_SPIN);
  }
}
