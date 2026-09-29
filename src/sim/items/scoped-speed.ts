/**
 * A scope that slows (CS2: an AWP scoped moves at half its speed, an
 * auto-sniper at a little more): `ZoomAction.speed`, the share of its run
 * speed a soldier keeps while looking through it (1 when absent: the SSG 08,
 * today's Longshot). The top speed (sim/soldiers.ts `maxSpeed`), the spread's
 * moving penalty (sim/items/spread.ts: measured against this speed, so
 * running scoped still spoils the aim, walking scoped does not), the bots'
 * "slow enough to shoot" and the scope's blur all read it.
 */
import type { ItemDef } from "./types";

/** The run speed `def` allows with its scope at `scope` (0: unscoped): its own, or its scope's share of it. */
export function runSpeedOf(def: ItemDef, scope: number): number {
  const alt = def.alt;
  return scope > 0 && alt?.kind === "zoom" && alt.speed !== undefined ? def.runSpeed * alt.speed : def.runSpeed;
}
