import { control } from "../hooks/control";
/**
 * Scopes: the level a pair of hands sees through (0 unscoped). Alt on a
 * zoom action steps it through the levels and off (the Longshot: 1, 2, off);
 * a reload, a switch and death put it down.
 */
import type { SimContext } from "../context";
import type { ActionBehaviour } from "./behaviour-registry";
import type { ZoomAction } from "./types";
import { mountOf, type Hands } from "./wielder";

/** A scope on Alt: each press, the next level, then off (only when the item is up and not reloading: sim/items/hands.ts). */
export const zoomBehaviour: ActionBehaviour<ZoomAction> = {
  kind: "zoom",
  onPress: true,
  use(ctx, w, item, def, action) {
    let to = (w.hands.scope + 1) % (action.levels + 1);
    if (ctx.hooks.weaponModeChange.size) {
      const p = control(ctx, "weaponModeChange", { soldierId: w.id, item: def.id, uid: item?.uid ?? -1, from: w.hands.scope, to });
      if (!p || p.to < 0 || p.to > action.levels) return false;
      to = p.to;
    }
    scopeTo(ctx, w, to);
    return false;
  },
  botPress: () => "tap",
};

/** Change the scope level of these hands, announcing it. */
export function scopeTo(ctx: SimContext, w: Hands, level: number): void {
  if (w.hands.scope === level) return;
  w.hands.scope = level;
  ctx.emit("scope", { soldierId: w.id, level, ...mountOf(w) });
}
