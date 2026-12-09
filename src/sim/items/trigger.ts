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
 *
 * Two more kinds (foundation P3c):
 * - **burst**: a press fires `burst.count` rounds, `60 / burst.rpm` s apart,
 *   whether the button stays down or not (`HandState.burstLeft` counts what
 *   is left); the trigger's own cycle (`60 / rpm`) runs from the last of
 *   them. A press made during a burst is kept for the next by a press
 *   trigger's rule. A magazine run dry ends a burst without a click (the next
 *   pull clicks).
 * - **charge**: hold to charge for `charge.time` s (`HandState.charge`).
 *   `fire: "full"` goes off the moment it is full — and, still held, charges
 *   the next once the cycle is over; `"release"` goes off when the button is
 *   let go full. Let go early (or switched away) the charge is lost. The
 *   `charge` event marks its start, its filling (a release charge) and its
 *   loss.
 * And what holds any trigger back: an item that overheated (sim/items/heat.ts)
 * or one that `needsSpin` short of full spin (sim/items/spin.ts) takes no
 * press and fires nothing. Every round heats an item that heats.
 */
import type { SimContext } from "../context";
import { TICK_DT } from "../types";
import { heatUp } from "./heat";
import { canReload, startReload, stopReload } from "./reload";
import type { ButtonState } from "./behaviour-registry";
import type { ItemInstance } from "./inventory";
import type { ItemDef, TriggerDef } from "./types";
import { mountOf, type Hands, type HandState, type Wielder } from "./wielder";
import { askFire } from "../hooks/items";

/**
 * A press made while the gun cycles survives being let go once the cycle
 * has this long left (s): the Sidearm's whole cycle, the last moment of the
 * Longshot's bolt.
 */
export const TRIGGER_BUFFER = 0.15;

/** What one round of a firing action does (a hitscan's bullets). */
export type Round<A> = (ctx: SimContext, w: Wielder, def: ItemDef, action: A, item: ItemInstance) => void;

/**
 * How a bot works a trigger: held down for one that fires while held (and a charge that goes off as it fills),
 * tapped for one that wants presses (a burst's too), and a charge released when full held until it is, then let go.
 */
export function botPressOf(trigger: TriggerDef): BotPress {
  if (trigger.press === "hold") return "hold";
  if (trigger.press !== "charge") return "tap";
  return chargeOf(trigger).fire === "full" ? "hold" : "charge";
}

/** Hold the button, tap it, or hold it until the charge is full and then let go (sim/bots.ts). */
export type BotPress = "hold" | "tap" | "charge";

/** A charge trigger's charge is full in these hands: let go now and it goes off. */
export const charged = (h: Readonly<Pick<HandState, "charge">>, trigger: TriggerDef): boolean =>
  trigger.press === "charge" && h.charge >= chargeOf(trigger).time;

/** One cycle at `rpm` in these hands (s): slower in hands a status slows (chilled: their `pace`), exactly 60 / rpm else. */
const cycle = (w: Wielder, rpm: number): number => 60 / rpm / (w.pace ?? 1);

/** A burst trigger's burst (content names one: tests/sim-items-content.test.ts). */
function burstOf(trigger: TriggerDef): { readonly count: number; readonly rpm: number } {
  if (!trigger.burst) throw new Error(`A "burst" trigger names its burst (count, rpm)`);
  return trigger.burst;
}

/** A charge trigger's charge. */
function chargeOf(trigger: TriggerDef): { readonly time: number; readonly fire: "full" | "release" } {
  if (!trigger.charge) throw new Error(`A "charge" trigger names its charge (time, fire)`);
  return trigger.charge;
}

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
  const trigger = action.trigger;
  // Overheated, or not spun up yet (sim/items/heat.ts, spin.ts): it takes no press, a burst stops, a charge is lost.
  if (item.locked || (trigger.needsSpin === true && item.spin < 1)) {
    h.triggerArmed = false;
    h.burstLeft = 0;
    dropCharge(ctx, w, def);
    return false;
  }
  if (trigger.press === "charge") return pullCharge(ctx, w, item, def, action, button, round);
  // A burst under way fires its next round when the cycle allows, the button down or not.
  if (h.burstLeft > 0) return burstOn(ctx, w, item, def, action, button, round);
  const { held, pressed } = button;
  // A press or a burst: one pull per press, a press made while it cycles kept.
  const tapped = trigger.press !== "hold";
  if (tapped && pressed) h.triggerArmed = true;
  // Let go with more than TRIGGER_BUFFER of the cycle to run: that press is spent (a quick click near its end is kept).
  if (!held && h.fireCooldown > TRIGGER_BUFFER) h.triggerArmed = false;
  if (!held && !h.triggerArmed) return false;
  if (h.reloadStage !== "idle") {
    h.triggerArmed = false;
    if (!held || def.ammo?.reload.kind !== "shell" || !pressed || item.mag <= 0) return false;
    stopReload(ctx, w, def);
    // The press that cut it short is the pull, a press trigger's too (the M32's).
    h.triggerArmed = tapped;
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
  fireRound(ctx, w, item, def, action, round);
  if (trigger.press === "burst") {
    // The first round of a burst: the rest follow at the burst's rate.
    h.burstLeft = burstOf(trigger).count - 1;
    h.fireCooldown = (h.burstLeft > 0 ? cycle(w, burstOf(trigger).rpm) : cycle(w, trigger.rpm)) + carry;
    return true;
  }
  h.fireCooldown = cycle(w, trigger.rpm) + carry;
  // Single-shot reloadable weapons (e.g. RPG-7) begin reloading after a brief recoil beat instead of waiting a long cycle.
  if (def.ammo?.magazine === 1 && item.mag <= 0 && canReload(item, def.ammo, ctx.state.rules)) {
    h.fireCooldown = Math.min(h.fireCooldown, 0.35);
  }
  return true;
}

/** The next round of a burst under way, once the burst's cycle allows (a kept press waits for the next burst). */
function burstOn<A extends { readonly trigger: TriggerDef }>(ctx: SimContext, w: Wielder, item: ItemInstance, def: ItemDef, action: A, button: ButtonState, round: Round<A>): boolean {
  const h = w.hands;
  const trigger = action.trigger;
  if (button.pressed) h.triggerArmed = true;
  if (!button.held && h.fireCooldown > TRIGGER_BUFFER) h.triggerArmed = false;
  if (h.fireCooldown > 0) return false;
  // Run dry (or a reload under way): the burst is over.
  if (item.mag <= 0 || h.reloadStage !== "idle") {
    h.burstLeft = 0;
    return false;
  }
  // Rounds within a burst keep its exact rate: the cooldown's remainder carries.
  const carry = button.cycling ? h.fireCooldown : 0;
  fireRound(ctx, w, item, def, action, round);
  h.burstLeft--;
  h.fireCooldown = (h.burstLeft > 0 ? cycle(w, burstOf(trigger).rpm) : cycle(w, trigger.rpm)) + carry;
  return true;
}

/**
 * One tick of a charge trigger: held (the hands ready, a round loaded) it
 * charges; full, a "full" charge goes off, a "release" one waits for the
 * button to go up. Let go early, the charge is lost.
 */
function pullCharge<A extends { readonly trigger: TriggerDef }>(ctx: SimContext, w: Wielder, item: ItemInstance, def: ItemDef, action: A, button: ButtonState, round: Round<A>): boolean {
  const h = w.hands;
  const trigger = action.trigger;
  const charge = chargeOf(trigger);
  if (!button.held) {
    if (h.charge <= 0) return false;
    if (charge.fire === "release" && h.charge >= charge.time && h.fireCooldown <= 0 && h.reloadStage === "idle" && item.mag > 0) {
      h.charge = 0;
      fireRound(ctx, w, item, def, action, round);
      h.fireCooldown = cycle(w, trigger.rpm);
      return true;
    }
    dropCharge(ctx, w, def);
    return false;
  }
  // Cycling after a round, or reloading: the next charge starts once that is over.
  if (h.fireCooldown > 0 || h.reloadStage !== "idle") return false;
  if (item.mag <= 0) {
    dryFire(ctx, w, item, def, button.pressed);
    return false;
  }
  if (h.charge <= 0) ctx.emit("charge", { soldierId: w.id, item: def.id, stage: "start", ...mountOf(w) });
  const was = h.charge;
  h.charge = Math.min(charge.time, h.charge + TICK_DT);
  if (h.charge < charge.time) return false;
  if (charge.fire === "release") {
    if (was < charge.time) ctx.emit("charge", { soldierId: w.id, item: def.id, stage: "full", ...mountOf(w) });
    return false;
  }
  h.charge = 0;
  fireRound(ctx, w, item, def, action, round);
  h.fireCooldown = cycle(w, trigger.rpm);
  return true;
}

/** A round goes off: what it does (the behaviour's), and the heat it leaves in an item that heats. */
function fireRound<A>(ctx: SimContext, w: Wielder, item: ItemInstance, def: ItemDef, action: A, round: Round<A>): void {
  // Its hooks may change its damage and spread, or keep it from going off — the trigger cycles all the same (sim/hooks/items.ts).
  const fired = askFire(ctx, ctx.hooks.fire, w.id, def, item.uid, action);
  if (fired === null) return;
  round(ctx, w, def, fired, item);
  heatUp(ctx, w, item, def);
}

/** Let go of the trigger for good (a switch, death): a burst under way ends, a charge is lost. */
export function releaseTrigger(ctx: SimContext, w: Hands, def: ItemDef): void {
  w.hands.burstLeft = 0;
  dropCharge(ctx, w, def);
}

/** A charge in these hands is lost (let go early, switched away, killed): `charge` "cancel". */
export function dropCharge(ctx: SimContext, w: Hands, def: ItemDef): void {
  if (w.hands.charge <= 0) return;
  w.hands.charge = 0;
  ctx.emit("charge", { soldierId: w.id, item: def.id, stage: "cancel", ...mountOf(w) });
}

/** An empty gun clicks, and starts a reload if there is anything to load (else it clicks only on a fresh pull). */
export function dryFire(ctx: SimContext, w: Wielder, item: ItemInstance, def: ItemDef, pull: boolean): void {
  if (canReload(item, def.ammo, ctx.state.rules)) {
    ctx.emit("dryfire", { soldierId: w.id, weapon: def.id, ...mountOf(w) });
    startReload(ctx, w, def);
  } else if (pull) {
    ctx.emit("dryfire", { soldierId: w.id, weapon: def.id, ...mountOf(w) });
  }
}
