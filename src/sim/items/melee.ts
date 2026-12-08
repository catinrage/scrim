/**
 * The melee behaviour (PLAN §4; ROADMAP Phase 4): what a blade's Fire and Alt
 * do — the knife's slash (45) and stab (65, slower), the machete's cleaving
 * sweep and its overhead chop, a chainsaw's cut. A swing itself — what it
 * reaches, strikes and does — is sim/melee/swing.ts.
 *
 * - **A swing** whenever its button is down and the hands are ready (drawn,
 *   the last swing over), then a cooldown of one swing at the action's rate —
 *   carrying the last one's remainder while swings follow each other.
 * - **A wind-up** (`windup`: the machete's chop): the press puts the arm up —
 *   a channel of that long (sim/items/channel.ts), the hands busy, committed
 *   (letting go does not stop it; a switch, a drop or death does) — then the
 *   blow falls where the soldier aims by then (`finish`).
 * - **A continuous blade** (`pulse`: a chainsaw) runs through the trigger gate
 *   (sim/items/trigger.ts) at its pulse's rate: held, revved to full
 *   (`needsSpin`), a cut every pulse, each a unit of the fuel in its tank
 *   (the magazine); an empty tank's pull only sputters (`dryfire`) and a
 *   reload refuels it.
 */
import { ITEMS } from "../content";
import type { SimContext } from "../context";
import { swing } from "../melee/swing";
import type { ActionBehaviour, ButtonState } from "./behaviour-registry";
import { startChannel } from "./channel";
import type { ItemInstance } from "./inventory";
import { botPressOf, dryFire, pullTrigger } from "./trigger";
import type { ItemDef, MeleeAction } from "./types";
import { wielderOf, type HandState, type Wielder } from "./wielder";
import { spendRound } from "./reload";

export const meleeBehaviour: ActionBehaviour<MeleeAction> = {
  kind: "melee",
  onPress: false,
  use(ctx, w, item, def, action, button) {
    if (action.pulse !== undefined) return item !== null && cutOn(ctx, w, item, def, action, button);
    const h = w.hands;
    if (!button.held || h.drawTimer > 0 || h.fireCooldown > 0) return false;
    // The arm goes up first: the blow falls when the wind-up is over (`finish`).
    if (action.windup !== undefined && action.windup > 0 && w.soldier && item) {
      startChannel(ctx, w.soldier, "melee", item, action.windup, 0);
      return false;
    }
    swing(ctx, w, def, action);
    cooldown(h, action, button.cycling, w.pace ?? 1);
    return true;
  },
  botPress: (action) => botPressOf(action.trigger),
  finish(ctx, s, _item, def) {
    const action = windupOf(def);
    if (!action) return;
    const w = wielderOf(s);
    swing(ctx, w, def, action);
    cooldown(w.hands, action, false, w.pace ?? 1);
  },
};

/** One swing's cooldown at the action's rate (the remainder carried while swings follow each other), slower at a `pace` below 1 (chilled). */
function cooldown(h: HandState, action: MeleeAction, cycling: boolean, pace: number): void {
  const interval = 60 / action.trigger.rpm / pace;
  h.fireCooldown = interval + (cycling ? h.fireCooldown : 0);
  h.actionTimer = interval;
  h.sinceShot = 0;
}

/** An item's action that winds up (the machete's chop), if it has one: a finished wind-up's blow. */
function windupOf(def: ItemDef): MeleeAction | null {
  const winds = (a: ItemDef["fire"]): a is MeleeAction => a?.kind === "melee" && a.windup !== undefined && a.windup > 0;
  return winds(def.fire) ? def.fire : winds(def.alt) ? def.alt : null;
}

/**
 * A continuous blade on its button: an empty tank's fresh pull sputters (and refuels, with fuel to spare); else the
 * trigger gate at its pulse's rate, a cut a pulse.
 */
function cutOn(ctx: SimContext, w: Wielder, item: ItemInstance, def: ItemDef, action: MeleeAction, button: ButtonState): boolean {
  const h = w.hands;
  if (item.mag <= 0) {
    if (button.pressed && h.drawTimer <= 0 && h.reloadStage === "idle") dryFire(ctx, w, item, def, true);
    return false;
  }
  return pullTrigger(ctx, w, item, def, action, button, cut);
}

/** One pulse of a continuous blade: a unit of fuel, and a cut. */
function cut(ctx: SimContext, w: Wielder, def: ItemDef, action: MeleeAction, item: ItemInstance): void {
  if (!spendRound(ctx.state.rules, item, ctx, w.id)) return;
  swing(ctx, w, def, action, PULSE);
}

const PULSE = { pulse: true } as const;

/** How far bots hear item `id` swung (m: its melee actions' `heard`, the farthest; 0: silent). */
export function heardFrom(id: string | undefined): number {
  const def = id === undefined ? undefined : ITEMS.find(id);
  if (!def) return 0;
  const heard = (a: ItemDef["fire"]): number => (a?.kind === "melee" ? (a.heard ?? 0) : 0);
  return Math.max(heard(def.fire), heard(def.alt));
}
