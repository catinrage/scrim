/**
 * What a soldier carries: the item in hand, which slots are usable, the
 * scope, and the fresh loadout a soldier (re)spawns with.
 */
import type { SimContext } from "./context";
import { ownHands } from "./items/wielder";
import { scopeTo } from "./items/zoom";
import { fullItem, SINCE_SHOT_CAP, type SimRules, type Soldier, type WeaponItem } from "./state";
import { GRENADE_KINDS, type Slot } from "./types";

/** The gun or knife in hand (null with a grenade in hand or an empty slot). */
export function heldItem(s: Soldier): WeaponItem | null {
  return s.activeSlot === 3 ? null : s.slots[s.activeSlot];
}

/** Grenades never run out when ammo is infinite (the sandbox default). */
export const hasGrenades = (s: Soldier, rules: SimRules): boolean =>
  rules.infiniteAmmo || GRENADE_KINDS.some((k) => s.grenades[k] > 0);

/** Whether a slot holds something to switch to. */
export function ownsSlot(s: Soldier, slot: Slot, rules: SimRules): boolean {
  return slot === 3 ? hasGrenades(s, rules) : s.slots[slot] !== null;
}

/** The best thing to hold: primary, then sidearm, then the knife. */
export function bestSlot(s: Soldier): Slot {
  if (s.slots[0]) return 0;
  if (s.slots[1]) return 1;
  return 2;
}

/** Change a soldier's scope level, announcing it. */
export function setScope(ctx: SimContext, s: Soldier, level: number): void {
  if (s.scope !== level) scopeTo(ctx, ownHands(s), level);
}

/** Primary (if any), sidearm, knife and one of each grenade; every weapon timer at rest. */
export function resetLoadout(s: Soldier): void {
  s.slots = [s.spawnPrimary ? fullItem(s.spawnPrimary) : null, fullItem("sidearm"), fullItem("knife")];
  s.grenades = { he: 1, flash: 1, smoke: 1 };
  s.grenadeKind = "he";
  s.activeSlot = s.slots[0] ? 0 : 1;
  s.lastSlot = 2;
  s.drawTimer = 0;
  s.fireCooldown = 0;
  s.reloadTimer = 0;
  s.reloadStage = "idle";
  s.burst = 0;
  s.spread = 0;
  s.recoil = 0;
  s.scope = 0;
  s.grenadeHold = 0;
  s.actionTimer = 0;
  s.sinceShot = SINCE_SHOT_CAP;
  s.triggerArmed = false;
}
