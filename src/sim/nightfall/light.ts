/**
 * What light does to the Hollow, and what the dark gives back (Nightfall; the numbers are content/nightfall.ts
 * HOLLOW_LIGHT), once a tick for each living Hollow, in the mode's phase:
 *
 * - **searing**: it stands in the light of an area whose definition is one of `sear.areas` (a flare's), a line from the
 *   light reaching its eyes (the light's own rule: sim/areas/swallow.ts `lightLine`) — slowed hard, and burned; the
 *   burn is credited to whoever lit it;
 * - **glare**: else, a light that is not its own falls on it — a flashlight's beam, a lamp's pool, a fire's light (the
 *   dark rule's own, sim/dark-sight.ts `lightOn`: one rule for what light falls on a body) — slowed;
 * - **shrouded**: else, in the dark (its exposure no more than `shroud.exposure`): blows find little of it;
 * - **mending**: in the dark (its exposure no more than `mend.exposure`) and unhurt for `mend.calm` s, it heals.
 *
 * Each is a status of its own (content/nightfall.ts), held a moment past the light: a dose when it begins (the
 * `status` event says so), its hold kept up while it lasts (no event a tick). Deterministic; nothing drawn.
 */
import { AREAS } from "../content";
import { HOLLOW_LIGHT } from "../content/nightfall";
import { AREA } from "../areas/area";
import type { AreaEntity } from "../areas/types";
import { lightLine } from "../areas/swallow";
import type { SimContext } from "../context";
import { DARK_SIGHT, lightOn } from "../dark-sight";
import { applyStatus, holdStatus } from "../damage/status";
import type { Soldier } from "../state";
import { eyeHeight } from "../stance";
import { actorOf } from "../teams/actors";
import { LAYER } from "../world/entity";
import { TICK_DT } from "../types";
import { isHollow } from "./state";

/** The ids a query found (reused). */
const ids: number[] = [];

/** The area whose searing light falls on `s` most (null: none does). */
function searedBy(ctx: SimContext, s: Soldier): AreaEntity | null {
  const sears = HOLLOW_LIGHT.sear.areas;
  let reach = 0;
  for (const id of sears) reach = Math.max(reach, AREAS.find(id)?.light ?? 0);
  if (reach <= 0) return null;
  let best: AreaEntity | null = null;
  let most = 0;
  for (const id of ctx.world.near(s.x, s.y, reach, LAYER.Area, ids)) {
    const a = ctx.world.get(id);
    if (a?.kind !== AREA.id) continue;
    const area = a as AreaEntity;
    if (!sears.includes(area.def)) continue;
    const light = (AREAS.get(area.def).light ?? 0) * area.strength;
    const d2 = (s.x - area.x) * (s.x - area.x) + (s.y - area.y) * (s.y - area.y);
    if (light <= 0 || d2 > light * light || area.strength <= most) continue;
    if (!lightLine(ctx, area.x, area.y, DARK_SIGHT.areaZ, s.x, s.y, eyeHeight(s))) continue;
    best = area;
    most = area.strength;
  }
  return best;
}

/** Keep status `id` on `s` for `hold` s more — a dose (and its event) only when it has none. */
function keepOn(ctx: SimContext, s: Soldier, id: string, hold: number, source: string, by: number): void {
  if (holdStatus(s, id, hold)) return;
  applyStatus(ctx, s, id, 1, { source, by, hold });
}

/** It has gone unhurt this long (s). */
const calmFor = (ctx: SimContext, s: Soldier): number => (s.lastHit ? (ctx.state.tick - s.lastHit.tick) * TICK_DT : Infinity);

/** What light and dark do to each living Hollow this tick (see the header). */
export function stepHollowLight(ctx: SimContext): void {
  const { glare, sear, mend, shroud } = HOLLOW_LIGHT;
  for (const s of ctx.state.soldiers) {
    if (!s.alive || !isHollow(s)) continue;
    const flare = searedBy(ctx, s);
    if (flare) {
      keepOn(ctx, s, sear.status, sear.hold, flare.def, flare.owner);
      continue;
    }
    if (lightOn(ctx, s)) {
      keepOn(ctx, s, glare.status, glare.hold, "world", -1);
      continue;
    }
    // In the dark: shrouded; and, unhurt a while, it mends (only what is hurt mends).
    if (s.exposure <= shroud.exposure) keepOn(ctx, s, shroud.status, shroud.hold, "world", -1);
    if (s.hp < actorOf(s).hp && s.exposure <= mend.exposure && calmFor(ctx, s) >= mend.calm) keepOn(ctx, s, mend.status, mend.hold, "world", -1);
  }
}
