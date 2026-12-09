/**
 * Detonators (the `detonate` behaviour: a satchel charge's Alt). On a press,
 * every entity of the kind the action names that the soldier owns — placed
 * or thrown — is set off, oldest first: the kind's `detonate` does what going
 * off means for it (a satchel's blast, P4's payloads) and removes it or not.
 * The `detonate` event comes first, with how many went. A detonator stays in
 * hand with none of its stack left, so what is out there can still be set
 * off (sim/items/inventory.ts `carried`).
 */
import { isPrediction } from "../context";
import { entityKinds } from "../world/kind-registry";
import type { ActionBehaviour } from "./behaviour-registry";
import type { DetonateAction } from "./types";

/** On a press: set off everything of its kind the wielder owns. */
export const detonateBehaviour: ActionBehaviour<DetonateAction> = {
  kind: "detonate",
  onPress: true,
  use(ctx, w, _item, def, action) {
    const kind = entityKinds()[action.entity];
    if (!kind?.detonate) throw new Error(`Entity kind "${action.entity}" cannot be detonated (a detonate action names a kind that can)`);
    // Only what waits for a detonator (a satchel lying there, not a grenade of the same kind in flight).
    const mine = ctx.world.all(kind).filter((e) => e.owner === w.id && (kind.detonable?.(e) ?? true));
    ctx.emit("detonate", { soldierId: w.id, item: def.id, kind: kind.id, count: mine.length });
    // A prediction sets nothing off (sim/predict.ts): the press is the soldier's, the blasts are the server's.
    if (isPrediction(ctx)) return false;
    for (const e of mine) if (!e.dead) kind.detonate(ctx, e, w.id);
    return false;
  },
  botPress: () => "tap",
};
