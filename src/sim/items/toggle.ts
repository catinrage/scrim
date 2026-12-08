import { control } from "../hooks/control";
/**
 * Toggles (docs/design/foundation.md §3.5, the `toggle` behaviour): on a
 * press, after the action's `time` (a channel: sim/items/channel.ts; 0: at
 * once), an item changes —
 * - `what: "mode"`: to its next mode (`ItemDef.modes`, round to the first): a
 *   fire selector's auto → burst → semi, a suppressor screwed on or off
 *   (sim/items/modes.ts: the mode reshapes its Fire);
 * - `what: "worn"`: switched on or off (`ItemInstance.on`): a light on a gun,
 *   a lamp in hand.
 *
 * Worn equipment (the equipment category, `ItemDef.worn`) is never held: it
 * is toggled by `Command.equip`, the slot it is worn in (WORN_SLOTS: face,
 * eyes, arm), over its `worn.toggle` time — the same channel, the same
 * `toggle` event. While it is on its passive works (sim/items/passives.ts;
 * a battery drains: sim/items/regen.ts). One whose battery is flat will not
 * switch on. Equipment with a use of its own (`WornDef.use`: an hourglass)
 * is used by its slot's key instead (sim/items/worn-use.ts).
 */
import { ITEMS } from "../content";
import type { SimContext } from "../context";
import type { Soldier } from "../state";
import type { ActionBehaviour } from "./behaviour-registry";
import { startChannel } from "./channel";
import type { Carrying, ItemInstance, ItemLike } from "./inventory";
import { canSwitchOn } from "./regen";
import { useWorn } from "./worn-use";
import { WORN_SLOTS, type ItemDef, type ToggleAction } from "./types";

/** An item's toggle, if Fire or Alt is one. */
const toggleOf = (def: ItemDef): ToggleAction | null =>
  def.fire?.kind === "toggle" ? def.fire : def.alt?.kind === "toggle" ? def.alt : null;

/** Toggles: at once, or over the action's time with the soldier's hands busy (a mount's toggles are at once). */
export const toggleBehaviour: ActionBehaviour<ToggleAction> = {
  kind: "toggle",
  onPress: true,
  use(ctx, w, item, def, action) {
    if (!item || !changes(item, def, action.what)) return false;
    if (w.soldier && action.time > 0) startChannel(ctx, w.soldier, "toggle", item, action.time, 0);
    else toggleNow(ctx, w.id, item, def, action.what);
    return false;
  },
  botPress: () => "tap",
  finish(ctx, s, item, def) {
    const what = toggleOf(def)?.what ?? "worn";
    if (changes(item, def, what)) toggleNow(ctx, s.id, item, def, what);
  },
};

/** A toggle of `what` would change `item`: a next mode to go to; a flat battery never switches on (sim/items/regen.ts). */
function changes(item: ItemInstance, def: ItemDef, what: ToggleAction["what"]): boolean {
  if (what === "mode") return (def.modes?.length ?? 0) > 1;
  return item.on || canSwitchOn(item, def);
}

/** Toggle `item` now: its next mode, or on / off. Emits `toggle` (`soldierId`: who toggled it). */
export function toggleNow(ctx: SimContext, soldierId: number, item: ItemInstance, def: ItemDef, what: ToggleAction["what"]): void {
  if (what === "mode") {
    let next = (item.mode + 1) % Math.max(1, def.modes?.length ?? 1);
    if (ctx.hooks.weaponModeChange.size > 0) {
      const p = control(ctx, "weaponModeChange", { soldierId, item: def.id, uid: item.uid, from: item.mode, to: next });
      if (!p || !def.modes?.[p.to]) return;
      next = p.to;
    }
    item.mode = next;
  }
  else item.on = !item.on;
  ctx.emit("toggle", { soldierId, item: def.id, what, mode: item.mode, on: item.on });
}

/** The equipment `s` wears in worn slot `slot` (an index into WORN_SLOTS), or null. */
export function wornIn<I extends ItemLike>(s: Carrying<I>, slot: number): I | null {
  const name = WORN_SLOTS[slot];
  if (name === undefined) return null;
  for (const it of s.items) if (ITEMS.get(it.def).worn?.slot === name) return it;
  return null;
}

/**
 * `Command.equip`: toggle what `s` wears in slot `slot`, over its toggle time
 * (the hands busy meanwhile), unless its hands are busy already (`busy`: a
 * channel ran this tick) or nothing is worn there (or it would not change: a
 * flat battery). Equipment that is used instead (`WornDef.use`) is used at
 * once, busy hands or not.
 */
export function toggleWorn(ctx: SimContext, s: Soldier, slot: number, busy = false): void {
  if (slot < 0) return;
  const it = wornIn(s, slot);
  if (!it) return;
  const def = ITEMS.get(it.def);
  // Used, not switched (an hourglass): its use, at once, whatever the hands are doing.
  if (def.worn?.use) {
    useWorn(ctx, s, it, def, def.worn.use);
    return;
  }
  // Not switched at all (a cloak): its key does nothing.
  if (def.worn?.fixed) return;
  if (busy || s.busy || !changes(it, def, "worn")) return;
  const time = def.worn?.toggle ?? 0;
  if (time > 0) startChannel(ctx, s, "toggle", it, time, 0);
  else toggleNow(ctx, s.id, it, def, "worn");
}
