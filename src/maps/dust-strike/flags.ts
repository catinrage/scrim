/**
 * What Dust Strike marks out for Capture the Flag (sim/ctf/map.ts): a base in each side's yard — the defenders' (group 1)
 * at the east end of the northern yard, the attackers' (group 0) against the back wall of the southern yard —, 61 m
 * apart by the lanes, the middle and the tunnels. Nothing is spawned for a base: the mode puts each flag on its stand.
 */
import type { MapBuilder } from "../builder";

/** The two flags' stands (tile centres on open floor). */
export const FLAG_STANDS = { north: { x: 49.5, y: 7.5 }, south: { x: 37.5, y: 68.5 } } as const;

export function flags(b: MapBuilder): void {
  b.entity("flag", FLAG_STANDS.north.x, FLAG_STANDS.north.y, Math.PI, { team: 1 });
  b.entity("flag", FLAG_STANDS.south.x, FLAG_STANDS.south.y, -Math.PI / 2, { team: 0 });
}
