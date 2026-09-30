/**
 * The Gadget button (V, BUTTON.Gadget; foundation P3c): pressed, whatever is
 * in hand, it works the soldier's detonators — each carried item with a
 * detonate action (Fire or Alt: the satchel charge's) sets off every entity
 * of its kind the soldier owns (sim/items/detonate.ts), once per kind — so a
 * soldier can throw its satchels, raise its rifle and blow them when the
 * enemy walks in. With nothing out, the detonator only clicks (`detonate`,
 * count 0). Later the riot shield's bash shares the button (its worn item).
 */
import { BUTTON } from "../command";
import { ITEMS } from "../content";
import type { SimContext } from "../context";
import type { Soldier } from "../state";
import type { ButtonState } from "./behaviours";
import { detonateBehaviour } from "./detonate";
import type { DetonateAction, ItemDef } from "./types";
import { wielderOf } from "./wielder";

/** The press that works a detonator from the belt. */
const PRESS: ButtonState = { held: true, pressed: true, cycling: false, bit: BUTTON.Gadget };

/** The item's detonate action, if Fire or Alt is one. */
const detonatorOf = (def: ItemDef): DetonateAction | null =>
  def.fire?.kind === "detonate" ? def.fire : def.alt?.kind === "detonate" ? def.alt : null;

/** V pressed: every detonator carried sets off what of its kind the soldier owns, once per kind, in the inventory's order. */
export function pressGadget(ctx: SimContext, s: Soldier): void {
  const done: string[] = [];
  for (const it of s.items) {
    const def = ITEMS.get(it.def);
    const action = detonatorOf(def);
    if (!action || done.includes(action.entity)) continue;
    done.push(action.entity);
    detonateBehaviour.use(ctx, wielderOf(s), it, def, action, PRESS);
  }
}
