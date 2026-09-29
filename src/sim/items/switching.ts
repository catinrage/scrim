/**
 * Weapon switching (PLAN §4 controls): keys 1–4 (`Command.slot`), the wheel
 * (Next / Prev) and Q (Last) — both IMPULSE_BUTTONS, obeyed on every tick they
 * are set — and pressing 4 again to cycle HE → flash → smoke. Raising a weapon
 * takes its draw time; switching cancels a reload, drops the scope and ends
 * the burst.
 */
import { BUTTON, hasButton, type Command } from "../command";
import { ITEMS } from "../content";
import type { SimContext } from "../context";
import { hasGrenades, ownsSlot, setScope } from "../loadout";
import { cancelReload } from "./reload";
import { activeWeapon } from "../soldiers";
import type { SimRules, Soldier } from "../state";
import { GRENADE_KINDS, SLOT_COUNT, type GrenadeKind, type Slot, type WeaponId } from "../types";

/**
 * Raise the weapon in `slot` — also the slot already in hand, when what is in
 * it changed (a pickup, another grenade). `from` is what was in hand before.
 */
export function equip(ctx: SimContext, s: Soldier, slot: Slot, from: WeaponId | null): void {
  cancelReload(ctx, s);
  setScope(ctx, s, 0);
  if (slot !== s.activeSlot) {
    const older = s.lastSlot;
    s.lastSlot = s.activeSlot;
    s.activeSlot = slot;
    // The slot left was just emptied (G, the last grenade): Q keeps something still carried to go back to.
    if (!ownsSlot(s, s.lastSlot, ctx.state.rules)) s.lastSlot = otherSlot(s, ctx.state.rules, older);
  }
  const to = activeWeapon(s);
  const drawTime = ITEMS.get(to).drawTime;
  s.drawTimer = drawTime;
  s.fireCooldown = 0;
  s.burst = 0;
  s.spread = 0;
  s.recoil = 0;
  s.grenadeHold = 0;
  s.actionTimer = 0;
  ctx.emit("switch", { soldierId: s.id, slot, from, to, drawTime });
}

/** Q's target when the slot left is empty: the one before it if still carried, else the knife, sidearm, primary, grenades. */
function otherSlot(s: Soldier, rules: SimRules, older: Slot): Slot {
  for (const slot of [older, 2, 1, 0, 3] as const) if (slot !== s.activeSlot && ownsSlot(s, slot, rules)) return slot;
  return s.activeSlot;
}

/** Switch to another slot if it holds something. */
export function switchTo(ctx: SimContext, s: Soldier, slot: Slot): void {
  if (slot === s.activeSlot || !ownsSlot(s, slot, ctx.state.rules)) return;
  equip(ctx, s, slot, activeWeapon(s));
}

/** The next usable slot in a direction (the wheel), or null if nothing else is carried. */
export function cycleSlot(s: Soldier, rules: SimRules, dir: 1 | -1): Slot | null {
  let slot: number = s.activeSlot;
  for (let i = 1; i < SLOT_COUNT; i++) {
    slot = (slot + dir + SLOT_COUNT) % SLOT_COUNT;
    if (ownsSlot(s, slot as Slot, rules)) return slot as Slot;
  }
  return null;
}

/** The grenade after the one selected that is still carried (null: no other). */
export function nextGrenade(s: Soldier, rules: SimRules): GrenadeKind | null {
  const i = GRENADE_KINDS.indexOf(s.grenadeKind);
  for (let k = 1; k < GRENADE_KINDS.length; k++) {
    const kind = GRENADE_KINDS[(i + k) % GRENADE_KINDS.length]!;
    if (rules.infiniteAmmo || s.grenades[kind] > 0) return kind;
  }
  return null;
}

/** This tick's switching input. */
export function handleSwitching(ctx: SimContext, s: Soldier, cmd: Command): void {
  const rules = ctx.state.rules;
  if (cmd.slot === 3 && s.activeSlot === 3 && hasGrenades(s, rules)) {
    const kind = nextGrenade(s, rules);
    if (kind) {
      const from = s.grenadeKind;
      s.grenadeKind = kind;
      equip(ctx, s, 3, from);
    }
  } else if (cmd.slot !== -1) {
    switchTo(ctx, s, cmd.slot);
  }
  if (hasButton(cmd.buttons, BUTTON.Next)) {
    const slot = cycleSlot(s, rules, 1);
    if (slot !== null) switchTo(ctx, s, slot);
  }
  if (hasButton(cmd.buttons, BUTTON.Prev)) {
    const slot = cycleSlot(s, rules, -1);
    if (slot !== null) switchTo(ctx, s, slot);
  }
  if (hasButton(cmd.buttons, BUTTON.Last)) switchTo(ctx, s, s.lastSlot);
}
