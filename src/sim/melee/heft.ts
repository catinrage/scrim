/**
 * Heavy things swing round slowly (ROADMAP Phase 4: the chainsaw): an item in
 * hand with a `turnRate` (rad/s) turns its soldier's aim toward where the
 * command points it by at most that much a tick — a half turn with a
 * chainsaw takes a second. Everything else turns at once, exactly as the
 * command says.
 */
import { angleDiff, wrapAngle } from "../../core/math";
import { heldDef } from "../items/inventory";
import type { Soldier } from "../state";
import { TICK_DT } from "../types";

/** Where `s` aims this tick when its command points it along `want` (rad). */
export function heftAim(s: Soldier, want: number): number {
  const rate = heldDef(s).turnRate;
  if (rate === undefined) return want;
  const d = angleDiff(s.aim, want);
  const max = rate * TICK_DT;
  return Math.abs(d) <= max ? want : wrapAngle(s.aim + Math.sign(d) * max);
}
