import { control } from "../hooks/control";
/**
 * A soldier's hands, once per tick for each living soldier after movement
 * (docs/design/foundation.md §3.5 "One tick of a soldier's hands"):
 *
 *   timers (the aim punch settling: sim/punch.ts) → switching (keys, wheel, Q, a given item) → E pickup / G drop /
 *   walking over a weapon (sim/pickup.ts autoPickup) →
 *   a channel under way (sim/items/channel.ts), or worn equipment toggled
 *   (`Command.equip`) → reload → the spin of the item in hand → its actions,
 *   unless a channel keeps the hands busy → spread / recoil recovery →
 *   everything carried (heat cools, spin runs down, …: sim/items/carry.ts)
 *
 * What is in hand is an item definition; each of its actions runs through
 * the behaviour its kind names (sim/items/behaviours.ts), in today's button
 * order (`useHeld`): an Alt that acts on a press (the Longshot's zoom, a
 * toggle) when the item is up and not reloading → R → Fire's behaviour (a
 * gun's trigger, a blade's swing, a grenade's pin and throw; on its press, one
 * that acts on a press) → Alt's behaviour, only while Fire is up and did
 * nothing (the knife's stab). Fire is what the item's mode makes it
 * (sim/items/modes.ts). An item bound to what it threw (sim/items/throw.ts: a
 * rift dagger out there) is not in the hand: only its throw's button works.
 */
import { BUTTON, hasButton, pressedNow, type Command } from "../command";
import { ITEMS } from "../content";
import type { SimContext } from "../context";
import { autoPickup, tryPickup } from "../pickup";
import { dropGear, dropHeld } from "../drop-hand";
import { settlePunch } from "../punch";
import { canReload, startReload, stepReload } from "./reload";
import { recoverAccuracy } from "./spread";
import type { Soldier } from "../state";
import { handleSwitching, holster, equip } from "./switching";
import { TICK_DT } from "../types";
import { behaviourOf, behaviourOfKind, type ButtonState } from "./behaviour-registry";
import { carryItems } from "./carry";
import { RUNNING, stepChannel } from "./channel";
import { finishHold, keepHold } from "../world/interact";
import { keepRestraint } from "./restrain";
import { fireOf } from "./modes";
import { boundOut, boundThrow } from "./throw";
import { toggleWorn } from "./toggle";
import { pressGadget } from "./gadget";
import { spinFed, spinHeld, spinStep } from "./spin";
import { pairCommand, pairMask, useShield } from "../melee/shield-hands";
import { carried, HANDS, held, heldDef, itemOf, NO_ITEM, pairOf, type ItemInstance } from "./inventory";
import type { ItemDef } from "./types";
import { wielderOf, type HandState, type Wielder } from "./wielder";
import { swimming } from "../water";

/**
 * One tick of a living soldier's hands. `cmd` is sanitised; `s.buttons` still holds last tick's buttons. `riding`: it
 * sits in a "hands" seat (a quad's pillion: sim/seats/hands-seat.ts) — its hands are its own, but nothing is taken up
 * off the floor (E, walking over it) and no hold of E is kept: E is the seat's.
 */
export function stepHands(ctx: SimContext, s: Soldier, cmd: Command, riding = false): void {
  const prev = s.buttons;
  // Was the item still cycling when this tick began? (Only then does a shot carry the remainder.)
  const cycling = s.fireCooldown > 0;
  s.fireCooldown -= TICK_DT;
  s.drawTimer = Math.max(0, s.drawTimer - TICK_DT);
  s.actionTimer = Math.max(0, s.actionTimer - TICK_DT);
  // A hit's jolt to the aim eases back (sim/punch.ts): the hands below use what is left of it.
  settlePunch(s, TICK_DT);

  // Swimming (deep water, sim/water.ts): hands are swimming — no shot, throw, item use, pickup or drop.
  if (swimming(s)) {
    if (s.hand !== NO_ITEM) {
      const uid = s.hand;
      holster(ctx, s, true);
      s.putAway = uid;
    }
    s.fireCooldown = Math.max(0, s.fireCooldown);
    recoverAccuracy(s, HANDS, TICK_DT, false, null);
    carryItems(ctx, s, null, false);
    return;
  }
  // Out of deep water: raise what was put away to swim, if still carried.
  if (s.seat < 0 && s.hand === NO_ITEM && s.putAway !== NO_ITEM) {
    const back = itemOf(s, s.putAway);
    s.putAway = NO_ITEM;
    if (back && carried(back, ctx.state.rules)) equip(ctx, s, back, null, true);
  }

  handleSwitching(ctx, s, cmd);
  if (!riding) {
    if (pressedNow(cmd.buttons, prev, BUTTON.Use)) tryPickup(ctx, s);
    // E manned a gun (sim/seats/seats.ts): its hands put away, they are the seat's from the next tick.
    if (s.seat >= 0) return;
  }
  if (pressedNow(cmd.buttons, prev, BUTTON.Drop)) dropHeld(ctx, s);
  // The drop-gear key: worn equipment taken off and put down (sim/drop-hand.ts).
  if (cmd.dropGear !== undefined) dropGear(ctx, s, cmd.dropGear);
  // Walking over a weapon whose slot is empty picks it up (CS's rule: sim/pickup.ts) — not rolling over one.
  if (!riding) autoPickup(ctx, s);
  // V: the detonators carried, whatever is in hand (sim/items/gadget.ts: a satchel's remote).
  if (pressedNow(cmd.buttons, prev, BUTTON.Gadget)) pressGadget(ctx, s);
  // A channel under way runs its time — done, what it does happens (its behaviour's `finish`) —; free hands may toggle
  // worn equipment (sim/items/channel.ts, toggle.ts).
  // (A held E — a lock picked, a fuse pulled: sim/world/interact.ts — stops short when what it is on is out of reach;
  // done, its entity's kind does what it does.)
  if (!riding) keepHold(ctx, s);
  // (Cuffs going on: lost when the one they are going on gets away — sim/items/restrain.ts.)
  keepRestraint(ctx, s);
  const channel = stepChannel(ctx, s, cmd);
  if (channel !== null && channel !== RUNNING) {
    if (channel.done.entity !== undefined) finishHold(ctx, s, channel.done);
    else if (channel.item) behaviourOfKind(channel.done.what)?.finish?.(ctx, s, channel.item, ITEMS.get(channel.item.def), channel.done);
  }
  // (Equipment that is used, not switched — an hourglass — works whatever the hands are doing.)
  if (cmd.equip !== undefined && cmd.equip >= 0) toggleWorn(ctx, s, cmd.equip, channel !== null);
  const busy = channel !== null || s.busy !== null;

  // The instance in hand (a gun with its magazine, a blade, a grenade's stack) and what it is — with a shield in
  // hand, what the other hand holds with it (its pair: the sidearm) is what fires and reloads (sim/melee/shield-hands.ts).
  const inHand = held(s);
  const handDef = heldDef(s);
  const shield = handDef.shield && inHand ? inHand : null;
  const pair = shield ? pairOf(s, handDef) : null;
  const item = shield ? pair : inHand;
  const def = shield ? (pair ? ITEMS.get(pair.def) : HANDS) : handDef;
  const w = wielderOf(s);
  stepReload(ctx, w, item, def);
  // An item that spins up first spins while its button is held with it up in hand (sim/items/spin.ts), and has fuel if it runs on it.
  const spinButtons = shield ? cmd.buttons & ~pairMask(s, shield) : cmd.buttons;
  if (item && def.spin) spinStep(item, def, !busy && s.drawTimer <= 0 && s.reloadStage === "idle" && spinHeld(def.spin, spinButtons) && spinFed(item, def));
  let fired = false;
  if (!busy && shield) {
    if (hasButton(cmd.buttons, BUTTON.Alt) && ctx.hooks.secondaryAction.size && !control(ctx, "secondaryAction", { soldierId: s.id, item: shield.def, uid: shield.uid })) cmd = { ...cmd, buttons: cmd.buttons & ~BUTTON.Alt };
    // V bashes, Alt swings the plate round; else the other hand's item on what the plate lets through.
    fired = useShield(ctx, w, s, shield, handDef, pair, cmd, prev);
    if (!fired && s.busy === null && pair) fired = useHeld(ctx, w, pair, def, pairCommand(s, shield, cmd), prev & ~BUTTON.Alt, cycling);
  } else if (!busy) fired = useHeld(ctx, w, item, def, cmd, prev, cycling);
  if (!fired) s.fireCooldown = Math.max(0, s.fireCooldown);
  recoverAccuracy(s, def, TICK_DT, fired, item);
  // Everything carried: heat cools off what is not being fired, what is not spun runs down (sim/items/carry.ts).
  carryItems(ctx, s, item, fired || s.fireCooldown > 0);
}

type Button = { -readonly [K in keyof ButtonState]: ButtonState[K] };
const fireButton: Button = { held: false, pressed: false, cycling: false, bit: BUTTON.Fire };
const altButton: Button = { held: false, pressed: false, cycling: false, bit: BUTTON.Alt };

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
  if (hasButton(cmd.buttons, BUTTON.Alt) && ctx.hooks.secondaryAction.size > 0 && def.alt) {
    if (!control(ctx, "secondaryAction", { soldierId: w.id, item: def.id, uid: item?.uid ?? -1 })) cmd = { ...cmd, buttons: cmd.buttons & ~BUTTON.Alt };
  }
  const h = w.hands;
  const fire = button(fireButton, cmd, prev, BUTTON.Fire, cycling);
  const alt = button(altButton, cmd, prev, BUTTON.Alt, cycling);
  // Bound to what it threw, and that is still out there: the item is not in the hand — only its throw's button works.
  const bound = boundThrow(def);
  if (bound && boundOut(ctx, w.id, bound)) {
    const on = bound === def.fire ? fire : alt;
    behaviourOf(bound).use(ctx, w, item, def, bound, on);
    // Back in the hand, it is ready `redraw` s later (caught, turned in the hand).
    h.drawTimer = Math.max(h.drawTimer, bound.redraw);
    return false;
  }
  const onAlt = def.alt ? behaviourOf(def.alt) : null;
  // An Alt that acts on its press (a zoom, a toggle), with the item up and not reloading.
  if (def.alt && onAlt?.onPress && alt.pressed && ready(h)) {
    onAlt.use(ctx, w, item, def, def.alt, alt);
    // It took the hands for a while (a toggle's channel): nothing more this tick.
    if (w.soldier?.busy) return false;
  }
  if (pressedNow(cmd.buttons, prev, BUTTON.Reload) && ready(h) && canReload(item, def.ammo, ctx.state.rules)) startReload(ctx, w, def, item);
  // Fire, as the item's mode makes it: every tick, or (one that acts on a press) on its press with the item ready.
  const onFire = fireOf(def, item);
  const fireBehaviour = onFire ? behaviourOf(onFire) : null;
  let fired = false;
  if (onFire && fireBehaviour) {
    if (!fireBehaviour.onPress) fired = fireBehaviour.use(ctx, w, item, def, onFire, fire);
    else if (fire.pressed && ready(h)) fireBehaviour.use(ctx, w, item, def, onFire, fire);
  }
  // Alt's own action (the knife's stab) only while Fire is up and did nothing.
  let acted = fired;
  if (!fired && !fire.held && def.alt && onAlt && !onAlt.onPress) {
    acted = onAlt.use(ctx, w, item, def, def.alt, alt);
  }
  // Automatic reload when a reloadable weapon is empty and has reserve ammo (once draw & shot cycle finish).
  if (item && def.ammo && item.mag <= 0 && ready(h) && h.fireCooldown <= 0 && !w.soldier?.busy && canReload(item, def.ammo, ctx.state.rules)) {
    startReload(ctx, w, def, item);
  }
  return acted;
}
