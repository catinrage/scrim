/**
 * The forward pads (base war): open ground mid-map, each beside its lane's street. A side takes one by standing on it
 * alone — its living units (sim/units/) and soldiers within its reach (out to the street), nobody else's — for
 * `padTime` s; the count ebbs while nobody is there, and holds while it is contested. A pad
 * with a building on it is that building's side's until the building falls. A pad held gates its side's HQ shield
 * (sim/basewar/shield.ts) and may carry one building of its side (sim/basewar/orders.ts).
 */
import * as smath from "../../core/smath";
import { PAD_RADIUS } from "../content/basewar";
import type { SimContext, SimRead } from "../context";
import { TICK_DT } from "../types";
import { gone } from "../world/entity";
import { unitsNear } from "../units";
import { lanePaths, offPath, padSpots } from "./map";
import type { BaseWarPad, BaseWarState } from "./types";

/** The map's pads as a match begins: nobody's, nothing on them. */
export const freshPads = (ctx: Pick<SimRead, "map">): BaseWarPad[] =>
  padSpots(ctx.map.data).map((p) => ({ lane: p.lane, order: p.order, x: p.x, y: p.y, team: -1, taker: -1, taking: 0, building: -1, reach: reachOf(ctx, p) }));

/** How far beyond its lane's street a pad may lie and still be taken from it (m): a squad's width. */
const STREET_SPILL = 3;

/** How far from pad `p`'s middle its takers stand: PAD_RADIUS, or out to its lane's street and a little past. */
function reachOf(ctx: Pick<SimRead, "map">, p: { readonly lane: number; readonly x: number; readonly y: number }): number {
  const off = offPath(lanePaths(ctx.map.data)[p.lane] ?? [], p.x, p.y);
  return Number.isFinite(off) ? Math.max(PAD_RADIUS, off + STREET_SPILL) : PAD_RADIUS;
}

/** How fast a pad's count ebbs while nobody stands on it, against how fast it fills (s a s). */
const PAD_EBB = 0.5;

/** How many of team `team` stand on pad `p`: its living units and soldiers within its reach. */
function onPad(ctx: SimRead, p: Readonly<BaseWarPad>, team: number): number {
  const r = p.reach ?? PAD_RADIUS;
  let n = unitsNear(ctx, p.x, p.y, r, team);
  for (const s of ctx.state.soldiers) if (s.alive && s.team === team && smath.hypot(s.x - p.x, s.y - p.y) <= r) n++;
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
    // A pad with a building stands as its side's; one its holders stand on is theirs still.
    if (taker === p.team || p.building >= 0) {
      p.taker = -1;
      p.taking = 0;
      return;
    }
    // Contested, the count holds; left empty, it ebbs (a lane's squads go by in a stream, with gaps).
    if (taker === -2) return;
    if (taker === -1) {
      p.taking = Math.max(0, p.taking - TICK_DT * PAD_EBB);
      if (p.taking === 0) p.taker = -1;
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
