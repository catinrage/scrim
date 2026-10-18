/**
 * Who knows where a mine is (`MineEntity.seen`, bits by team index): its own
 * side's team from the start; an enemy team once one of its living soldiers
 * has seen it — a hidden mine (a bounding mine's prongs, an AT plate in the
 * dirt: its definition's `hidden`) only from within `near` m, anything else
 * (a tripwire's box and its beam) from as far as sight reaches — eye to the
 * mine, walls, smoke and the weather's visibility in the way (sim/los.ts).
 * The team keeps knowing it (`mineSpotted` announces it once): its bots walk
 * round it, its players see it marked. Looked at every SPOT_EVERY ticks, a
 * mine's turn staggered by its id.
 */
import * as smath from "../../core/smath";
import type { SimContext } from "../context";
import { lineOfSight } from "../los";
import { eyeHeight } from "../stance";
import { hostile } from "../teams/teams";
import type { MineDef, MineEntity } from "./types";
import type { Known } from "../known";

/** Ticks between two looks at who can see a mine. */
export const SPOT_EVERY = 8;
/** How far an enemy spots a mine that does not hide (m), unless the weather's visibility is shorter. */
export const SPOT_FAR = 22;

/** The team bit of team index `team` (none for no team). */
export const teamBit = (team: number): number => (team >= 0 && team < 30 ? 1 << team : 0);

/** Does team `team` know where mine `m` is? (Of a mine whose `seen` a client was not told — it is a side's own — nobody is known to.) */
export const knows = (m: Readonly<Pick<Known<MineEntity>, "seen">>, team: number): boolean => ((m.seen ?? 0) & teamBit(team)) !== 0;

/** Look for enemies that see `m` now; a team seeing it for the first time learns where it is. */
export function spotMine(ctx: SimContext, m: MineEntity, def: MineDef): void {
  if (def.hidden?.untilTriggered) return;
  const st = ctx.state;
  if ((st.tick + m.id) % SPOT_EVERY !== 0) return;
  const reach = Math.min(def.hidden?.near ?? SPOT_FAR, st.rules.visibility);
  const side = { id: m.owner, team: m.team };
  const smokes = ctx.world.sightBlockers();
  for (const s of st.soldiers) {
    const bit = teamBit(s.team);
    if (!s.alive || bit === 0 || (m.seen & bit) !== 0 || !hostile(st, side, s)) continue;
    if (smath.hypot(s.x - m.x, s.y - m.y) > reach) continue;
    if (!lineOfSight(ctx.map, smokes, s.x, s.y, m.x, m.y, eyeHeight(s), m.z + def.body.z1)) continue;
    m.seen |= bit;
    m.seenAt = st.time;
    ctx.emit("mineSpotted", { entityId: m.id, def: m.def, team: s.team, by: s.id, x: m.x, y: m.y });
  }
}
