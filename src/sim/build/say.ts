/**
 * What a building announces (sim/events.ts `building`): one event for everything it does in its life, by `what`.
 */
import type { SimContext } from "../context";
import type { BuildingEntity } from "./types";
import type { Known } from "../known";

/** Building `e` did `what` ("site", "built", "on", "lit", "head" …), soldier `by` behind it (-1: nobody). */
export function say(ctx: SimContext, e: Readonly<Known<BuildingEntity>>, what: string, by = -1): void {
  ctx.emit("building", { entityId: e.id, def: e.def, what, by, x: e.x, y: e.y, angle: e.angle, value: e.progress });
}
