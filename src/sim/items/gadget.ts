/**
 * The Gadget button (V, BUTTON.Gadget; foundation P3c): pressed, whatever is
 * in hand, it works the soldier's detonators — each carried item with a
 * detonate action (Fire or Alt: the satchel charge's) sets off every entity
 * of its kind the soldier owns (sim/items/detonate.ts), once per kind — so a
 * soldier can throw its satchels, raise its rifle and blow them when the
 * enemy walks in. With nothing of its out there it does nothing: V is also
 * the bash of a riot shield in hand (sim/melee/shield-hands.ts). An item
 * bound to what it threw (sim/items/throw.ts: a rift dagger) is its own
 * detonator: V sets that off too, whatever is in hand.
 */
import { BUTTON } from "../command";
import { ITEMS } from "../content";
import type { SimContext } from "../context";
import type { Soldier } from "../state";
import type { ButtonState } from "./behaviour-registry";
import { detonateBehaviour } from "./detonate";
import { boundThrow, setOffBound } from "./throw";
import type { DetonateAction, ItemDef } from "./types";
import { wielderOf } from "./wielder";
import { entityKinds } from "../world/kind-registry";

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
    // Bound to what it threw: that goes off (nothing out there: nothing happens).
    const bound = boundThrow(def);
    if (bound) setOffBound(ctx, s.id, def, bound);
    const action = detonatorOf(def);
    if (!action || done.includes(action.entity)) continue;
    done.push(action.entity);
    // Only with something of its out there (V is also a shield's bash: sim/melee/shield-hands.ts).
    if (outThere(ctx, s, action)) detonateBehaviour.use(ctx, wielderOf(s), it, def, action, PRESS);
  }
}

/** Does soldier `s` own anything out there that the detonator `action` sets off? */
function outThere(ctx: SimContext, s: Soldier, action: DetonateAction): boolean {
  const kind = entityKinds()[action.entity];
  if (!kind) return false;
  for (const e of ctx.world.all(kind)) if (e.owner === s.id && (kind.detonable?.(e) ?? true)) return true;
  return false;
}
