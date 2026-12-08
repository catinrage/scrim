/**
 * WORKS "supply" (sim/build/types.ts `SupplyWork`): a store — the Supply Depot's. Every `every` s, each living
 * friend of its side within `reach` m of its centre with a clear floor line to it, and each thing within reach, is
 * offered what it stocks: the ammo box's restocks (sim/supply/supply.ts RESTOCKS — "rounds": every gun's magazine
 * and spare rounds; "grenades": what is thrown, used up; "mounts": a nest's belts, a pit's shells), each when its
 * taker is short of the work's `need` of a full load. Each restock given is a `supply` event, as a crate's is (the
 * same sound; `left` -1: a depot does not run out). Under infinite ammo there is nothing to hand out.
 */
import * as smath from "../../core/smath";
import type { SimContext } from "../context";
import { tilesClear } from "../los";
import { RESTOCKS } from "../supply/supply";
import { friendly } from "../teams/teams";
import { TICK_DT } from "../types";
import { LAYER } from "../world/entity";
import type { BuildingEntity, SupplyWork, WorkState } from "./types";
import type { WorkBehaviour } from "./work-registry";

/** A store's state: seconds to its next round of restocks. */
export interface StoreState extends WorkState {
  clock: number;
}

const near: number[] = [];

export const STORE: WorkBehaviour<SupplyWork, StoreState> = {
  kind: "supply",
  init: (work) => ({ clock: work.every }),
  step(ctx, e, _def, work, st, powered) {
    if (!powered) return;
    st.clock -= TICK_DT;
    if (st.clock > 1e-9) return;
    st.clock += work.every;
    handOut(ctx, e, work);
  },
};

/** One round of restocks: every friend in reach it has a line to, then every thing in reach. */
function handOut(ctx: SimContext, e: BuildingEntity, work: SupplyWork): void {
  const side = { id: e.owner, team: e.team };
  for (const s of ctx.state.soldiers) {
    if (!s.alive || !friendly(ctx.state, side, s) || smath.hypot(s.x - e.x, s.y - e.y) > work.reach) continue;
    if (!tilesClear(ctx.map, e.x, e.y, s.x, s.y)) continue;
    for (const stock of work.stocks) if (RESTOCKS[stock]?.soldier?.(ctx, s, e, work)) given(ctx, e, s.id, stock);
  }
  if (!work.stocks.some((id) => RESTOCKS[id]?.entity)) return;
  for (const id of ctx.world.near(e.x, e.y, work.reach, LAYER.Body | LAYER.Interact, near)) {
    const o = ctx.world.get(id);
    if (!o || o === e) continue;
    for (const stock of work.stocks) if (RESTOCKS[stock]?.entity?.(ctx, o, e, work)) given(ctx, e, o.id, stock);
  }
}

/** A restock went to `to` (a soldier's id, or a thing's). */
function given(ctx: SimContext, e: BuildingEntity, to: number, stock: string): void {
  ctx.emit("supply", { entityId: e.id, to, def: e.def, stock, left: -1, x: e.x, y: e.y });
}
