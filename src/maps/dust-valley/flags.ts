/**
 * What Dust Valley marks out for Capture the Flag (sim/ctf/map.ts): a base at the back of each side's spawn ground —
 * the task force's (group 1) against the west wall of the forward operating base's spawn yard, between its racks; the
 * raiders' (group 0) at the east end of the town's spawn square, by its racks —, 175 m apart by the valley's three
 * lanes and the open desert. Nothing is spawned for a base: the mode puts each flag on its stand.
 */
import type { MapBuilder } from "../builder";

/** The two flags' stands (tile centres on open floor). */
export const FLAG_STANDS = { taskForce: { x: 8.5, y: 77.5 }, raiders: { x: 183.5, y: 71.5 } } as const;

export function flags(b: MapBuilder): void {
  b.entity("flag", FLAG_STANDS.taskForce.x, FLAG_STANDS.taskForce.y, 0, { team: 1 });
  b.entity("flag", FLAG_STANDS.raiders.x, FLAG_STANDS.raiders.y, Math.PI, { team: 0 });
}
