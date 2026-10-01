/**
 * E (foundation §3.3 "Interactions"): what a soldier's Use acts on — the
 * nearest entity whose kind has an InteractDef, within that kind's reach of
 * the soldier's centre, that it `can` use now, with a clear line along the
 * floor to it (`tilesClear`: nothing solid in between, not through the corner
 * where two blocks touch, however close). Ties go to the one made last
 * (today's rule for weapons). Then the kind's `use`.
 */
import * as smath from "../../core/smath";
import type { SimContext } from "../context";
import { tilesClear } from "../los";
import type { Soldier } from "../state";
import { LAYER, type Entity } from "./entity";
import { entityKinds, kindOf } from "./kinds";

const near: number[] = [];

/** The longest reach of any kind's E (m): a handful of kinds, so asked afresh each time (a test may add one). */
function reachOfAll(): number {
  let farthest = 0;
  const kinds = entityKinds();
  for (const id in kinds) farthest = Math.max(farthest, kinds[id]!.interact?.reach ?? 0);
  return farthest;
}

/** What E would act on now (null: nothing in reach). Among the world's hash under LAYER.Interact, in id order. */
export function interactable(ctx: SimContext, s: Soldier): Entity | null {
  let best: Entity | null = null;
  let bestD = Infinity;
  for (const id of ctx.world.near(s.x, s.y, reachOfAll(), LAYER.Interact, near)) {
    const e = ctx.world.get(id);
    if (!e) continue;
    const it = kindOf(e).interact;
    if (!it || !it.can(ctx, s, e)) continue;
    const dist = smath.hypot(e.x - s.x, e.y - s.y);
    if (dist > it.reach || dist > bestD || !tilesClear(ctx.map, s.x, s.y, e.x, e.y)) continue;
    best = e;
    bestD = dist;
  }
  return best;
}

/** E: act on what is in reach, if anything. */
export function interact(ctx: SimContext, s: Soldier): void {
  const e = interactable(ctx, s);
  if (e) kindOf(e).interact!.use(ctx, s, e);
}
