/**
 * What Dust Valley marks out for Capture the Flag (sim/ctf/map.ts): a base in each side's spawn ground, by a way out
 * of it and a few metres off its spawns (one who takes the flag runs out without passing those who come back) — the
 * task force's (group 1) in the north-west corner of the forward operating base's spawn yard, by the lane north; the
 * raiders' (group 0) at the north side of the town's spawn square, by the street north —, 170 m apart by the valley's
 * three lanes and the open desert. Nothing is spawned for a base: the mode puts each flag on its stand.
 */
import type { MapBuilder } from "../builder";

/** The two flags' stands (tile centres on open floor). */
export const FLAG_STANDS = { taskForce: { x: 8.5, y: 70.5 }, raiders: { x: 178.5, y: 62.5 } } as const;

export function flags(b: MapBuilder): void {
  b.entity("flag", FLAG_STANDS.taskForce.x, FLAG_STANDS.taskForce.y, 0, { team: 1 });
  b.entity("flag", FLAG_STANDS.raiders.x, FLAG_STANDS.raiders.y, Math.PI, { team: 0 });
}
