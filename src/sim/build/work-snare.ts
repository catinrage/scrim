/**
 * WORKS "snare" (sim/build/types.ts `SnareWork`): something lying over the floor that catches whoever walks into it —
 * Barbed Wire's. Its box is no solid (an `open` object: bodies walk in, rounds and eyes pass over it); every living
 * body on the floor inside it, of any side:
 *
 * - is held back: the work's `slow` status (content: `snared`, a crawl), kept up tick by tick while it is in, gone a
 *   moment after it is out;
 * - is cut as it moves: every `pitch` m it pushes through — and as it steps in — a barb catches it: a dose of the
 *   work's `wound` status (bleeding), credited to the wire's owner, and `building` "snag" (the cloth tearing). One
 *   standing still in it is held, not cut further.
 *
 * A soldier raised off the floor (`Soldier.lift`: on a platform, in a hull's ring) is not in it. What is wire is cut
 * by anyone with a wrench (`BuildingDef.cut`), and blown away by a blast (its armour, content).
 */
import { STATUSES } from "../content";
import type { SimContext } from "../context";
import { applyStatus } from "../damage/status";
import type { Soldier } from "../state";
import { TICK_DT } from "../types";
import { LAYER } from "../world/entity";
import { inBox, reachOf } from "./geometry";
import { say } from "./say";
import type { BuildingDef, BuildingEntity, SnareWork, WorkState } from "./types";
import type { WorkBehaviour } from "./work-registry";

const near: number[] = [];

export const SNARE: WorkBehaviour<SnareWork, WorkState> = {
  kind: "snare",
  step(ctx, e, def, work) {
    for (const id of ctx.world.near(e.x, e.y, reachOf(def), LAYER.Body, near)) {
      const s = ctx.world.soldier(id);
      if (!s || !s.alive || s.hidden || s.lift > 0 || !inBox(def, e, s.x, s.y)) continue;
      catchBody(ctx, e, def, work, s);
    }
  },
  hazard: (work) => work.avoid,
};

/** One tick of soldier `s` in wire `e`: held back, and cut where it has pushed on. */
function catchBody(ctx: SimContext, e: BuildingEntity, def: BuildingDef, work: SnareWork, s: Soldier): void {
  applyStatus(ctx, s, work.slow, 1, { source: def.id, by: e.owner, hold: work.hold });
  // Where it was a tick ago: outside (it has just stepped in), or a barb's pitch further back along either axis.
  const px = s.x - s.vx * TICK_DT;
  const py = s.y - s.vy * TICK_DT;
  const k = 1 / work.pitch;
  const pushed = Math.floor(s.x * k) !== Math.floor(px * k) || Math.floor(s.y * k) !== Math.floor(py * k);
  if (!pushed && inBox(def, e, px, py)) return;
  // (Held as long as a whole wound is: a cut is a cut, however small.)
  applyStatus(ctx, s, work.wound, work.dose, { source: def.id, by: e.owner, hold: STATUSES.get(work.wound).hold });
  say(ctx, e, "snag", s.id);
}
