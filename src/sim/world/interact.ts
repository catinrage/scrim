/**
 * E (foundation §3.3 "Interactions"): what a soldier's Use acts on — the
 * nearest entity whose kind has an InteractDef, within that kind's reach of
 * the soldier's centre, that it `can` use now, with a clear line along the
 * floor to it (`tilesClear`: nothing solid in between, not through the corner
 * where two blocks touch, however close). Ties go to the one made last
 * (today's rule for weapons). Then the kind's `use`.
 */
import type { SimContext } from "../context";
import { tilesClear } from "../los";
import type { Soldier } from "../state";
import type { Entity } from "./entity";
import { kindOf } from "./kinds";

/** What E would act on now (null: nothing in reach). */
export function interactable(ctx: SimContext, s: Soldier): Entity | null {
  let best: Entity | null = null;
  let bestD = Infinity;
  for (const e of ctx.state.entities) {
    if (e.dead) continue;
    const it = kindOf(e).interact;
    if (!it || !it.can(ctx, s, e)) continue;
    const dist = Math.hypot(e.x - s.x, e.y - s.y);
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
