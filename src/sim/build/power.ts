/**
 * Power (sim/build/types.ts `PowerRule`): a building that needs it works only while a building of its side that
 * gives it stands whole within that one's range (centre to centre). A field and its one question for now: nothing
 * shipped needs power, and the Generator that gives it comes with a later batch — blow it up and what it fed stops.
 */
import * as smath from "../../core/smath";
import { BUILDINGS } from "../content";
import type { SimRead } from "../context";
import { friendly } from "../teams/teams";
import { BUILDING } from "./building";
import type { BuildingDef, BuildingEntity } from "./types";

/** Does building `e` have the power it needs — none asked, or a giver of its side standing whole in range? */
export function powered(ctx: SimRead, e: Readonly<BuildingEntity>, def: BuildingDef): boolean {
  if (!def.power?.needs) return true;
  const side = { id: e.owner, team: e.team };
  for (const o of ctx.world.all(BUILDING)) {
    if (o === e || o.progress < 1) continue;
    const gives = BUILDINGS.get(o.def).power?.gives ?? 0;
    if (gives <= 0 || smath.hypot(o.x - e.x, o.y - e.y) > gives) continue;
    if (friendly(ctx.state, side, { id: o.owner, team: o.team })) return true;
  }
  return false;
}
