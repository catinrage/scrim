/**
 * The "hands" seat control (sim/seats/types.ts `SeatControl`; a quad's pillion): its soldier's own hands, as on its
 * feet — it aims wherever its command points (turning as fast as on foot: sim/melee/heft.ts), fires, reloads,
 * switches and throws what it carries through its own hands' step (sim/items/hands.ts, `riding`), F switches the lamp
 * it wears — less what the seat bars (`SeatDef.barred`: Fire or Alt of an item whose action is one of them does
 * nothing) — while its legs are the seat's. Its shots are a soldier's own: judged where their shooter saw their
 * targets (lag compensation: sim/rewind.ts), predicted by its client as on foot (sim/predict.ts).
 *
 * Taking such a seat keeps what is in the hand up (`readyHands`): only a channel stops. Moving to it from a seat that
 * put the hands away brings the item back up, drawn afresh (sim/seats/seats.ts `moveSeat`).
 */
import { BUTTON, pressedNow, type Command } from "../command";
import type { SimContext } from "../context";
import { isDisarmed, isHeld } from "../damage/status";
import { carryItems } from "../items/carry";
import { cancelChannel } from "../items/channel";
import { stepHands } from "../items/hands";
import { held, heldDef } from "../items/inventory";
import { fireOf } from "../items/modes";
import { wornLamp } from "../lamp";
import { heftAim } from "../melee/heft";
import type { Soldier } from "../state";
import { actorOf } from "../teams/actors";
import type { SeatDef } from "./types";

/** The buttons that attack: what a disarmed soldier's hands do not hear (as on foot: sim/soldier-step.ts). */
const ATTACKS = BUTTON.Fire | BUTTON.Alt | BUTTON.Gadget;

/** One tick of seated soldier `s` at "hands" seat `seat` under `cmd`: its aim, its lamp, its own hands. */
export function handsControl(ctx: SimContext, s: Soldier, seat: SeatDef, cmd: Command): void {
  // Held by a status (a taser's stun): its hands wait, as on foot; what it carries runs on.
  if (isHeld(s)) {
    carryItems(ctx, s, null, false);
    return;
  }
  s.aim = heftAim(s, cmd.aimAngle);
  s.aimDist = cmd.aimDist;
  s.aimZ = cmd.aimZ ?? null;
  if (pressedNow(cmd.buttons, s.buttons, BUTTON.Flashlight) && actorOf(s).flashlight !== false && wornLamp(s) !== null) light(ctx, s, !s.flashlight);
  const mask = barredButtons(s, seat) | (s.status.length > 0 && isDisarmed(s) ? ATTACKS : 0);
  stepHands(ctx, s, (cmd.buttons & mask) === 0 ? cmd : { ...cmd, buttons: cmd.buttons & ~mask }, true);
  // A lamp taken off (K) or given away takes its light with it.
  if (s.flashlight && wornLamp(s) === null) light(ctx, s, false);
}

/** The buttons the seat bars for what `s` holds now: Fire, Alt, whose action is of a kind the seat bars. */
export function barredButtons(s: Soldier, seat: SeatDef): number {
  const barred = seat.barred;
  if (!barred || barred.length === 0) return 0;
  const def = heldDef(s);
  const fire = fireOf(def, held(s));
  return (fire && barred.includes(fire.kind) ? BUTTON.Fire : 0) | (def.alt && barred.includes(def.alt.kind) ? BUTTON.Alt : 0);
}

/** `s` takes a "hands" seat from its feet: what it holds stays up; a channel (a bandage, a lock) stops. */
export function readyHands(ctx: SimContext, s: Soldier): void {
  cancelChannel(ctx, s);
}

/** Its lamp on or off, said (the `flashlight` event: its click). */
function light(ctx: SimContext, s: Soldier, on: boolean): void {
  s.flashlight = on;
  ctx.emit("flashlight", { soldierId: s.id, on });
}
