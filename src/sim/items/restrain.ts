/**
 * Restraints (the `restrain` behaviour: handcuffs, content/heist.ts). A
 * soldier who carries one and presses E within its reach of an enemy held by
 * the status it needs (a taser's stun) starts a channel of the action's
 * `time` on him — E held all along; let go, walk off or be hit and it is
 * lost. While his hands work, the hold on the enemy does not run out: the
 * status that held him is kept on for the channel's length, so he neither
 * gets up nor crawls off under them. When the channel has run its time the
 * nearest such enemy still in reach is restrained: he wears the action's
 * `status` for good (`cuffed`: held where he kneels — out of play), and the
 * restraint is locked on him as an entity of the `cuffs` kind
 * (sim/heist/cuffs.ts). A `heist` event says each step: "cuffing", "caught".
 *
 * E asks here first (sim/pickup.ts `tryPickup`): an enemy to restrain comes
 * before a thing to use. With the restraint in hand, Fire does the same.
 */
import * as smath from "../../core/smath";
import { BUTTON } from "../command";
import { ITEMS } from "../content";
import { mayWrite, type SimContext, type SimRead } from "../context";
import { applyStatus, holdStatus, statusAmount } from "../damage/status";
import { lockCuffs } from "../heist/cuffs";
import { announce } from "../heist/state";
import { tilesClear } from "../los";
import type { Soldier } from "../state";
import { hostile } from "../teams/teams";
import type { ActionBehaviour } from "./behaviours";
import { startChannel } from "./channel";
import type { ItemInstance } from "./inventory";
import type { ItemDef, RestrainAction } from "./types";
import type { KnownSoldier } from "../known";

/** The hold a restraint's status is dosed with (s): longer than any match — it lasts until something takes it off. */
export const RESTRAINED_HOLD = 1e6;
/** The hold on the enemy outlasts the channel by this much (s): the hands' last turn of the key. */
const GRIP = 0.25;

/** An item's restrain action, if Fire or Alt is one. */
export const restrainOf = (def: ItemDef): RestrainAction | null => (def.fire?.kind === "restrain" ? def.fire : def.alt?.kind === "restrain" ? def.alt : null);

/**
 * Whom `s` could restrain now under `action`: the nearest living enemy within its reach (centre to centre), held by
 * the status it needs and not yet restrained, with nothing solid between them. Null: nobody.
 */
export function restrainTarget<C extends Pick<SimRead, "state" | "map">>(ctx: C, s: Readonly<KnownSoldier>, action: RestrainAction): C["state"]["soldiers"][number] | null {
  let best: C["state"]["soldiers"][number] | null = null;
  let bestD = action.reach;
  for (const o of ctx.state.soldiers) {
    if (!o.alive || o.id === s.id || !hostile(ctx.state, s, o)) continue;
    if (statusAmount(o, action.needs) <= 0 || statusAmount(o, action.status) > 0) continue;
    const d = smath.hypot(o.x - s.x, o.y - s.y);
    if (d > bestD || !tilesClear(ctx.map, s.x, s.y, o.x, o.y)) continue;
    best = o;
    bestD = d;
  }
  return best;
}

/**
 * `s` starts to restrain whoever is in reach with `item`, `button` held all along (true: the channel began; false:
 * nobody to restrain, or its hands are busy). The hold on the enemy lasts as long as the hands work.
 */
function begin(ctx: SimContext, s: Soldier, item: ItemInstance, def: ItemDef, action: RestrainAction, button: number): boolean {
  if (s.busy || item.count <= 0) return false;
  const on = restrainTarget(ctx, s, action);
  if (!on) return false;
  // (A prediction's hands start their work; the hold on the other is the server's to give: sim/predict.ts.)
  if (mayWrite(ctx, on.id)) holdStatus(on, action.needs, action.time + GRIP);
  startChannel(ctx, s, "restrain", item, action.time, button, action.breaks);
  announce(ctx, "cuffing", { by: s.id, target: on.id, x: on.x, y: on.y, note: def.id });
  return true;
}

/** E pressed by `s`: the first restraint it carries that has someone in reach starts on him. True when one did. */
export function restrainOnUse(ctx: SimContext, s: Soldier): boolean {
  for (const it of s.items) {
    const def = ITEMS.get(it.def);
    const action = restrainOf(def);
    if (action && begin(ctx, s, it, def, action, BUTTON.Use)) return true;
  }
  return false;
}

/** Restraints: a press starts the channel on whoever is in reach; done, he is restrained. Soldiers only. */
export const restrainBehaviour: ActionBehaviour<RestrainAction> = {
  kind: "restrain",
  onPress: true,
  use(ctx, w, item, def, action, button) {
    if (w.soldier && item) begin(ctx, w.soldier, item, def, action, button.bit);
    return false;
  },
  botPress: () => "hold",
  finish(ctx, s, item, def) {
    const action = restrainOf(def);
    const on = action ? restrainTarget(ctx, s, action) : null;
    if (!action || !on) return;
    // Held for good: the status's dose names its hold. One it does not take on (a spawn's protection) stays free.
    if (!applyStatus(ctx, on, action.status, 1, { source: def.id, by: s.id, hold: RESTRAINED_HOLD })) return;
    const cuffs = lockCuffs(ctx, s, on, item.def, action.status);
    announce(ctx, "caught", { by: s.id, target: on.id, entityId: cuffs.id, x: on.x, y: on.y, note: def.id });
  },
};
