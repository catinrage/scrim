/**
 * A shield in hand (ROADMAP Phase 4: the riot shield, content/melee.ts), once
 * a tick in place of the hands' usual actions (sim/items/hands.ts):
 *
 * - **V** bashes in either stance — the shield's `bash`, a swing that shoves
 *   and dazes (sim/melee/swing.ts) — and so does Fire with nothing in the
 *   other hand (the shield alone);
 * - **Alt** swings it from one stance to the other (its toggle: a channel of
 *   0.3 s, the hands busy; the mode changes as it ends) — in front, aside;
 * - **Fire and R** are the other hand's item's (its pair, the sidearm:
 *   `pairCommand` hands them on) unless the plate stands in its way (its
 *   stance's `stopsFire`: in front the pistol stays quiet — R still reloads
 *   it). The pistol's own Alt (a Glock's burst, a USP-S's can) is for when it
 *   is held alone (slot 2).
 */
import { BUTTON, pressedNow, type Command } from "../command";
import type { SimContext } from "../context";
import { behaviourOf, type ButtonState } from "../items/behaviour-registry";
import type { ItemInstance } from "../items/inventory";
import type { ItemDef } from "../items/types";
import type { Wielder } from "../items/wielder";
import type { Soldier } from "../state";
import { stanceOf } from "./shield-plate";
import { swing } from "./swing";

/** Alt's press, for the shield's toggle (behaviours never keep it). */
const ALT: ButtonState = { held: true, pressed: true, cycling: false, bit: BUTTON.Alt };

/** Drawn, cycled, not reloading: the hands are free for a bash. */
const free = (s: Soldier): boolean => s.drawTimer <= 0 && s.fireCooldown <= 0 && s.reloadStage === "idle";

/** No reload, burst or charge under way, drawn: the hands can swing the plate round. */
const steady = (s: Soldier): boolean => s.drawTimer <= 0 && s.reloadStage === "idle" && s.burstLeft === 0 && s.charge === 0;

/**
 * The shield `shield` (its definition `def`) in `s`'s hand this tick, `pair` in the other: a bash (true: the hands do
 * nothing more this tick), or the plate swung round (its channel starts: the hands are busy), or neither — then the
 * other hand's item acts on `pairCommand`'s buttons.
 */
export function useShield(ctx: SimContext, w: Wielder, s: Soldier, shield: ItemInstance, def: ItemDef, pair: ItemInstance | null, cmd: Command, prev: number): boolean {
  const bash = def.shield!.bash;
  const v = pressedNow(cmd.buttons, prev, BUTTON.Gadget) || (pair === null && pressedNow(cmd.buttons, prev, BUTTON.Fire));
  if (v && free(s)) {
    swing(ctx, w, def, bash);
    const interval = 60 / bash.trigger.rpm;
    s.fireCooldown = interval;
    s.actionTimer = interval;
    s.sinceShot = 0;
    return true;
  }
  if (def.alt && pressedNow(cmd.buttons, prev, BUTTON.Alt) && steady(s)) behaviourOf(def.alt).use(ctx, w, shield, def, def.alt, ALT);
  return false;
}

/** The command the other hand's item acts on: without Alt (the shield's), and without Fire while the plate is in its way. */
const PAIR: { -readonly [K in keyof Command]: Command[K] } = { moveX: 0, moveY: 0, aimAngle: 0, aimDist: 0, buttons: 0, slot: -1 };

/** `cmd` for the item held with shield `shield` (a scratch copy, valid until the next call). */
export function pairCommand(s: Soldier, shield: ItemInstance, cmd: Command): Command {
  PAIR.moveX = cmd.moveX;
  PAIR.moveY = cmd.moveY;
  PAIR.aimAngle = cmd.aimAngle;
  PAIR.aimDist = cmd.aimDist;
  PAIR.buttons = cmd.buttons & ~pairMask(s, shield);
  PAIR.slot = cmd.slot;
  PAIR.aimZ = cmd.aimZ;
  PAIR.item = cmd.item;
  PAIR.equip = cmd.equip;
  PAIR.seat = cmd.seat;
  return PAIR;
}

/** The buttons the shield keeps from the other hand: Alt always; Fire while its stance stops it. */
export const pairMask = (s: Soldier, shield: ItemInstance): number => BUTTON.Alt | (stanceOf(s, shield).stopsFire ? BUTTON.Fire : 0);
