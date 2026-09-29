/**
 * What an area does to the bodies inside it (docs/design/foundation.md §3.7;
 * `AreaDef.apply`, sim/areas/types.ts): every `every` seconds of its life it
 * doses its status on each living soldier inside it — within `reach` m of its
 * centre (absent: its radius now), its body (the floor to its stance's top)
 * overlapping the band `z0`..`z1` over the area's ground, in its sight when
 * `walls` (a line at the band's middle from its centre, the one line rule:
 * never through a wall), and of the side `who` names — `dose` × its strength,
 * held `hold` s (absent: the status's own hold), credited to its owner, from
 * its centre (sim/damage/status.ts `applyStatus`).
 *
 * `who`: "hostile" — only its owner's enemies (a flare spots them for its
 * owner's team); "all" — everyone but its owner's friends unless friendly
 * fire is on (its owner always: as a blast hurts). `dark`: only while the
 * sim's rules say it is at least that dark (`rules.darkness`: a flare shows
 * nothing a soldier would not see by day).
 */
import type { SimContext } from "../context";
import { applyStatus } from "../damage/status";
import { clearLine } from "../los";
import { bodyTop } from "../stance";
import { friendly, hostile, type Side } from "../teams/teams";
import { TICK_DT } from "../types";
import { LAYER } from "../world/entity";
import type { AreaApply, AreaEntity } from "./types";

const ids: number[] = [];

/** One tick of what area `a` doses (its definition's `apply`), at `radius` m now. */
export function applyArea(ctx: SimContext, a: AreaEntity, apply: AreaApply, radius: number): void {
  a.doseIn -= TICK_DT;
  if (a.doseIn > 1e-9) return;
  a.doseIn += apply.every;
  const st = ctx.state;
  if (apply.dark !== undefined && st.rules.darkness < apply.dark) return;
  const reach = apply.reach ?? radius;
  const amount = apply.dose * a.strength;
  if (!(reach > 0) || !(amount > 0)) return;
  const ground = ctx.map.groundAt(a.originX, a.originY);
  const side: Side = { id: a.owner, team: a.team };
  const mid = ground + (apply.z0 + apply.z1) / 2;
  const hold = apply.hold !== undefined ? { hold: apply.hold } : {};
  for (const id of ctx.world.near(a.x, a.y, reach, LAYER.Body, ids)) {
    const s = ctx.world.soldier(id);
    if (!s || !s.alive || !takes(ctx, side, s, apply.who)) continue;
    if (Math.hypot(s.x - a.x, s.y - a.y) > reach) continue;
    if (bodyTop(s) < ground + apply.z0 || ground + apply.z1 < 0) continue;
    if (apply.walls && !clearLine(ctx.map, a.x, a.y, mid, s.x, s.y, mid)) continue;
    applyStatus(ctx, s, apply.status, amount, { source: a.item, by: a.owner, fromX: a.x, fromY: a.y, ...hold });
  }
}

/** Does a soldier of this side take the area's dose, by its `who`? */
function takes(ctx: SimContext, side: Side, s: Side, who: AreaApply["who"]): boolean {
  if (who === "hostile") return hostile(ctx.state, side, s);
  return ctx.state.rules.friendlyFire || s.id === side.id || !friendly(ctx.state, side, s);
}
