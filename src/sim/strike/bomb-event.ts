/** What the bomb says (`bomb`, sim/events-strike.ts): the one way its modules announce what happened to it. */
import type { SimContext } from "../context";
import type { BombEntity } from "./bomb-types";

/** Say `what` of bomb `e` (`by`: whoever did it; `note`: the word the event's own documentation names). */
export function bombEvent(ctx: SimContext, what: string, e: Readonly<Pick<BombEntity, "id" | "x" | "y" | "team">>, by: number, note = ""): void {
  ctx.emit("bomb", { what, entityId: e.id, by, team: e.team, x: e.x, y: e.y, note });
}
