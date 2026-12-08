/**
 * WORKS "shield" (sim/build/types.ts `ShieldWork`; base war's HQ): while it is up (its state's `up`), every blow
 * that lands on its building stops on it — the structure is spared, and the blow is still a `buildingHit` of
 * nothing, so the shield is seen to take it. What raises and drops it is a mode's rule (sim/basewar/shield.ts:
 * `setShield`), never the building's own.
 */
import type { BuildingEntity, ShieldWork, WorkState } from "./types";
import type { WorkBehaviour } from "./work-registry";
import type { SimContext } from "../context";
import type { DamageInfo } from "../damage/types";

/** A shield's state: whether it is up. */
export interface ShieldState extends WorkState {
  up: boolean;
}

export const SHIELD: WorkBehaviour<ShieldWork, ShieldState> = {
  kind: "shield",
  init: () => ({ up: true }),
  struck(ctx, e, _def, _work, st, info) {
    if (!st.up) return false;
    turned(ctx, e, info);
    return true;
  },
};

/** A blow the shield stopped: a hit of nothing on the building, where it landed. */
function turned(ctx: SimContext, e: Readonly<BuildingEntity>, info: DamageInfo): void {
  ctx.emit("buildingHit", { entityId: e.id, def: e.def, attackerId: info.attackerId, source: info.source, damage: 0, hpLeft: e.hp, x: info.x, y: info.y, z: info.z, angle: info.angle, damageType: info.type, head: false });
}
