/**
 * A soldier's hands, once per tick for each living soldier after movement
 * (docs/design/foundation.md §3.5 "One tick of a soldier's hands"):
 *
 *   timers → switching (keys, wheel, Q) → E pickup / G drop → reload → the
 *   spin of the item in hand → its actions → spread / recoil recovery →
 *   everything carried (heat cools, spin runs down: sim/items/carry.ts)
 *
 * What is in hand is an item definition; each of its actions runs through
 * the behaviour its kind names (sim/items/behaviours.ts), in today's button
 * order (`useHeld`): an Alt that acts on a press (the Longshot's zoom) when
 * the item is up and not reloading → R → Fire's behaviour (a gun's trigger,
 * a blade's swing, a grenade's pin and throw) → Alt's behaviour, only while
 * Fire is up and did nothing (the knife's stab).
 */
import { BUTTON, hasButton, pressedNow, type Command } from "../command";
import type { SimContext } from "../context";
import { dropHeld, tryPickup } from "../pickup";
import { canReload, startReload, stepReload } from "./reload";
import { recoverAccuracy } from "./spread";
import type { Soldier } from "../state";
import { handleSwitching } from "./switching";
import { TICK_DT } from "../types";
import { behaviourOf, type ButtonState } from "./behaviours";
import { carryItems } from "./carry";
import { spinHeld, spinStep } from "./spin";
import { held, heldDef, type ItemInstance } from "./inventory";
import type { ItemDef } from "./types";
import { wielderOf, type HandState, type Wielder } from "./wielder";

/** One tick of a living soldier's hands. `cmd` is sanitised; `s.buttons` still holds last tick's buttons. */
export function stepHands(ctx: SimContext, s: Soldier, cmd: Command): void {
  const prev = s.buttons;
  // Was the item still cycling when this tick began? (Only then does a shot carry the remainder.)
  const cycling = s.fireCooldown > 0;
  s.fireCooldown -= TICK_DT;
  s.drawTimer = Math.max(0, s.drawTimer - TICK_DT);
  s.actionTimer = Math.max(0, s.actionTimer - TICK_DT);

  handleSwitching(ctx, s, cmd);
  if (pressedNow(cmd.buttons, prev, BUTTON.Use)) tryPickup(ctx, s);
  if (pressedNow(cmd.buttons, prev, BUTTON.Drop)) dropHeld(ctx, s);

  // The instance in hand (a gun with its magazine, a blade, a grenade's stack) and what it is.
  const item = held(s);
  const def = heldDef(s);
  const w = wielderOf(s);
  stepReload(ctx, w, item, def);
  // An item that spins up first spins while its button is held with it up in hand (sim/items/spin.ts).
  if (item && def.spin) spinStep(item, def, s.drawTimer <= 0 && s.reloadStage === "idle" && spinHeld(def.spin, cmd.buttons));
  const fired = useHeld(ctx, w, item, def, cmd, prev, cycling);
  if (!fired) s.fireCooldown = Math.max(0, s.fireCooldown);
  recoverAccuracy(s, def, TICK_DT, fired);
  // Everything carried: heat cools off what is not being fired, what is not spun runs down (sim/items/carry.ts).
  carryItems(ctx, s, item, fired || s.fireCooldown > 0);
}

type Button = { -readonly [K in keyof ButtonState]: ButtonState[K] };
const fireButton: Button = { held: false, pressed: false, cycling: false };
const altButton: Button = { held: false, pressed: false, cycling: false };

/** The item is up, not reloading, no burst under way and nothing charging: an Alt that acts on its press, and R, work only then. */
const ready = (h: HandState): boolean => h.drawTimer <= 0 && h.reloadStage === "idle" && h.burstLeft === 0 && h.charge === 0;

/** A button's state this tick, in one of the two scratch records (behaviours never keep it). */
function button(out: Button, cmd: Command, prev: number, bit: number, cycling: boolean): ButtonState {
  out.held = hasButton(cmd.buttons, bit);
  out.pressed = pressedNow(cmd.buttons, prev, bit);
  out.cycling = cycling;
  return out;
}

/**
 * The item in hand for one tick, in today's button order. True when an
 * action fired or swung (the spread and the kick skip their recovery).
 */
export function useHeld(
  ctx: SimContext,
  w: Wielder,
  item: ItemInstance | null,
  def: ItemDef,
  cmd: Command,
  prev: number,
  cycling: boolean,
): boolean {
  const h = w.hands;
  const fire = button(fireButton, cmd, prev, BUTTON.Fire, cycling);
  const alt = button(altButton, cmd, prev, BUTTON.Alt, cycling);
  const onAlt = def.alt ? behaviourOf(def.alt) : null;
  // An Alt that acts on its press (a zoom), with the item up and not reloading.
  if (def.alt && onAlt?.onPress && alt.pressed && ready(h)) onAlt.use(ctx, w, item, def, def.alt, alt);
  if (pressedNow(cmd.buttons, prev, BUTTON.Reload) && ready(h) && canReload(item, def.ammo, ctx.state.rules)) startReload(ctx, w, def);
  const fired = def.fire ? behaviourOf(def.fire).use(ctx, w, item, def, def.fire, fire) : false;
  // Alt's own action (the knife's stab) only while Fire is up and did nothing.
  if (fired || fire.held || !def.alt || !onAlt || onAlt.onPress) return fired;
  return onAlt.use(ctx, w, item, def, def.alt, alt);
}
