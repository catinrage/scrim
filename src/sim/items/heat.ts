/**
 * Heat (`ItemDef.heat`: the M134, mounted machine guns, later the laser
 * rifle): an item that overheats. Every round it fires heats it by
 * `perShot` (`ItemInstance.heat`, 0..1 — what the HUD's heat bar shows); on
 * every tick it is not being fired it cools by `coolPerSecond`, in hand or
 * not (sim/items/carry.ts). At `lockAt` it overheats (`ItemInstance.locked`):
 * the trigger takes no press and no round goes off until it has cooled to
 * `unlockAt` — a forced cooldown. The `overheat` event says when it locks
 * and when it frees. The heat stays with the item (a hot gun let go of is
 * still hot when picked up).
 */
import type { SimContext } from "../context";
import type { ItemInstance } from "./inventory";
import type { ItemDef } from "./types";
import { mountOf, type Hands } from "./wielder";

/** A round went off: the item heats, and locks at its limit. */
export function heatUp(ctx: SimContext, w: Hands, item: ItemInstance, def: ItemDef): void {
  const heat = def.heat;
  if (!heat) return;
  item.heat = Math.min(1, item.heat + heat.perShot);
  if (item.locked || item.heat < heat.lockAt) return;
  item.locked = true;
  ctx.emit("overheat", { soldierId: w.id, item: def.id, locked: true, ...mountOf(w) });
}

/** One tick not firing it (`dt` s): the item cools, and frees once cool enough. `soldierId` is who carries it. */
export function coolDown(ctx: SimContext, soldierId: number, item: ItemInstance, def: ItemDef, dt: number): void {
  const heat = def.heat;
  if (!heat || item.heat <= 0) return;
  item.heat = Math.max(0, item.heat - heat.coolPerSecond * dt);
  if (!item.locked || item.heat > heat.unlockAt) return;
  item.locked = false;
  ctx.emit("overheat", { soldierId, item: def.id, locked: false });
}
