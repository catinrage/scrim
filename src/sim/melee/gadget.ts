/**
 * The arm slot's gadget (V; ROADMAP Phase 4): what a worn arm item does on it —
 * the riot shield's (content/melee.ts). A shield that is down comes up (its
 * toggle: a channel of `worn.toggle` s, sim/items/toggle.ts); one that is up
 * bashes (`WornDef.gadget`, a swing: sim/melee/swing.ts — a shove and a daze)
 * on V, and on Alt while the item in hand has no Alt of its own (sim/melee/
 * shield.ts `altTaken`: a P250 or a Desert Eagle bashes on Alt; a Glock's Alt
 * still moves its selector, a USP-S's its suppressor, a knife's stabs).
 */
import { BUTTON, pressedNow, type Command } from "../command";
import { ITEMS } from "../content";
import type { SimContext } from "../context";
import { toggleWorn } from "../items/toggle";
import { WORN_SLOTS } from "../items/types";
import { wielderOf } from "../items/wielder";
import type { Soldier } from "../state";
import { altTaken } from "./shield";
import { handAllows, shieldOf } from "./shield-plate";
import { swing } from "./swing";

/**
 * The gadget, once a tick before the hands' actions (sim/items/hands.ts): V brings a shield that is down up (its
 * toggle: a channel of `worn.toggle` s); V bashes with one that is up — and Alt, when the item in hand has no Alt of
 * its own —, the hands ready (drawn, cycled, not reloading). True when it bashed (the hands do nothing more this tick).
 */
export function useGadget(ctx: SimContext, s: Soldier, cmd: Command, prev: number): boolean {
  const it = shieldOf(s);
  if (!it) return false;
  const def = ITEMS.get(it.def);
  const worn = def.worn!;
  const v = pressedNow(cmd.buttons, prev, BUTTON.Gadget);
  if (!it.on) {
    if (v) toggleWorn(ctx, s, WORN_SLOTS.indexOf(worn.slot));
    return false;
  }
  const bash = worn.gadget;
  if (!bash || !handAllows(s, worn) || !(v || (pressedNow(cmd.buttons, prev, BUTTON.Alt) && altTaken(s)))) return false;
  if (s.drawTimer > 0 || s.fireCooldown > 0 || s.reloadStage !== "idle") return false;
  swing(ctx, wielderOf(s), def, bash);
  const interval = 60 / bash.trigger.rpm;
  s.fireCooldown = interval;
  s.actionTimer = interval;
  s.sinceShot = 0;
  return true;
}
