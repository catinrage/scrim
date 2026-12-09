/**
 * Detonators (the `detonate` behaviour: a satchel charge's Alt). On a press,
 * every entity of the kind the action names that the soldier owns — placed
 * or thrown — is set off, oldest first: the kind's `detonate` does what going
 * off means for it (a satchel's blast, P4's payloads) and removes it or not.
 * The `detonate` event comes first, with how many went. A detonator stays in
 * hand with none of its stack left, so what is out there can still be set
 * off (sim/items/inventory.ts `carried`).
 */
import { BUTTON } from "../command";
import { isPrediction } from "../context";
import { entityKinds } from "../world/kind-registry";
import type { ActionBehaviour } from "./behaviour-registry";
import { stocked } from "./inventory";
import { useUp } from "./switching";
import type { DetonateAction } from "./types";

/**
 * On a press: if Alt is pressed near a stickable surface (car, wall, building, prop, body) and the action has `stick`
 * with a charge stocked, press the charge directly onto that surface; otherwise set off everything of its kind the
 * wielder owns (and V / Gadget always detonates).
 */
export const detonateBehaviour: ActionBehaviour<DetonateAction> = {
  kind: "detonate",
  onPress: true,
  use(ctx, w, item, def, action, button) {
    const kind = entityKinds()[action.entity];
    if (button.bit !== BUTTON.Gadget && action.stick && kind?.stick && w.soldier && item && stocked(item, ctx.state.rules) && w.hands.actionTimer <= 0) {
      const placed = kind.stick(ctx, w.soldier, action.stick.projectile, def.id, action.stick.reach);
      if (placed) {
        ctx.emit("deploy", { soldierId: w.id, item: def.id, entityId: placed.entityId, kind: kind.id, x: placed.x, y: placed.y, z: placed.z, angle: placed.angle });
        if (!isPrediction(ctx)) useUp(ctx, w.soldier, item, action.stick.redraw);
        w.hands.actionTimer = action.stick.swing;
        return false;
      }
    }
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
