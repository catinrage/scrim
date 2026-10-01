/**
 * Heavy things swing round slowly (ROADMAP Phase 4: the chainsaw): an item in
 * hand with a `turnRate` (rad/s) turns its soldier's aim toward where the
 * command points it by at most that much a tick — a half turn with a
 * chainsaw takes a second. Everything else turns at once, exactly as the
 * command says.
 *
 * Stiff with cold (the freeze grenade: a status whose mods have `swing` —
 * chilled), any soldier's aim, a player's too, swings round at most
 * SWING.free × that rad/s (the slower of it and the item's rate). With no such
 * status, exactly as before.
 */
import { angleDiff, wrapAngle } from "../../core/math";
import { statusMod } from "../damage/status";
import { heldDef } from "../items/inventory";
import type { Soldier } from "../state";
import { TICK_DT } from "../types";

/** How fast an unhindered aim swings round under a status that slows it (rad/s), before its `swing` mod. */
export const SWING = { free: 10 } as const;

/** Where `s` aims this tick when its command points it along `want` (rad). */
export function heftAim(s: Soldier, want: number): number {
  const item = heldDef(s).turnRate;
  const numb = statusMod(s, "swing");
  const rate = numb < 1 ? Math.min(item ?? Infinity, SWING.free * numb) : item;
  if (rate === undefined) return want;
  const d = angleDiff(s.aim, want);
  const max = rate * TICK_DT;
  return Math.abs(d) <= max ? want : wrapAngle(s.aim + Math.sign(d) * max);
}
