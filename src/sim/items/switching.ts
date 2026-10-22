import { ammoChange } from "../hooks/control-values";
import { control } from "../hooks/control";
/**
 * Switching (PLAN §4 controls; docs/design/foundation.md §3.5 "Rules"). A
 * category's key — `Command.slot` is its index: 1–4 the primary, the
 * sidearm, the knife and the grenades as ever, 5–7 heavy weapons,
 * deployables and consumables — raises what that category last held
 * (`pickOf`); pressed again, a belt (a category that cycles: the grenades)
 * moves to its next kind still carried (HE → flash → smoke). The wheel
 * (Next / Prev) steps through the categories that hold something, in index
 * order, and Q (Last) goes back to what was held before
 * (`Soldier.lastHand`); both are IMPULSE_BUTTONS, obeyed on every tick they
 * are set. A kind used up in hand gives way to the next of it, or the next
 * kind on its belt, or what was held before (`useUp`). Raising an item takes
 * its draw time; switching cancels a channel under way and a reload, drops
 * the scope and lets go of the trigger (a burst ends, a charge is lost).
 */
import { BUTTON, hasButton, pressedNow, type Command } from "../command";
import { CATEGORIES, ITEMS } from "../content";
import type { SimContext } from "../context";
import { setScope } from "../loadout";
import type { SimRules, Soldier } from "../state";
import {
  bestItem,
  carried,
  categoryAt,
  HANDS,
  categoryIndex,
  categoryOf,
  handCategory,
  held,
  itemOf,
  lastFallback,
  nextOnBelt,
  NO_ITEM,
  owns,
  pickOf,
  type ItemInstance,
} from "./inventory";
import { cancelChannel } from "./channel";
import { cancelReload } from "./reload";
import { releaseTrigger } from "./trigger";
import { ownHands } from "./wielder";
import { statusMod } from "../damage/status";

/**
 * Raise `it` — also what is already in hand, when that changed (a pickup, the
 * belt's next kind). `from` is what was in hand before: a raise from another
 * category is a switch Q remembers.
 */
export function equip(ctx: SimContext, s: Soldier, it: ItemInstance, from: ItemInstance | null, approved = false): void {
  if (!approved && ctx.hooks.weaponSwitch.size > 0) {
    const p = control(ctx, "weaponSwitch", { soldierId: s.id, fromUid: s.hand, toUid: it.uid });
    if (!p) return;
    if (p.toUid === NO_ITEM) { holster(ctx, s, true); return; }
    const next = itemOf(s, p.toUid);
    if (!next || categoryOf(next.def).worn || !carried(next, ctx.state.rules)) return;
    it = next;
  }
  letGo(ctx, s, from ?? it);
  const index = categoryIndex(it.def);
  if (!from || index !== categoryIndex(from.def)) {
    const older = s.lastHand;
    s.lastHand = s.hand;
    s.hand = it.uid;
    // What was left is gone (G, the last grenade): Q keeps something still carried to go back to.
    const left = itemOf(s, s.lastHand);
    if (!left || !carried(left, ctx.state.rules)) s.lastHand = lastFallback(s, older, ctx.state.rules);
  } else {
    s.hand = it.uid;
  }
  s.picks[index] = it.uid;
  const def = ITEMS.get(it.def);
  // (Slower hands — a heavy suit's `draw`: sim/armour/ — raise it slower; exactly its own time with none.)
  const drawTime = def.drawTime * statusMod(s, "draw");
  s.drawTimer = drawTime;
  ctx.emit("switch", { soldierId: s.id, slot: index, from: from ? from.def : null, to: def.id, drawTime });
}

/**
 * What the hands were doing with `was` stops, as they let go of it: a channel, a reload, the scope; a burst under way
 * ends, a charge is lost (sim/items/trigger.ts); a pulled pin goes back in.
 */
function letGo(ctx: SimContext, s: Soldier, was: ItemInstance): void {
  cancelChannel(ctx, s);
  cancelReload(ctx, s);
  setScope(ctx, s, 0);
  if (s.burstLeft > 0 || s.charge > 0) releaseTrigger(ctx, ownHands(s), ITEMS.get(was.def));
  s.fireCooldown = 0;
  s.burst = 0;
  s.spread = 0;
  s.recoil = 0;
  s.grenadeHold = 0;
  s.actionTimer = 0;
}

/** Seconds the hands take to put away what they hold (the rig lowers it; nothing is in them from the first tick). */
export const HOLSTER_TIME = 0.3;

/**
 * Holster (0, BUTTON.Holster): the hands put away what they hold and hold nothing — no weapon; Fire does nothing (bare
 * hands have no blow: HANDS). Q goes back to what was put away, and a slot's key or the wheel takes anything up.
 * The `switch` event says so: `to` HANDS' id, `slot` NO_ITEM.
 */
export function holster(ctx: SimContext, s: Soldier, approved = false): void {
  const from = held(s);
  if (!from) return;
  if (!approved && ctx.hooks.weaponSwitch.size > 0) {
    const p = control(ctx, "weaponSwitch", { soldierId: s.id, fromUid: s.hand, toUid: NO_ITEM });
    if (!p) return;
    if (p.toUid !== NO_ITEM) {
      const next = itemOf(s, p.toUid);
      if (next && !categoryOf(next.def).worn && carried(next, ctx.state.rules)) equip(ctx, s, next, from, true);
      return;
    }
  }
  letGo(ctx, s, from);
  s.lastHand = s.hand;
  s.hand = NO_ITEM;
  s.drawTimer = 0;
  ctx.emit("switch", { soldierId: s.id, slot: NO_ITEM, from: from.def, to: HANDS.id, drawTime: HOLSTER_TIME });
}

/** A category a key selects: one there is, and not worn (equipment is toggled, never held). */
const keyed = (index: number): boolean => categoryAt(index)?.worn === false;

/** Raise what category `index` holds, unless it holds nothing or is the one in hand. */
export function switchTo(ctx: SimContext, s: Soldier, index: number): void {
  if (!keyed(index) || index === handCategory(s) || !owns(s, index, ctx.state.rules)) return;
  const it = pickOf(s, index, ctx.state.rules);
  if (it) equip(ctx, s, it, held(s));
}

/** The next category round from the one in hand that holds something, in a direction (the wheel), or null. */
export function cycleCategory(s: Soldier, rules: SimRules, dir: 1 | -1): number | null {
  const n = CATEGORIES.all.length;
  let index = handCategory(s);
  for (let i = 1; i < n; i++) {
    index = (((index + dir) % n) + n) % n;
    if (keyed(index) && owns(s, index, rules)) return index;
  }
  return null;
}

/**
 * Raise item `uid` (`Command.item`: the bots' choice, later a loadout wheel) as a key raises its category's pick —
 * if it is carried and usable, held in the hand rather than worn, and not in hand already.
 */
export function holdItem(ctx: SimContext, s: Soldier, uid: number): void {
  const it = itemOf(s, uid);
  if (!it || it.uid === s.hand || categoryOf(it.def).worn || !carried(it, ctx.state.rules)) return;
  equip(ctx, s, it, held(s));
}

/** This tick's switching input: a key (a belt's again: its next kind), a given item, the wheel, Q. */
export function handleSwitching(ctx: SimContext, s: Soldier, cmd: Command): void {
  const rules = ctx.state.rules;
  // 0: the hands put away what they hold (before a key of the same tick, which takes something up again).
  if (pressedNow(cmd.buttons, s.buttons, BUTTON.Holster)) holster(ctx, s);
  const inHand = held(s);
  if (inHand && cmd.slot === categoryIndex(inHand.def) && categoryOf(inHand.def).cycles && owns(s, cmd.slot, rules)) {
    const next = nextOnBelt(s, inHand, rules);
    if (next) equip(ctx, s, next, inHand);
  } else if (cmd.slot >= 0) {
    switchTo(ctx, s, cmd.slot);
  }
  if (cmd.item !== undefined && cmd.item >= 0) holdItem(ctx, s, cmd.item);
  if (hasButton(cmd.buttons, BUTTON.Next)) {
    const index = cycleCategory(s, rules, 1);
    if (index !== null) switchTo(ctx, s, index);
  }
  if (hasButton(cmd.buttons, BUTTON.Prev)) {
    const index = cycleCategory(s, rules, -1);
    if (index !== null) switchTo(ctx, s, index);
  }
  if (hasButton(cmd.buttons, BUTTON.Last)) {
    const last = itemOf(s, s.lastHand);
    if (last) switchTo(ctx, s, categoryIndex(last.def));
  }
}

/**
 * One of `it` (in hand) is used up — a grenade thrown — unless ammo is
 * infinite. While one is left the next is raised `redraw` seconds later;
 * the last one gone, the next kind on its belt comes up, or what was held
 * before it (the best thing carried, if that is gone too).
 */
export function useUp(ctx: SimContext, s: Soldier, it: ItemInstance, redraw: number): void {
  const rules = ctx.state.rules;
  if (!rules.infiniteAmmo) ammoChange(ctx, s.id, it, { count: Math.max(0, it.count - 1) }, "use");
  // (One gone from the inventory as it was used — the bomb, planted whole — is never raised again, whatever the rules.)
  if (carried(it, rules) && s.items.includes(it)) {
    s.drawTimer = redraw;
    return;
  }
  const next = nextOnBelt(s, it, rules) ?? heldBefore(s, it, rules) ?? bestItem(s, rules);
  if (next) equip(ctx, s, next, it);
}

/** What was held before `it`'s category was raised, while still carried. */
function heldBefore(s: Soldier, it: ItemInstance, rules: SimRules): ItemInstance | null {
  const before = itemOf(s, s.lastHand);
  return before && categoryIndex(before.def) !== categoryIndex(it.def) && carried(before, rules) ? before : null;
}
