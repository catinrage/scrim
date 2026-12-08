/**
 * The sustain behaviour (light and shadow: `SustainAction` — a column of sunlight called down and dragged): an area
 * that stands for as long as its button is held.
 *
 * Every tick it is on (the trigger gate, sim/items/trigger.ts: a `hold` trigger at a round a tick — overheated or
 * with an empty cell it is off) it spends a round of the magazine, heats the item, and:
 *
 * - with no area of its own standing, **starts one** at the wielder's aim point — pulled in to the area's own reach
 *   (`AreaDef.follow.range`; unbounded without one) and held to the map —, owned by the wielder and named after the
 *   item (its kills are the item's). It swells from nothing as its definition says: a call takes a moment to come
 *   down, and letting go to call it somewhere else costs that moment again;
 * - with one standing, **keeps it from fading**: its age is held just short of its last `fade` seconds. Where it goes
 *   meanwhile is the area's own (`AreaDef.follow`: after the aim, at its capped speed — sim/areas/follow.ts).
 *
 * Nothing else: let go, the area's age runs on and it fades out by itself.
 */
import { AREA, startArea } from "../areas/area";
import { aimSpot } from "../areas/follow";
import type { AreaEntity } from "../areas/types";
import { AREAS } from "../content";
import { isPrediction, type SimContext } from "../context";
import { TICK_DT } from "../types";
import type { ActionBehaviour } from "./behaviour-registry";
import type { ItemInstance } from "./inventory";
import { spendRound } from "./reload";
import { pullTrigger } from "./trigger";
import type { ItemDef, SustainAction } from "./types";
import type { Wielder } from "./wielder";

/** An area held up: held down, a tick of it every tick the trigger lets through. */
export const sustainBehaviour: ActionBehaviour<SustainAction> = {
  kind: "sustain",
  onPress: false,
  use: (ctx, w, item, def, action, button) => item !== null && pullTrigger(ctx, w, item, def, action, button, sustain),
  botPress: () => "hold",
};

const spot = { x: 0, y: 0 };

/** The area of definition `area` that soldier `owner` holds up now (the oldest of them), if any. */
export function sustained(ctx: Pick<SimContext, "world">, owner: number, area: string): AreaEntity | undefined {
  for (const a of ctx.world.all(AREA)) if (a.owner === owner && a.def === area && !a.dead) return a;
  return undefined;
}

/** One tick of the action from `item` (the trigger gate let it through): its area started, or kept from fading. */
function sustain(ctx: SimContext, w: Wielder, def: ItemDef, action: SustainAction, item: ItemInstance): void {
  const h = w.hands;
  h.shotCount++;
  // The hands worked it this tick (the bots' burst clock, the rig, what a shot breaks).
  h.sinceShot = 0;
  if (!spendRound(ctx.state.rules, item, ctx, w.id)) return;
  // A prediction neither starts nor feeds an area: it is the world's.
  if (isPrediction(ctx)) return;
  const area = AREAS.get(action.area);
  const mine = sustained(ctx, w.id, area.id);
  if (mine) {
    // Kept whole: never into its last `fade` seconds while it is held.
    const hold = mine.duration - area.fade - TICK_DT;
    if (mine.duration >= 0 && mine.age > hold) mine.age = Math.max(0, hold);
    return;
  }
  aimSpot(w, area.follow?.range ?? Number.POSITIVE_INFINITY, spot);
  const x = Math.min(ctx.map.w - 1e-3, Math.max(1e-3, spot.x));
  const y = Math.min(ctx.map.h - 1e-3, Math.max(1e-3, spot.y));
  startArea(ctx, area.id, { x, y, owner: w.id, team: w.team, item: def.id, source: -1 });
}
