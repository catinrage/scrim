/**
 * A guard's alert (docs/plan M14: "suspicion … shown as "?" over the guard", "a clear sight raises the alarm ("!")"):
 * the three numbers every soldier carries for it, and the one way a guard's alert changes.
 *
 * - `Soldier.alert` (ALERT): 0 calm, 1 suspicious, 2 alarmed — guards only; 0 for everyone else.
 * - `Soldier.notice`: 0..1, how close a guard is to a clear sight of the thief it is noticing (the detection meter).
 * - `Soldier.exposure`: 0..1, how visible a body is to an eye a few metres away (sim/dark-sight.ts judges it with
 *   `lit`, for everyone): what a guard notices a thief by.
 *
 * Each change of a guard's alert is said with an `alert` event (`setAlert`): who, the new level and the one before,
 * where it is looking, and why (ALERT_WHY). The HUD draws its marks from the fields and the event; the guards' brain
 * (sim/guards/) is what calls this.
 */
import type { SimContext } from "../context";
import type { Soldier } from "../state";

/** A guard's alert levels (`Soldier.alert`). */
export const ALERT = { Calm: 0, Suspicious: 1, Alarmed: 2 } as const;
export type AlertLevel = (typeof ALERT)[keyof typeof ALERT];

/**
 * Why a guard's alert changed (the `alert` event's `why`; the first four are also what it reports as a suspicion,
 * sim/heist/alarm.ts `reportSuspicion`): a thief half seen, something heard, a lamp of its route gone out, a door it
 * knew shut found open, its own clear sight of a thief, the alarm another guard raised, and — going back down — it
 * found nothing, or the alarm ran out.
 */
export const ALERT_WHY = { Glimpse: "glimpse", Noise: "noise", Dark: "dark", Door: "door", Sight: "sight", Alarm: "alarm", Clear: "clear" } as const;
export type AlertWhy = (typeof ALERT_WHY)[keyof typeof ALERT_WHY];

/**
 * Guard `s`'s alert becomes `level`, looking at (x, y), because of `why` (`target`: the thief it noticed or saw; -1:
 * none). Says so with an `alert` event; nothing when it is at that level already.
 */
export function setAlert(ctx: Pick<SimContext, "emit">, s: Soldier, level: AlertLevel, x: number, y: number, why: AlertWhy, target = -1): void {
  const was = s.alert;
  if (was === level) return;
  s.alert = level;
  ctx.emit("alert", { soldierId: s.id, level, was, x, y, why, target });
}
