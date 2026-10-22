import { ammoChange } from "../hooks/control-values";
/**
 * An en-bloc clip (`ReloadDef.clip`: an M1 Garand's eight rounds, held together in a spring-steel clip that goes
 * into the rifle with them). The rifle is loaded with a whole clip and never topped up:
 *
 * - the last round fired throws the empty clip up out of the action — the `clip` event with no rounds in it: its
 *   ping, the sound everyone knows;
 * - a reload while rounds are left throws the part-spent clip out first, its rounds with it (Day of Defeat's: they
 *   are gone, not put back in the pouch), then loads a full one — the same `clip` event, its rounds counted.
 *
 * Under the sandbox's "No reloads" no round is spent, so the clip never runs out.
 */
import type { SimContext } from "../context";
import type { ItemInstance } from "./inventory";
import type { ItemDef } from "./types";
import { mountOf, type Hands } from "./wielder";

/** Is `def`'s magazine an en-bloc clip? */
export function isClip(def: ItemDef): boolean {
  const reload = def.ammo?.reload;
  return reload?.kind === "mag" && reload.clip === true;
}

/** A round has just left `item`: the last one of an en-bloc clip throws the empty clip out. */
export function afterRound(ctx: SimContext, w: Hands, item: ItemInstance, def: ItemDef): void {
  if (item.mag === 0 && isClip(def)) ctx.emit("clip", { soldierId: w.id, weapon: def.id, rounds: 0, ...mountOf(w) });
}

/** A reload begins: a part-spent en-bloc clip is thrown out first, the rounds still in it lost with it. */
export function throwPartClip(ctx: SimContext, w: Hands, item: ItemInstance, def: ItemDef): void {
  if (item.mag <= 0 || !isClip(def)) return;
  const rounds = item.mag;
  if (!ammoChange(ctx, w.id, item, { mag: 0 }, "clip")) return;
  ctx.emit("clip", { soldierId: w.id, weapon: def.id, rounds, ...mountOf(w) });
}
