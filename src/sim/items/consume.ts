/**
 * Consumables (the `consume` behaviour: a bandage, a medkit, an ammo pack).
 * Fire pressed with one up in hand starts a channel of the action's `time`
 * (sim/items/channel.ts) that needs Fire held all along: let go, switch away
 * or die and nothing happens. When it runs its time one of the stack is used
 * (`use`) and what it does follows: `heal` hit points — at once, or over
 * `healOver` seconds as the `mending` status (sim/damage/status-phase.ts) —,
 * the statuses its `cleanse` tags end (a bandage's "bandage" ends bleeding),
 * and with `refill` every carried gun's spare rounds are back. Then the next
 * of it comes up after its draw time, or the belt's next kind, or what was
 * held before (`useUp`; infinite ammo never uses one up).
 */
import { ITEMS } from "../content";
import type { SimContext } from "../context";
import { heal } from "../damage/heal";
import { applyStatus, cleanse } from "../damage/status";
import type { Soldier } from "../state";
import type { ActionBehaviour } from "./behaviour-registry";
import { startChannel } from "./channel";
import { refillReserves, stocked, type ItemInstance } from "./inventory";
import { useUp } from "./switching";
import type { ConsumeAction, ItemDef } from "./types";

/** The status a heal over time doses: its amount is hit points a second (content/statuses.ts). */
export const MENDING = "mending";

/** An item's consume action, if Fire or Alt is one. */
const consumeOf = (def: ItemDef): ConsumeAction | null =>
  def.fire?.kind === "consume" ? def.fire : def.alt?.kind === "consume" ? def.alt : null;

/** Consumables: a press starts the channel (its button held all along), or uses one at once. Soldiers only. */
export const consumeBehaviour: ActionBehaviour<ConsumeAction> = {
  kind: "consume",
  onPress: false,
  use(ctx, w, item, def, action, button) {
    const s = w.soldier;
    if (!s || !item || !button.pressed || w.hands.drawTimer > 0 || !stocked(item, ctx.state.rules)) return false;
    if (action.time > 0) startChannel(ctx, s, "consume", item, action.time, button.bit, action.breaks);
    else consume(ctx, s, item, def, action);
    return false;
  },
  botPress: () => "tap",
  finish(ctx, s, item, def) {
    const action = consumeOf(def);
    if (action) consume(ctx, s, item, def, action);
  },
};

/** One of `item` is used: `use`, its heal, its cleansing, its refill, then the next thing is raised. */
function consume(ctx: SimContext, s: Soldier, item: ItemInstance, def: ItemDef, action: ConsumeAction): void {
  ctx.emit("use", { soldierId: s.id, item: def.id });
  if (action.heal > 0 && action.healOver > 0) applyStatus(ctx, s, MENDING, action.heal / action.healOver, { source: def.id, by: s.id, hold: action.healOver });
  else if (action.heal > 0) heal(ctx, s.id, action.heal, def.id);
  for (const tag of action.cleanse) cleanse(ctx, s, tag);
  if (action.refill) refillReserves(s, ctx);
  useUp(ctx, s, item, ITEMS.get(item.def).drawTime);
}
