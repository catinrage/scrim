import { ammoChange } from "../hooks/control-values";
/**
 * The ammo box's crate restocking a crewed thing (docs/tracks/emplacements.md; Phase 6's hook: sim/supply/supply.ts
 * RESTOCKS "mounts"). A crate within reach of an emplacement tops up its mounts — an M2's belts, a mortar's shells —
 * when they are short of `need` of a full load (every mount's magazine and reserve), and spends one of its uses on it,
 * as it does on a soldier. Under infinite ammo there is nothing to restock.
 */
import { ITEMS } from "../content";
import type { SimContext } from "../context";
import type { Entity } from "../world/entity";
import { crewOf } from "./seats";
import type { CrewedEntity } from "./types";
import type { Known } from "../known";

/** Rounds short of a full load, and the full load, over `e`'s mounts (an item with a magazine that does not regrow). */
export function mountsShort(e: Readonly<Known<CrewedEntity>>): { short: number; full: number } {
  let short = 0;
  let full = 0;
  for (const m of e.mounts) {
    const ammo = ITEMS.get(m.item.def).ammo;
    if (!ammo || ammo.regen) continue;
    const load = ammo.magazine + ammo.reserve;
    full += load;
    short += Math.max(0, load - m.item.mag - m.item.reserve);
  }
  return { short, full };
}

/** "mounts": every mount of a crewed `e` full again — magazine and reserve — when it is short of `need` of a full load. */
export function restockMounts(ctx: SimContext, e: Entity, need: number): boolean {
  if (ctx.state.rules.infiniteAmmo || !crewOf(e)) return false;
  const crewed = e as CrewedEntity;
  const { short, full } = mountsShort(crewed);
  if (full <= 0 || short < need * full) return false;
  for (const m of crewed.mounts) {
    const ammo = ITEMS.get(m.item.def).ammo;
    if (!ammo || ammo.regen) continue;
    ammoChange(ctx, e.owner, m.item, { mag: Math.max(m.item.mag, ammo.magazine), reserve: Math.max(m.item.reserve, ammo.reserve) }, "refill");
  }
  return true;
}
