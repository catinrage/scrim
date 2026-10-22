/**
 * Hands up (the owner, 2026-10-16): a soldier with nothing in hand — holstered (0), or carrying nothing — raises both
 * empty hands high, the police's "hands up", and lowers them again, on a press of its key (`BUTTON.HandsUp`, J). With
 * something in hand the press does nothing (the HUD says to holster first: ui/hands-up-hint.ts). Raising anything —
 * a slot's key, Q, the wheel, an item taken up — puts them down: there is nothing to fire with them up, so firing and
 * switching end it too. Held by a status (a stun, the cuffs) or seated, they come down.
 *
 * Up, it may walk and no more (as the walk key does: slower, silent); it takes no ground items and cannot board a
 * seat until it lowers its hands (sim/pickup.ts, drops.ts, seats/seats.ts). It is no stance of its own. Everyone who
 * perceives the body sees it (`Soldier.handsUp`, presence: the rig raises the arms — client/rig/hands-up.ts). It is
 * the body's step, so a client predicts its own (client/net/prediction-record.ts BODY), and the server's word settles it.
 */
import { BUTTON, hasButton, pressedNow, type Command } from "./command";
import { held } from "./items/inventory";
import type { Soldier } from "./state";

/** Its key pressed this tick: up when its hands are empty, down when they are up. Before its legs move. */
export function stepHandsUp(s: Soldier, cmd: Command): void {
  if (!pressedNow(cmd.buttons, s.buttons, BUTTON.HandsUp)) return;
  if (s.handsUp) s.handsUp = false;
  else if (held(s) === null) s.handsUp = true;
}

/** After its hands: something came into them (a key, Q, a pickup) — they are down. */
export function settleHandsUp(s: Soldier): void {
  if (s.handsUp && held(s) !== null) s.handsUp = false;
}

/** Its command as its legs take it: with its hands up, a walk at most (the walk key held). */
export function legsOf(s: Readonly<Soldier>, cmd: Command): Command {
  return s.handsUp && !hasButton(cmd.buttons, BUTTON.Walk) ? { ...cmd, buttons: cmd.buttons | BUTTON.Walk } : cmd;
}
