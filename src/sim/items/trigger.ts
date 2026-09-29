/**
 * The trigger gate (docs/design/foundation.md §3.5): every firing behaviour
 * (hitscan today; projectile, beam and stream later) goes through
 * `pullTrigger`, and behaviours differ only in what a round does.
 *
 * Today's rules (PLAN §4): a `hold` trigger fires while its button is held
 * (automatic fire, the pump); a `press` trigger needs a fresh press, and a
 * press held through a draw or a reload is spent. A press made while the gun
 * cycles is kept (`HandState.triggerArmed`) and fires the moment the cycle
 * ends — if the button is still held then (CS), or was let go only within
 * the cycle's last TRIGGER_BUFFER — so clicking faster than the gun cycles
 * never fires slower; still one round per press. Held automatic fire carries
 * the cooldown's remainder into the next round so the rate is exact on
 * average; everything else waits a whole cycle. Pulling an empty gun clicks
 * (`dryfire`) and starts a reload if there is anything to load. A fresh
 * press with a shell in the tube cuts a shell reload short and fires.
 * (Bursts, charges and spin come with P3c.)
 */
import type { SimContext } from "../context";
import { canReload, startReload, stopReload } from "./reload";
import type { ButtonState } from "./behaviours";
import type { ItemInstance } from "./inventory";
import { weaponId } from "./legacy";
import type { ItemDef, TriggerDef } from "./types";
import { mountOf, type Wielder } from "./wielder";

/**
 * A press made while the gun cycles survives being let go once the cycle
 * has this long left (s): the Sidearm's whole cycle, the last moment of the
 * Longshot's bolt.
 */
export const TRIGGER_BUFFER = 0.15;

/** What one round of a firing action does (a hitscan's bullets). */
export type Round<A> = (ctx: SimContext, w: Wielder, def: ItemDef, action: A, item: ItemInstance) => void;

/** How a bot works a trigger: held down for one that fires while held, tapped for one that wants presses. */
export const botPressOf = (trigger: TriggerDef): "hold" | "tap" => (trigger.press === "hold" ? "hold" : "tap");

/**
 * One tick of a firing action's trigger, on its button: whether a round goes
 * off now — and then the round, and the cycle it starts. True when one did.
 */
export function pullTrigger<A extends { readonly trigger: TriggerDef }>(
  ctx: SimContext,
  w: Wielder,
  item: ItemInstance,
  def: ItemDef,
  action: A,
  button: ButtonState,
  round: Round<A>,
): boolean {
  const h = w.hands;
  // A press held through a draw is spent.
  if (h.drawTimer > 0) {
    h.triggerArmed = false;
    return false;
  }
  const { held, pressed } = button;
  const press = action.trigger.press;
  if (press !== "hold" && press !== "press") throw new Error(`No rule for a "${press}" trigger yet (P3c brings bursts and charges)`);
  const tapped = press === "press";
  if (tapped && pressed) h.triggerArmed = true;
  // Let go with more than TRIGGER_BUFFER of the cycle to run: that press is spent (a quick click near its end is kept).
  if (!held && h.fireCooldown > TRIGGER_BUFFER) h.triggerArmed = false;
  if (!held && !h.triggerArmed) return false;
  if (h.reloadStage !== "idle") {
    h.triggerArmed = false;
    if (!held || def.ammo?.reload.kind !== "shell" || !pressed || item.mag <= 0) return false;
    stopReload(ctx, w, def);
  }
  if (h.fireCooldown > 0) return false;
  if (tapped && !h.triggerArmed) return false;
  // The pull this tick: a fresh press, or (a press trigger) one kept through the cycle.
  const pull = pressed || (tapped && h.triggerArmed);
  h.triggerArmed = false;
  if (item.mag <= 0) {
    dryFire(ctx, w, item, def, pull);
    return false;
  }
  const carry = button.cycling && !tapped ? h.fireCooldown : 0;
  round(ctx, w, def, action, item);
  h.fireCooldown = 60 / action.trigger.rpm + carry;
  return true;
}

/** An empty gun clicks, and starts a reload if there is anything to load (else it clicks only on a fresh pull). */
function dryFire(ctx: SimContext, w: Wielder, item: ItemInstance, def: ItemDef, pull: boolean): void {
  if (canReload(item, def.ammo, ctx.state.rules)) {
    ctx.emit("dryfire", { soldierId: w.id, weapon: weaponId(def), ...mountOf(w) });
    startReload(ctx, w, def);
  } else if (pull) {
    ctx.emit("dryfire", { soldierId: w.id, weapon: weaponId(def), ...mountOf(w) });
  }
}
