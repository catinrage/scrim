/**
 * The forward pads (base war): open ground mid-map. A side takes one by standing on it alone — its living units
 * (sim/units/) and soldiers within PAD_RADIUS of its middle, nobody else's — for `padTime` s. A pad
 * with a building on it is that building's side's until the building falls. A pad held gates its side's HQ shield
 * (sim/basewar/shield.ts) and may carry one building of its side (sim/basewar/orders.ts).
 */
import * as smath from "../../core/smath";
import { PAD_RADIUS } from "../content/basewar";
import type { SimContext, SimRead } from "../context";
import { TICK_DT } from "../types";
import { gone } from "../world/entity";
import { unitsNear } from "../units";
import { padSpots } from "./map";
import type { BaseWarPad, BaseWarState } from "./types";

/** The map's pads as a match begins: nobody's, nothing on them. */
export const freshPads = (ctx: Pick<SimRead, "map">): BaseWarPad[] =>
  padSpots(ctx.map.data).map((p) => ({ lane: p.lane, order: p.order, x: p.x, y: p.y, team: -1, taker: -1, taking: 0, building: -1 }));

/** How many of team `team` stand on pad `p`: its living units and soldiers there. */
function onPad(ctx: SimRead, p: Readonly<BaseWarPad>, team: number): number {
  let n = unitsNear(ctx, p.x, p.y, PAD_RADIUS, team);
  for (const s of ctx.state.soldiers) if (s.alive && s.team === team && smath.hypot(s.x - p.x, s.y - p.y) <= PAD_RADIUS) n++;
  return n;
}

/** The pad (index) within PAD_RADIUS of (x, y), or -1. */
export function padAt(st: Readonly<BaseWarState>, x: number, y: number): number {
  return st.pads.findIndex((p) => smath.hypot(p.x - x, p.y - y) <= PAD_RADIUS);
}

/** One tick of the pads: who stands on each, who takes it; each side's count of pads held. */
export function stepPads(ctx: SimContext, st: BaseWarState): void {
  st.pads.forEach((p, i) => {
    if (p.building >= 0) {
      const b = ctx.world.get(p.building);
      if (!b || gone(b)) p.building = -1;
    }
    let taker = -1;
    for (let team = 0; team < st.sides.length; team++) {
      if (onPad(ctx, p, team) === 0) continue;
      taker = taker === -1 ? team : -2;
    }
    // Nobody, or more than one side: nothing moves. A pad with a building stands as its side's.
    if (taker < 0 || taker === p.team || p.building >= 0) {
      p.taker = -1;
      p.taking = 0;
      return;
    }
    if (p.taker !== taker) {
      p.taker = taker;
      p.taking = 0;
    }
    p.taking += TICK_DT;
    if (p.taking + 1e-9 < st.padTime) return;
    p.team = taker;
    p.taker = -1;
    p.taking = 0;
    ctx.emit("basewar", { what: "pad", team: taker, value: i, id: -1, x: p.x, y: p.y });
  });
  st.sides.forEach((side, team) => (side.pads = st.pads.filter((p) => p.team === team).length));
}
